import { v4 as uuidv4 } from 'uuid';

import {
  GameState, Card, Meld, MeldType, Player, PlayerID,
  DrawSource, TurnPhase, JokerPlaceholder,
  ROUND_REQUIREMENTS,
} from './types';

import {
  isValidSet, isValidRun, isValidPair, isValidMeld, isValidCloseHand,
  inferMeldType, canAddToMeld, canReplaceJoker,
  satisfiesRoundRequirement, getRequirementForRound,
  isPlayableDiscard, calculateHandPenalty,
  PLAYABLE_DISCARD_PENALTY,
} from './rules';

import { createShuffledDeal } from './deck';

export interface EngineResult {
  state: GameState;
  error?: string;   // Set when the action was illegal; state is UNCHANGED
}

function ok(state: GameState): EngineResult {
  return { state };
}

function fail(state: GameState, error: string): EngineResult {
  return { state, error };
}

export function initGame(): GameState {
  return initRound(1, {
    human: { id: 'human', name: 'You',  hand: [], melds: [], hasOpened: false, penaltyPoints: 0, totalScore: 0, roundPenalty: 0 },
    cpu:   { id: 'cpu',   name: 'CPU',  hand: [], melds: [], hasOpened: false, penaltyPoints: 0, totalScore: 0, roundPenalty: 0 },
  });
}

export function initRound(
  round: number,
  playersWithScores: Record<PlayerID, Player>,
): GameState {
  const deal = createShuffledDeal();

  const players: Record<PlayerID, Player> = {
    human: {
      ...playersWithScores.human,
      hand: deal.humanHand,
      hasOpened: false,
      roundPenalty: 0,
    },
    cpu: {
      ...playersWithScores.cpu,
      hand: deal.cpuHand,
      hasOpened: false,
      roundPenalty: 0,
    },
  };

  return {
    deck: deal.remainingDeck,
    discardPile: [deal.topDiscard],
    tableMelds: [],
    jokerPlaceholders: [],
    players,
    currentTurn: 'human',       // Human always goes first
    currentRound: round,
    turnPhase: 'draw',
    isFirstTurnOfRound: true,
    roundOver: false,
    gameOver: false,
    roundWinnerId: null,
    gameWinnerId: null,
    lastAction: `Round ${round} started.`,
    discardPenaltyTriggered: false,
  };
}

export function drawCard(state: GameState, source: DrawSource): EngineResult {
  if (state.turnPhase !== 'draw') {
    return fail(state, 'You must be in the draw phase to draw a card.');
  }

  const player = state.players[state.currentTurn];
  let deck = [...state.deck];
  let discardPile = [...state.discardPile];
  let hand = [...player.hand];
  let lastAction = '';

  if (source === 'discard') {
    if (discardPile.length === 0) {
      return fail(state, 'Discard pile is empty.');
    }

    const takenCard = discardPile[0];
    hand = [takenCard, ...hand];
    discardPile = discardPile.slice(1);
    lastAction = `${player.name} took ${cardLabel(takenCard)} from the discard pile.`;

    const isExempt = state.isFirstTurnOfRound && state.currentRound === 1;

    if (!isExempt) {
      if (deck.length === 0) {
        return fail(state, 'Draw deck is empty — cannot take the penalty card.');
      }
      const penaltyCard = deck[0];
      deck = deck.slice(1);
      hand = [...hand, penaltyCard];
      lastAction += ` Penalty card drawn.`;
    }
  } else {
    // Draw from deck
    if (deck.length === 0) {
      return fail(state, 'Draw deck is empty.');
    }
    const drawnCard = deck[0];
    deck = deck.slice(1);
    hand = [...hand, drawnCard];
    lastAction = `${player.name} drew from the deck.`;
  }

  const newState: GameState = {
    ...state,
    deck,
    discardPile,
    isFirstTurnOfRound: false,
    turnPhase: 'action',
    lastAction,
    discardPenaltyTriggered: false,
    players: {
      ...state.players,
      [state.currentTurn]: { ...player, hand },
    },
  };

  return ok(newState);
}

export function playOpeningMeld(
  state: GameState,
  proposedGroups: Card[][],
): EngineResult {
  if (state.turnPhase !== 'action') {
    return fail(state, 'You can only meld during the action phase.');
  }

  const player = state.players[state.currentTurn];

  if (player.hasOpened) {
    return fail(state, 'You have already opened this round.');
  }

  const requirement = getRequirementForRound(state.currentRound);
  if (!requirement) return fail(state, 'Round requirement not found.');

  if (!satisfiesRoundRequirement(proposedGroups, requirement)) {
    return fail(state, `Opening meld does not satisfy Round ${state.currentRound}: ${requirement.description}.`);
  }

  // Verify all proposed cards are actually in the player's hand
  const allProposedCards = proposedGroups.flat();
  const handCopy = [...player.hand];
  for (const card of allProposedCards) {
    const idx = handCopy.findIndex(c => c.id === card.id);
    if (idx === -1) return fail(state, `Card ${cardLabel(card)} is not in your hand.`);
    handCopy.splice(idx, 1);
  }

  // ── Round 13 close hand: player goes out immediately ─────
  if (requirement.isCloseHand) {
    // In close-hand, the player reveals their whole hand — no cards go to table
    // They win the round outright with remaining hand = 0 cards for scoring
    const newState = _resolveRoundEnd(
      {
        ...state,
        players: {
          ...state.players,
          [state.currentTurn]: { ...player, hand: [], hasOpened: true },
        },
      },
      state.currentTurn,
      'Close hand declared!',
    );
    return ok(newState);
  }

  // ── Normal rounds: place melds on the table ───────────────
  const newMelds: Meld[] = proposedGroups.map(cards => {
    const type = inferMeldType(cards);
    if (!type) throw new Error('Engine accepted invalid meld — this is a bug.');
    const meld: Meld = {
      id: uuidv4(),
      type,
      cards,
      ownerId: state.currentTurn,
    };
    return meld;
  });

  // Record joker placeholders for any jokers in the new melds
  const newPlaceholders = _extractJokerPlaceholders(newMelds, state);

  const newState: GameState = {
    ...state,
    tableMelds: [...state.tableMelds, ...newMelds],
    jokerPlaceholders: [...state.jokerPlaceholders, ...newPlaceholders],
    lastAction: `${player.name} opened with ${requirement.description}.`,
    discardPenaltyTriggered: false,
    // Turn lock — jump straight to discard, no more action-phase moves
    turnPhase: 'discard',
    players: {
      ...state.players,
      [state.currentTurn]: { ...player, hand: handCopy, hasOpened: true },
    },
  };

  return ok(newState);
}

export function playMeld(state: GameState, cards: Card[]): EngineResult {
  if (state.turnPhase !== 'action') {
    return fail(state, 'You can only meld during the action phase.');
  }

  const player = state.players[state.currentTurn];

  if (!player.hasOpened) {
    return fail(state, 'You must open first before playing additional melds.');
  }

  const type = inferMeldType(cards);
  if (!type) {
    return fail(state, 'Selected cards do not form a valid set or run.');
  }

  // Verify cards are in hand
  const handCopy = [...player.hand];
  for (const card of cards) {
    const idx = handCopy.findIndex(c => c.id === card.id);
    if (idx === -1) return fail(state, `Card ${cardLabel(card)} is not in your hand.`);
    handCopy.splice(idx, 1);
  }

  const newMeld: Meld = { id: uuidv4(), type, cards, ownerId: state.currentTurn };
  const newPlaceholders = _extractJokerPlaceholders([newMeld], state);

  return ok({
    ...state,
    tableMelds: [...state.tableMelds, newMeld],
    jokerPlaceholders: [...state.jokerPlaceholders, ...newPlaceholders],
    lastAction: `${player.name} played a new ${type}.`,
    discardPenaltyTriggered: false,
    players: {
      ...state.players,
      [state.currentTurn]: { ...player, hand: handCopy },
    },
  });
}

export function addToMeld(
  state: GameState,
  meldId: string,
  card: Card,
): EngineResult {
  if (state.turnPhase !== 'action') {
    return fail(state, 'You can only add to melds during the action phase.');
  }

  const player = state.players[state.currentTurn];

  if (!player.hasOpened) {
    return fail(state, 'You must open first before adding to melds.');
  }

  const meldIndex = state.tableMelds.findIndex(m => m.id === meldId);
  if (meldIndex === -1) return fail(state, 'Meld not found on the table.');

  const meld = state.tableMelds[meldIndex];

  if (!canAddToMeld(card, meld)) {
    return fail(state, `${cardLabel(card)} cannot be legally added to that meld.`);
  }

  // Remove card from hand
  const handCopy = [...player.hand];
  const cardIdx = handCopy.findIndex(c => c.id === card.id);
  if (cardIdx === -1) return fail(state, `Card ${cardLabel(card)} is not in your hand.`);
  handCopy.splice(cardIdx, 1);

  // Update the meld
  const updatedMeld: Meld = { ...meld, cards: [...meld.cards, card] };
  const updatedMelds = state.tableMelds.map((m, i) =>
    i === meldIndex ? updatedMeld : m
  );

  // Update joker placeholders if card was a joker
  const newPlaceholders = card.isJoker
    ? _extractJokerPlaceholders([updatedMeld], state)
    : state.jokerPlaceholders;

  return ok({
    ...state,
    tableMelds: updatedMelds,
    jokerPlaceholders: newPlaceholders,
    lastAction: `${player.name} added ${cardLabel(card)} to a meld.`,
    discardPenaltyTriggered: false,
    players: {
      ...state.players,
      [state.currentTurn]: { ...player, hand: handCopy },
    },
  });
}

export function replaceJoker(
  state: GameState,
  meldId: string,
  cardIndex: number,
  realCard: Card,
): EngineResult {
  if (state.turnPhase !== 'action') {
    return fail(state, 'You can only replace jokers during the action phase.');
  }

  const player = state.players[state.currentTurn];

  if (!player.hasOpened) {
    return fail(state, 'You must open first before replacing jokers.');
  }

  const meldIndex = state.tableMelds.findIndex(m => m.id === meldId);
  if (meldIndex === -1) return fail(state, 'Meld not found.');

  const meld = state.tableMelds[meldIndex];

  if (!canReplaceJoker(realCard, meld)) {
    return fail(state, `${cardLabel(realCard)} cannot replace the Joker at that position.`);
  }

  // Remove real card from hand
  const handCopy = [...player.hand];
  const handIdx = handCopy.findIndex(c => c.id === realCard.id || c.uniqueId === realCard.uniqueId);
  if (handIdx === -1) return fail(state, `Card ${cardLabel(realCard)} is not in your hand.`);
  handCopy.splice(handIdx, 1);

  // Take the joker from the meld into the player's hand
  const jokerCard = meld.cards[cardIndex];
  handCopy.push(jokerCard);

  // Update meld
  const newCards = [...meld.cards];
  newCards[cardIndex] = realCard;
  const updatedMeld: Meld = { ...meld, cards: newCards };
  const updatedMelds = state.tableMelds.map((m, i) =>
    i === meldIndex ? updatedMeld : m
  );

  // Remove the old joker placeholder for this position
  const updatedPlaceholders = state.jokerPlaceholders.filter(
    p => !(p.meldId === meldId && p.cardIndex === cardIndex),
  );

  return ok({
    ...state,
    tableMelds: updatedMelds,
    jokerPlaceholders: updatedPlaceholders,
    lastAction: `${player.name} replaced a Joker with ${cardLabel(realCard)}.`,
    discardPenaltyTriggered: false,
    players: {
      ...state.players,
      [state.currentTurn]: { ...player, hand: handCopy },
    },
  });
}

export function discardCard(state: GameState, card: Card): EngineResult {
  // Allow discard from either 'action' or 'discard' phase
  if (state.turnPhase !== 'action' && state.turnPhase !== 'discard') {
    return fail(state, 'You cannot discard right now.');
  }

  const player = state.players[state.currentTurn];

  // Card must be in hand
  const handCopy = [...player.hand];
  const cardIdx = handCopy.findIndex(c => c.id === card.id || c.uniqueId === card.uniqueId);
  if (cardIdx === -1) return fail(state, `Card ${cardLabel(card)} is not in your hand.`);
  handCopy.splice(cardIdx, 1);

  // Must keep at least 1 card to discard for a win
  // Note: handCopy at this point is AFTER removing the discarded card.

  // Playable-discard penalty check─────
  let penaltyTriggered = false;
  let roundPenalty = player.roundPenalty ?? 0;

  // Penalty fires whenever the discarded card could be added to ANY meld
  // already on the table — regardless of whether this player has opened.
  if (isPlayableDiscard(card, state.tableMelds)) {
    penaltyTriggered = true;
    roundPenalty += PLAYABLE_DISCARD_PENALTY;
  }

  // Win condition: last card
  if (handCopy.length === 0) {
    const winState = _resolveRoundEnd(
      {
        ...state,
        discardPile: [card, ...state.discardPile],
        discardPenaltyTriggered: penaltyTriggered,
        players: {
          ...state.players,
          [state.currentTurn]: { ...player, hand: handCopy, roundPenalty },
        },
      },
      state.currentTurn,
      `${player.name} discarded their last card and wins the round!`,
      { lastDiscardWasJoker: card.isJoker },
    );
    return ok(winState);
  }

  // ── Normal discard: advance to next player's turn ─────────
  const nextPlayer: PlayerID = state.currentTurn === 'human' ? 'cpu' : 'human';

  return ok({
    ...state,
    discardPile: [card, ...state.discardPile],
    turnPhase: 'draw',
    currentTurn: nextPlayer,
    lastAction: `${player.name} discarded ${cardLabel(card)}.`,
    discardPenaltyTriggered: penaltyTriggered,
    players: {
      ...state.players,
      [state.currentTurn]: { ...player, hand: handCopy, roundPenalty },
    },
  });
}

function _resolveRoundEnd(
  state: GameState,
  winnerId: PlayerID,
  lastAction: string,
  opts: { lastDiscardWasJoker?: boolean } = {},
): GameState {
  const loserId: PlayerID = winnerId === 'human' ? 'cpu' : 'human';
  const winner = state.players[winnerId];
  const loser  = state.players[loserId];

  // Rule: the round winner always scores 0 for the round.
  const winnerRoundScore = 0;

  // Loser pays for the cards left in hand + any penalties accumulated.
  // The hand value is DOUBLED when either:
  //   - this is the pairs round (Round 11), or
  //   - the winner went out by discarding a Joker as their last card.
  // (If both apply we still double once, not quadruple.)
  const isPairsRound = state.currentRound === 11;
  const doubleLoserHand = isPairsRound || !!opts.lastDiscardWasJoker;
  const loserHandValue = calculateHandPenalty(loser.hand) * (doubleLoserHand ? 2 : 1);
  const loserRoundScore = loserHandValue + (loser.roundPenalty ?? 0);

  const updatedPlayers: Record<PlayerID, Player> = {
    [winnerId]: {
      ...winner,
      totalScore: (winner.totalScore ?? 0) + winnerRoundScore,
      roundPenalty: 0,
    },
    [loserId]: {
      ...loser,
      totalScore: (loser.totalScore ?? 0) + loserRoundScore,
      roundPenalty: 0,
    },
  } as Record<PlayerID, Player>;

  // Game over after round 13
  const isGameOver = state.currentRound >= 13;
  let gameWinnerId: PlayerID | null = null;

  if (isGameOver) {
    // Lowest total score wins the game
    gameWinnerId =
      (updatedPlayers.human.totalScore ?? 0) <= (updatedPlayers.cpu.totalScore ?? 0)
        ? 'human'
        : 'cpu';
  }

  return {
    ...state,
    players: updatedPlayers,
    roundOver: true,
    gameOver: isGameOver,
    roundWinnerId: winnerId,
    gameWinnerId,
    lastAction,
    discardPenaltyTriggered: false,
  };
}

export function startNextRound(state: GameState): EngineResult {
  if (!state.roundOver) {
    return fail(state, 'Current round is not over yet.');
  }
  if (state.gameOver) {
    return fail(state, 'The game is already over.');
  }

  const nextRound = state.currentRound + 1;
  const newState = initRound(nextRound, state.players);
  return ok(newState);
}

function cardLabel(card: Card): string {
  if (card.isJoker) return 'Joker';
  return `${card.rank}${suitSymbol(card.suit)}`;
}

function suitSymbol(suit: string | null): string {
  switch (suit) {
    case 'clubs':    return '♣';
    case 'diamonds': return '♦';
    case 'hearts':   return '♥';
    case 'spades':   return '♠';
    default:         return '';
  }
}

/**
 * Scans newly created melds for joker cards and registers them
 * as JokerPlaceholders so the engine can validate replacements later.
 *
 * NOTE: The placeholder's representsRank/Suit must be inferred by
 * the rules module — here we store the meldId and cardIndex only.
 * Full inference happens in canReplaceJoker via the meld context.
 */
function _extractJokerPlaceholders(
  melds: Meld[],
  state: GameState,
): JokerPlaceholder[] {
  const placeholders: JokerPlaceholder[] = [];

  for (const meld of melds) {
    meld.cards.forEach((card, index) => {
      if (card.isJoker) {
        // Infer what the joker represents from its neighbours
        const inferred = _inferJokerRepresentation(meld, index);
        if (inferred) {
          placeholders.push({
            meldId: meld.id,
            cardIndex: index,
            representsRank: inferred.rank,
            representsSuit: inferred.suit,
          });
        }
      }
    });
  }

  return placeholders;
}

function _inferJokerRepresentation(
  meld: Meld,
  jokerIndex: number,
): { rank: import('./types').Rank; suit: import('./types').Suit } | null {
  const { cards, type } = meld;
  if (type === 'Run') {
    // In a run, a joker's rank can be inferred from adjacent real cards
    const { RUN_ORDER } = require('./types');
    const realCards = cards.filter(c => !c.isJoker);
    if (realCards.length === 0) return null;

    const suit = realCards[0].suit as import('./types').Suit;

    // Find what rank index this joker occupies
    // Build an index map from real cards
    const aceMode = realCards.some(c => c.rank === 'A') && realCards.some(c => c.rank === '2')
      ? 'low' : 'high';

    // Count non-joker positions before this joker to determine its rank
    let rankOffset = 0;
    const nonJokersBefore = cards.slice(0, jokerIndex).filter(c => !c.isJoker);
    if (nonJokersBefore.length === 0 && cards[jokerIndex + 1]) {
      // Joker is at start — rank is one below the next real card
      const nextReal = cards.slice(jokerIndex + 1).find(c => !c.isJoker);
      if (nextReal) {
        const nextIdx = RUN_ORDER.indexOf(nextReal.rank);
        const jokerRankIdx = nextIdx - (cards.slice(jokerIndex, cards.indexOf(nextReal)).filter(c => c.isJoker).length);
        if (jokerRankIdx >= 0) {
          return { rank: RUN_ORDER[jokerRankIdx] as import('./types').Rank, suit };
        }
      }
    } else {
      const prevReal = [...cards].slice(0, jokerIndex).reverse().find(c => !c.isJoker);
      if (prevReal) {
        const prevIdx = RUN_ORDER.indexOf(prevReal.rank);
        const gapFromPrev = jokerIndex - cards.indexOf(prevReal);
        const jokerRankIdx = prevIdx + gapFromPrev;
        if (jokerRankIdx < RUN_ORDER.length) {
          return { rank: RUN_ORDER[jokerRankIdx] as import('./types').Rank, suit };
        }
      }
    }
    return null;
  }

  if (type === 'Set') {
    // In a set, the joker represents the shared rank in a missing suit
    const realCards = cards.filter(c => !c.isJoker);
    if (realCards.length === 0) return null;

    const rank = realCards[0].rank as import('./types').Rank;
    const usedSuits = new Set(realCards.map(c => c.suit));
    const allSuits: import('./types').Suit[] = ['Clubs', 'Diamonds', 'Hearts', 'Spades'];
    const missingSuit = allSuits.find(s => !usedSuits.has(s));

    if (missingSuit) return { rank, suit: missingSuit };
    return null;
  }

  return null;
}