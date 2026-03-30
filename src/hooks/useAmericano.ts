import { useState, useEffect, useRef } from 'react';
import { createGameDeck } from '../engine/deck';
import type { Card, Player, Meld } from '../engine/types';
import { ROUND_RULES, type MeldType } from '../engine/types';
import {
  isValidSet, isValidRun, isValidPair,
  canAddToMeld, canReplaceJoker,
  calculateScore, sortMeldForDisplay,
  isCardPlayableEverywhere,
  findMeldInHand, findAllMelds,
} from '../engine/rules';
import {
  aiDecideDraw, aiDecideDiscard,
  aiFindBestMeld, aiFindLayoff, aiFindReplacement,
} from '../engine/ai';
import { t, tRoundDescription, type Lang } from '../i18n';

interface GameState {
  round: number;
  deck: Card[];
  discardPile: Card[];
  players: Player[];    // [0] = user, [1] = cpu
  turnIndex: number;    // 0 = user, 1 = cpu
  phase: 'DRAW' | 'ACTION' | 'ROUND_OVER' | 'GAME_OVER';
  winnerId?: string;
  isFirstTurn: boolean;
  justOpened: boolean;  // Turn-lock: can't play more melds turn you opened
}

export const useAmericano = (lang: Lang = 'en') => {
  const [game, setGame] = useState<GameState | null>(null);
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [penaltyMsg, setPenaltyMsg] = useState<string | null>(null);
  // flag used when a penalty has been applied; we delay advancing the turn
  // until the user has closed the alert so they have time to read the message.
  const [awaitingPenaltyAck, setAwaitingPenaltyAck] = useState(false);
  const awaitingPenaltyAckRef = useRef(false);

  const [jokerLayoffDialog, setJokerLayoffDialog] = useState<{ meldId: string; cardId: string } | null>(null);
  const [jokerOpeningDialog, setJokerOpeningDialog] = useState<{ meldIndex: number; meldIds: string[] } | null>(null);
  const [pendingOpeningMelds, setPendingOpeningMelds] = useState<{ type: MeldType; cards: Card[] }[] | null>(null);
  const cpuRunning = useRef(false); // Prevents double-firing in StrictMode


  const startRound = (round: number, prevPlayers?: Player[]) => {
    const deck = createGameDeck();
    const p1Hand = deck.splice(0, 13);
    const p2Hand = deck.splice(0, 13);
    const firstDiscard = [deck.pop()!];

    const rule = ROUND_RULES.find(r => r.round === round)!;

    setGame({
      round,
      deck,
      discardPile: firstDiscard,
      players: [
        {
          id: 'user', name: t(lang, 'you_label'),
          hand: p1Hand, melds: [],
          hasOpened: false,
          penaltyPoints: prevPlayers?.[0].penaltyPoints ?? 0,
        },
        {
          id: 'cpu', name: t(lang, 'cpu_label'),
          hand: p2Hand, melds: [],
          hasOpened: false,
          penaltyPoints: prevPlayers?.[1].penaltyPoints ?? 0,
        },
      ],
      turnIndex: 0,
      phase: 'DRAW',
      isFirstTurn: true,
      justOpened: false,
    });
    setMsg(t(lang, 'round_header', { round, description: tRoundDescription(lang, round) }));
    setSelectedCardIds([]);
    cpuRunning.current = false;
    awaitingPenaltyAckRef.current = false;
    setAwaitingPenaltyAck(false);
    setPenaltyMsg(null);
  };

  const startGame = () => startRound(1);

  const nextRound = () => {
    if (!game) return;
    if (game.round >= 13) return; // Game already over
    startRound(game.round + 1, game.players);
  };


  const userDrawFromDeck = () => {
    if (!game || game.turnIndex !== 0 || game.phase !== 'DRAW') return;
    const newDeck = [...game.deck];
    const card = newDeck.pop();
    if (!card) return;
    const players = _updateHand(game, 0, [...game.players[0].hand, card]);
    setGame({ ...game, deck: newDeck, players, phase: 'ACTION', justOpened: false });
    setMsg(t(lang, 'meld_or_discard'));
  };

  const userTakeDiscard = () => {
    if (!game || game.turnIndex !== 0 || game.phase !== 'DRAW') return;
    if (game.discardPile.length === 0) return;

    const newDiscard = [...game.discardPile];
    const newDeck = [...game.deck];
    const card = newDiscard.pop()!;
    let newHand = [...game.players[0].hand, card];

    if (!game.isFirstTurn) {
      const penalty = newDeck.pop();
      if (penalty) { newHand.push(penalty); setMsg(t(lang, 'penalty_card_drawn')); }
    } else {
      setMsg(t(lang, 'first_turn_free_take'));
    }

    const players = _updateHand(game, 0, newHand);
    setGame({ ...game, deck: newDeck, discardPile: newDiscard, players, phase: 'ACTION', justOpened: false });
  };


  const userOpenMeld = () => {
    if (!game || game.turnIndex !== 0) return;

    if (game.justOpened) {
      setErrorMsg(t(lang, 'err_just_opened_discard'));
      return;
    }

    const player = game.players[0];
    const selected = player.hand.filter(c => selectedCardIds.includes(c.uniqueId));
    const rule = ROUND_RULES.find(r => r.round === game.round)!;

    if (player.hand.length === selected.length) {
      setErrorMsg(t(lang, 'err_cannot_play_all_cards'));
      return;
    }

    if (!player.hasOpened) {
      // Validate against round requirement
      if (rule.isCloseHand) {
        // R13: user must select exactly all cards minus one (the discard).
        if (player.hand.length - selected.length !== 1) {
          setErrorMsg(t(lang, 'err_r13_select_all_but_one'));
          return;
        }
        const r13Melds = findAllMelds(selected);
        if (!r13Melds) {
          setErrorMsg(t(lang, 'err_hand_cannot_close'));
          return;
        }
        // Place all melds on the table; one card remains in hand for the discard.
        const players = [...game.players];
        players[0].hand = players[0].hand.filter(c => !selectedCardIds.includes(c.uniqueId));
        players[0].melds.push(
          ...r13Melds.map((m, i) => ({
            id: `${Date.now()}_${i}`,
            cards: sortMeldForDisplay(m.cards, m.type),
            type: m.type,
          })),
        );
        players[0].hasOpened = true;
        setGame({ ...game, players, justOpened: true });
        setSelectedCardIds([]);
        setMsg(t(lang, 'r13_discard_last'));
        return;
      }

      const openingMelds = _buildOpeningMeldsFromSelection(selected, rule.requirements);
      if (!openingMelds) {
        setErrorMsg(t(lang, 'err_opening_not_satisfied', { description: tRoundDescription(lang, game.round) }));
        return;
      }

      // Check for jokers in runs that need placement.
      // Only ask when the joker position is ambiguous — i.e. all non-jokers are
      // already consecutive (no interior gap), so the joker must go at one of the
      // two edges and the player needs to choose which.
      // When the non-jokers have an interior gap, the joker fills it unambiguously
      // and we just sort it into place automatically.
      const RANKS_ORDER = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
      const jokerRunsIndices = openingMelds
        .map((m, i) => {
          if (m.type !== 'Run') return { idx: -1, shouldAsk: false };
          const hasJoker = m.cards.some(c => c.isJoker);
          if (!hasJoker) return { idx: -1, shouldAsk: false };
          const nonJokers = m.cards.filter(c => !c.isJoker);
          if (nonJokers.length < 2) return { idx: i, shouldAsk: true };
          // Determine if non-jokers are fully consecutive (no gaps between them)
          const sorted = [...nonJokers].sort(
            (a, b) => RANKS_ORDER.indexOf(a.rank as string) - RANKS_ORDER.indexOf(b.rank as string)
          );
          const lo = RANKS_ORDER.indexOf(sorted[0].rank as string);
          const hi = RANKS_ORDER.indexOf(sorted[sorted.length - 1].rank as string);
          const interiorGaps = (hi - lo + 1) - sorted.length;
          if (interiorGaps === 0) {
            // Non-jokers are consecutive; joker must go at an edge → ask the player
            return { idx: i, shouldAsk: true };
          }
          // Joker fills a fixed interior gap → sort into correct position automatically
          m.cards = sortMeldForDisplay(m.cards, 'Run');
          return { idx: -1, shouldAsk: false };
        })
        .filter(x => x.shouldAsk)
        .map(x => x.idx);

      if (jokerRunsIndices.length > 0) {
        // Store pending melds and ask about first joker run
        setPendingOpeningMelds(openingMelds);
        setJokerOpeningDialog({ meldIndex: jokerRunsIndices[0], meldIds: jokerRunsIndices.map(i => `${Date.now()}_${i}`) });
        return;
      }

      // No jokers in runs, proceed with opening
      const players = [...game.players];
      players[0].hand = players[0].hand.filter(c => !selectedCardIds.includes(c.uniqueId));
      players[0].melds.push(
        ...openingMelds.map((m, i) => ({
          id: `${Date.now()}_${i}`,
          cards: m.cards,
          type: m.type,
        })),
      );
      players[0].hasOpened = true;
      setGame({ ...game, players, justOpened: true });
      setSelectedCardIds([]);
      setMsg(t(lang, 'opened_discard_prompt'));
    } else {
      // Post-opening free meld
      if (game.justOpened) { setErrorMsg(t(lang, 'err_already_opened_discard_first')); return; }
      let type: 'Set' | 'Run' | null = null;
      if (isValidSet(selected)) type = 'Set';
      else if (isValidRun(selected)) type = 'Run';
      else { setErrorMsg(t(lang, 'err_not_valid_set_or_run')); return; }

      const players = [...game.players];
      players[0].hand = players[0].hand.filter(c => !selectedCardIds.includes(c.uniqueId));
      players[0].melds.push({
        id: Date.now().toString(),
        cards: selected,
        type,
      });
      setGame({ ...game, players });
      setSelectedCardIds([]);
      setMsg(t(lang, 'meld_played'));
    }
  };


  const userAddToMeld = (meldId: string) => {
    if (!game || game.turnIndex !== 0) return;
    if (!game.players[0].hasOpened) { setErrorMsg(t(lang, 'err_open_mandatory_first')); return; }
    if (game.justOpened) { setErrorMsg(t(lang, 'err_cannot_add_after_open_turn')); return; }
    if (selectedCardIds.length !== 1) return;

    const players = [...game.players];
    const player  = players[0];
    const card    = player.hand.find(c => c.uniqueId === selectedCardIds[0]);
    if (!card) return;

    const targetMeld =
      player.melds.find(m => m.id === meldId) ||
      players[1].melds.find(m => m.id === meldId);
    if (!targetMeld) return;

    // Jokers are always valid additions (they're wildcards), so handle them specially
    if (card.isJoker) {
      // If adding a joker to a run, ask which end to place it
      if (targetMeld.type === 'Run') {
        setJokerLayoffDialog({ meldId, cardId: card.uniqueId });
        return;
      }
      // For sets, just add the joker directly
      player.hand = player.hand.filter(c => c.uniqueId !== card.uniqueId);
      targetMeld.cards = sortMeldForDisplay([...targetMeld.cards, card], targetMeld.type);
      setGame({ ...game, players });
      setSelectedCardIds([]);
      setMsg(t(lang, 'card_added'));
      return;
    }

    // For non-jokers, check if we can replace a joker in the meld
    if (canReplaceJoker(card, targetMeld)) {
      const jokerIdx = targetMeld.cards.findIndex(c => c.isJoker);
      if (jokerIdx !== -1) {
        const testMeld = [
          ...targetMeld.cards.slice(0, jokerIdx),
          card,
          ...targetMeld.cards.slice(jokerIdx + 1),
        ];
        const isStillValid = targetMeld.type === 'Set' ? isValidSet(testMeld) : isValidRun(testMeld);
        
        if (isStillValid) {
          const joker = targetMeld.cards[jokerIdx];
          player.hand = player.hand.filter(c => c.uniqueId !== card.uniqueId);
          player.hand.push(joker);
          targetMeld.cards = sortMeldForDisplay(testMeld, targetMeld.type);
          setGame({ ...game, players });
          setSelectedCardIds([]);
          setMsg(t(lang, 'joker_replaced'));
          return;
        }
      }
    }

    // For non-jokers, check if card can be added normally
    if (canAddToMeld(card, targetMeld)) {
      player.hand = player.hand.filter(c => c.uniqueId !== card.uniqueId);
      targetMeld.cards = sortMeldForDisplay([...targetMeld.cards, card], targetMeld.type);
      setGame({ ...game, players });
      setSelectedCardIds([]);
      setMsg(t(lang, 'card_added'));
    } else {
      setErrorMsg(t(lang, 'err_card_cannot_be_added_here'));
    }
  };


  const completeJokerLayoff = (position: 'left' | 'right') => {
    if (!game || !jokerLayoffDialog) return;

    const players = [...game.players];
    const player  = players[0];
    const card    = player.hand.find(c => c.uniqueId === jokerLayoffDialog.cardId);
    if (!card) return;

    const targetMeld =
      player.melds.find(m => m.id === jokerLayoffDialog.meldId) ||
      players[1].melds.find(m => m.id === jokerLayoffDialog.meldId);
    if (!targetMeld) return;

    player.hand = player.hand.filter(c => c.uniqueId !== card.uniqueId);
    if (position === 'left') {
      targetMeld.cards = [card, ...targetMeld.cards];
    } else {
      targetMeld.cards = [...targetMeld.cards, card];
    }
    // Sort the meld after adding a joker to ensure proper display
    targetMeld.cards = sortMeldForDisplay(targetMeld.cards, targetMeld.type);
    
    setGame({ ...game, players });
    setSelectedCardIds([]);
    setJokerLayoffDialog(null);
    setMsg(t(lang, 'card_added'));
  };


  const completeJokerOpening = (position: 'left' | 'right') => {
    if (!game || !jokerOpeningDialog || !pendingOpeningMelds) return;

    const meldIndex = jokerOpeningDialog.meldIndex;
    const meld = pendingOpeningMelds[meldIndex];
    if (!meld || meld.type !== 'Run') return;

    // Reposition joker in the run
    const jokerIdx = meld.cards.findIndex(c => c.isJoker);
    if (jokerIdx === -1) return;

    const joker = meld.cards[jokerIdx];
    const nonJokers = meld.cards.filter(c => !c.isJoker);

    // Sort the real cards so getExpandedMeld can correctly infer rank positions,
    // then place the joker at the chosen edge.
    const EDGE_RANKS = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
    const sortedReal = [...nonJokers].sort(
      (a, b) => EDGE_RANKS.indexOf(a.rank as string) - EDGE_RANKS.indexOf(b.rank as string),
    );
    if (position === 'left') {
      meld.cards = [joker, ...sortedReal];
    } else {
      meld.cards = [...sortedReal, joker];
    }

    // Check if there are more joker runs to ask about
    const remainingJokerIndices = pendingOpeningMelds
      .map((m, i) => {
        if (i === meldIndex || m.type !== 'Run') return { idx: -1, shouldAsk: false };
        const jokerIdx = m.cards.findIndex(c => c.isJoker);
        if (jokerIdx === -1) return { idx: -1, shouldAsk: false };
        // Always ask for runs that contain jokers so the player can decide placement
        return { idx: i, shouldAsk: true };
      })
      .filter(x => x.shouldAsk)
      .map(x => x.idx);

    if (remainingJokerIndices.length > 0) {
      // Ask about next joker run
      setJokerOpeningDialog({ 
        meldIndex: remainingJokerIndices[0], 
        meldIds: jokerOpeningDialog.meldIds 
      });
    } else {
      // All jokers placed, finish opening
      const players = [...game.players];
      players[0].hand = players[0].hand.filter(c => !selectedCardIds.includes(c.uniqueId));
      players[0].melds.push(
        ...pendingOpeningMelds.map((m, i) => ({
          id: jokerOpeningDialog.meldIds[i],
          cards: m.cards,
          type: m.type,
        })),
      );
      players[0].hasOpened = true;
      setGame({ ...game, players, justOpened: true });
      setSelectedCardIds([]);
      setMsg(t(lang, 'opened_discard_prompt'));
      setJokerOpeningDialog(null);
      setPendingOpeningMelds(null);
    }
  };

  // internal helper that actually executes the discard and advances the turn
  const _doDiscard = (cardId: string, advanceTurn = true) => {
    if (!game) return;
    const players = [...game.players];
    const player  = players[0];
    const card    = player.hand.find(c => c.uniqueId === cardId);
    if (!card) return;

    const newDiscard = [...game.discardPile, card];
    player.hand = player.hand.filter(c => c.uniqueId !== cardId);

    if (player.hand.length === 0) {
      setGame({ ...game, players, discardPile: newDiscard });
      _handleRoundOver(0);
      return;
    }

    const base = { ...game, players, discardPile: newDiscard };
    if (advanceTurn) {
      setGame({
        ...base,
        turnIndex: 1,
        phase: 'DRAW',
        isFirstTurn: false,
        justOpened: false,
      });
      setMsg(t(lang, 'cpu_thinking'));
      setSelectedCardIds([]);
    } else {
      // just update hand/discard/penalty but don't progress turn
      setGame(base);
    }
  };

  const userDiscard = (cardId: string) => {
    if (!game || game.turnIndex !== 0) return;

    const players = [...game.players];
    const player  = players[0];
    const card    = player.hand.find(c => c.uniqueId === cardId);
    if (!card) return;
    const isGoingOutWithThisDiscard = player.hand.length === 1;

    if (player.hasOpened && !isGoingOutWithThisDiscard) {
      const allMelds = [...players[0].melds, ...players[1].melds];
      if (isCardPlayableEverywhere(card, allMelds)) {
        // apply penalty immediately and update state (remove card too), but don't
        // advance the turn until the alert is dismissed so the user can read the
        // explanation.
        player.penaltyPoints += 50;
        // remove the discarded card from hand immediately so the UI reflects the
        // action while the alert is still on screen
        player.hand = player.hand.filter(c => c.uniqueId !== cardId);
        players[0] = player;
        setGame(g => {
          if (!g) return g;
          const newDiscard = [...g.discardPile, card];
          return {
            ...g,
            players,
            discardPile: newDiscard,
            turnIndex: 1,
            phase: 'DRAW',
            isFirstTurn: false,
            justOpened: false,
          };
        });

        setPenaltyMsg(t(lang, 'penalty_discard_playable'));
        setAwaitingPenaltyAck(false);
        awaitingPenaltyAckRef.current = false;
        setMsg(t(lang, 'cpu_thinking'));
        setSelectedCardIds([]);
        return;
      }
    }

    // no penalty or not applicable – do a normal discard
    _doDiscard(cardId);
  };


  const _handleRoundOver = (winnerIdx: number) => {
    if (!game) return;
    const loserIdx  = winnerIdx === 0 ? 1 : 0;
    const loserScore = calculateScore(game.players[loserIdx].hand);
    const players   = [...game.players];
    players[loserIdx].penaltyPoints  += loserScore;

    const isGameOver = game.round >= 13;
    const gameWinnerId = players[0].penaltyPoints <= players[1].penaltyPoints
      ? players[0].id
      : players[1].id;
    const winnerId = isGameOver ? gameWinnerId : players[winnerIdx].id;
    setGame(prev => prev
      ? { ...prev, players, phase: isGameOver ? 'GAME_OVER' : 'ROUND_OVER', winnerId }
      : null
    );
    setMsg(
      isGameOver
        ? (winnerId === 'user'
          ? t(lang, 'msg_game_over_you_lowest_penalty')
          : t(lang, 'msg_game_over_lowest_penalty', { winner: players.find(p => p.id === winnerId)?.name ?? t(lang, 'cpu_label') }))
        : (players[winnerIdx].id === 'user'
          ? t(lang, 'msg_round_over_you_won', { round: game.round })
          : t(lang, 'msg_round_over_winner', { round: game.round, winner: players[winnerIdx].name })),
    );
  };


  useEffect(() => {
    if (!game || game.turnIndex !== 1 || game.phase === 'GAME_OVER' || game.phase === 'ROUND_OVER') return;
    if (cpuRunning.current) return;
    cpuRunning.current = true;

    const runCpuTurn = async () => {
      await new Promise(r => setTimeout(r, 900));

      // Snapshot current game state to avoid closure stale issues
      setGame(prev => {
        if (!prev || prev.turnIndex !== 1) return prev;

        const human   = { ...prev.players[0], melds: prev.players[0].melds.map(m => ({ ...m, cards: [...m.cards] })) };
        let cpu       = { ...prev.players[1], melds: prev.players[1].melds.map(m => ({ ...m, cards: [...m.cards] })) };
        let newDeck   = [...prev.deck];
        let newDiscard = [...prev.discardPile];
        const rule    = ROUND_RULES.find(r => r.round === prev.round)!;

        // Draw phase
        const topDiscard = newDiscard[newDiscard.length - 1] ?? null;
        const allMeldsForDraw = [...human.melds, ...cpu.melds];
        const decision   = aiDecideDraw(cpu.hand, topDiscard, rule, cpu.hasOpened, allMeldsForDraw, newDeck.length);

        if (decision === 'DISCARD' && topDiscard) {
          cpu.hand.push(newDiscard.pop()!);
          const p = newDeck.pop();
          if (p) cpu.hand.push(p);
        } else {
          const c = newDeck.pop();
          if (c) cpu.hand.push(c);
        }

        // Action phase
        let moved      = true;
        let justOpened = false;
        let guard      = 0;

        while (moved && guard < 80) {
          guard += 1;
          moved = false;

          if (!cpu.hasOpened) {
            if (rule.isCloseHand) {
              // R13: CPU tries each card as discard; if the rest can all be melded, open.
              for (let di = 0; di < cpu.hand.length; di++) {
                const toMeld = cpu.hand.filter((_, i) => i !== di);
                const melds = findAllMelds(toMeld);
                if (melds) {
                  const discardCard = cpu.hand[di];
                  cpu.hand = [discardCard];
                  cpu.melds.push(
                    ...melds.map((m, i) => ({
                      id: `cpu_r13_${Date.now()}_${i}_${Math.random()}`,
                      cards: sortMeldForDisplay(m.cards, m.type),
                      type: m.type,
                    })),
                  );
                  cpu.hasOpened = true;
                  justOpened    = true;
                  moved         = true;
                  break;
                }
              }
            } else {
              // Only open if the full round requirement can be satisfied with non-overlapping cards,
              // and still keep at least 1 card to discard.
              const opening = _findOpeningMeldGroups(cpu.hand, rule.requirements);
              if (opening) {
                const usedIds = new Set(opening.flatMap(m => m.cards.map(c => c.uniqueId)));
                const cardsLeftAfterOpen = cpu.hand.length - usedIds.size;

                if (cardsLeftAfterOpen >= 1) {
                  cpu.hand = cpu.hand.filter(c => !usedIds.has(c.uniqueId));
                  cpu.melds.push(
                    ...opening.map((m, i) => ({
                      id: `cpu_open_${Date.now()}_${i}_${Math.random()}`,
                      cards: sortMeldForDisplay(m.cards, m.type),
                      type: m.type,
                    })),
                  );
                  cpu.hasOpened = true;
                  justOpened    = true;
                  moved         = true;
                }
              }
            }
          } else {
            // CPU has already opened this round.

            // 1. Joker replacement — not on the same turn as opening
            if (!justOpened) {
              const repl = aiFindReplacement(cpu.hand, cpu.melds, human.melds);
              if (repl) {
                const target = cpu.melds.find(m => m.id === repl.meldId)
                  ?? human.melds.find(m => m.id === repl.meldId);
                if (target) {
                  const ji = target.cards.findIndex(c => c.isJoker);
                  if (ji !== -1) {
                    const joker = target.cards[ji];
                    const replacedCards = [
                      ...target.cards.slice(0, ji),
                      repl.card,
                      ...target.cards.slice(ji + 1),
                    ];
                    cpu.hand = cpu.hand.filter(c => c.uniqueId !== repl.card.uniqueId);
                    cpu.hand.push(joker);
                    target.cards = sortMeldForDisplay(replacedCards, target.type);
                    moved = true; continue;
                  }
                }
              }
            }

            // 2. Layoff onto existing melds — not on the same turn as opening
            if (!justOpened) {
              const layoff = aiFindLayoff(cpu.hand, cpu.melds, human.melds);
              if (layoff) {
                const target = cpu.melds.find(m => m.id === layoff.meldId)
                  ?? human.melds.find(m => m.id === layoff.meldId);
                if (target) {
                  cpu.hand = cpu.hand.filter(c => c.uniqueId !== layoff.card.uniqueId);
                  target.cards = sortMeldForDisplay([...target.cards, layoff.card], target.type);
                  moved = true; continue;
                }
              }
            }

            // 3. New free meld — always allowed after opening (joker-aware)
            const newMeld = aiFindBestMeld(cpu.hand);
            if (newMeld && cpu.hand.length > newMeld.cards.length) {
              const ids = new Set(newMeld.cards.map(c => c.uniqueId));
              cpu.hand = cpu.hand.filter(c => !ids.has(c.uniqueId));
              cpu.melds.push({
                id: `cpu_${Date.now()}_${Math.random()}`,
                cards: sortMeldForDisplay(newMeld.cards, newMeld.type),
                type: newMeld.type,
              });
              justOpened = false; // lift layoff restriction after first new meld
              moved = true; continue;
            }

            // 4. No new meld found — lift the opening-turn restriction and retry layoffs
            if (justOpened) {
              justOpened = false;
              moved = true;
            }
          }

          // Opening ends the action portion of the turn. CPU must discard next,
          // matching the same-turn restriction already enforced for the user.
          if (justOpened) {
            break;
          }
        }

        if (cpu.hand.length === 0) {
          setTimeout(() => {
            setGame(g => {
              if (!g) return g;
              const loserScore = calculateScore(g.players[0].hand);
              const ps = [...g.players];
              ps[0].penaltyPoints += loserScore;
              const isGameOver = g.round >= 13;
              const gameWinnerId = ps[0].penaltyPoints <= ps[1].penaltyPoints
                ? ps[0].id
                : ps[1].id;
              cpuRunning.current = false;
              return {
                ...g,
                players: ps,
                phase: isGameOver ? 'GAME_OVER' : 'ROUND_OVER',
                winnerId: isGameOver ? gameWinnerId : 'cpu',
              };
            });
          }, 100);
          cpuRunning.current = false;
          return { ...prev, deck: newDeck, discardPile: newDiscard, players: [human, cpu] };
        }

        // Discard
        const discard  = aiDecideDiscard(cpu.hand, human.melds);
        const allMelds = [...human.melds, ...cpu.melds];
        if (cpu.hasOpened && isCardPlayableEverywhere(discard, allMelds)) {
          cpu.penaltyPoints += 25;
        }

        cpu.hand = cpu.hand.filter(c => c.uniqueId !== discard.uniqueId);
        newDiscard.push(discard);

        const finalPlayers: Player[] = [human, cpu];

        if (cpu.hand.length === 0) {
          // CPU wins round — handle outside setState
          setTimeout(() => {
            setGame(g => {
              if (!g) return g;
              const loserScore = calculateScore(g.players[0].hand);
              const ps = [...g.players];
              ps[0].penaltyPoints += loserScore;
              const isGameOver = g.round >= 13;
              const gameWinnerId = ps[0].penaltyPoints <= ps[1].penaltyPoints
                ? ps[0].id
                : ps[1].id;
              cpuRunning.current = false;
              return {
                ...g,
                players: ps,
                phase: isGameOver ? 'GAME_OVER' : 'ROUND_OVER',
                winnerId: isGameOver ? gameWinnerId : 'cpu',
              };
            });
          }, 100);

          cpuRunning.current = false;
          return { ...prev, deck: newDeck, discardPile: newDiscard, players: finalPlayers };
        }

        cpuRunning.current = false;
        return {
          ...prev,
          deck: newDeck,
          discardPile: newDiscard,
          players: finalPlayers,
          turnIndex: 0,
          phase: 'DRAW' as const,
          isFirstTurn: false,
          justOpened: false,
        };
      });
    };

    runCpuTurn();
  }, [game?.turnIndex, game?.phase]);

  // Keep turn message in sync so "CPU thinking..." never appears on user's turn.
  useEffect(() => {
    if (!game) return;
    if (game.turnIndex === 0 && game.phase === 'DRAW' && msg === t(lang, 'cpu_thinking')) {
      setMsg(t(lang, 'draw_prompt'));
    }
  }, [game?.turnIndex, game?.phase, msg, lang]);

  // ── Helpers ───────────────────────────────────────────────

  const reorderHand = (fromIdx: number, toIdx: number) => {
    if (!game) return;
    const players = [...game.players];
    const hand    = [...players[0].hand];
    const [card]  = hand.splice(fromIdx, 1);
    hand.splice(toIdx, 0, card);
    players[0]    = { ...players[0], hand };
    setGame({ ...game, players });
  };

  const arrangeHandForSet = () => {
    if (!game) return;
    const players = [...game.players];
    const hand = [...players[0].hand].sort((a, b) => {
      if (a.isJoker !== b.isJoker) return a.isJoker ? 1 : -1;
      const byRank = _rankValue(a.rank as string) - _rankValue(b.rank as string);
      if (byRank !== 0) return byRank;
      const bySuit = _suitValue(a.suit as string) - _suitValue(b.suit as string);
      if (bySuit !== 0) return bySuit;
      return a.uniqueId.localeCompare(b.uniqueId);
    });
    players[0] = { ...players[0], hand };
    setGame({ ...game, players });
  };

  const arrangeHandForRun = () => {
    if (!game) return;
    const players = [...game.players];
    const hand = [...players[0].hand].sort((a, b) => {
      if (a.isJoker !== b.isJoker) return a.isJoker ? 1 : -1;
      const bySuit = _suitValue(a.suit as string) - _suitValue(b.suit as string);
      if (bySuit !== 0) return bySuit;
      const byRank = _rankValue(a.rank as string) - _rankValue(b.rank as string);
      if (byRank !== 0) return byRank;
      return a.uniqueId.localeCompare(b.uniqueId);
    });
    players[0] = { ...players[0], hand };
    setGame({ ...game, players });
  };

  const toggleSelect = (id: string) => {
    setSelectedCardIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const clearError = () => setErrorMsg(null);
  const clearPenalty = () => {
    setPenaltyMsg(null);
    if (awaitingPenaltyAckRef.current) {
      awaitingPenaltyAckRef.current = false;
      setAwaitingPenaltyAck(false);
      // now that the user has seen the message we can advance the turn
      setGame(g => {
        if (!g) return g;
        return {
          ...g,
          turnIndex: 1,
          phase: 'DRAW',
          isFirstTurn: false,
          justOpened: false,
        };
      });
      setMsg(t(lang, 'cpu_thinking'));
      setSelectedCardIds([]);
    }
  };

  return {
    game, msg, errorMsg, penaltyMsg,
    selectedCardIds, jokerLayoffDialog, jokerOpeningDialog,
    startGame, nextRound, clearPenalty,
    userDrawFromDeck, userTakeDiscard,
    userOpenMeld, userAddToMeld, userDiscard, completeJokerLayoff, completeJokerOpening,
    toggleSelect, reorderHand, arrangeHandForSet, arrangeHandForRun, clearError,
  };
};

// ----------------------------------------------------------
// INTERNAL HELPERS
// ----------------------------------------------------------

function _updateHand(game: GameState, pIdx: number, newHand: Card[]): Player[] {
  const players = [...game.players];
  players[pIdx] = { ...players[pIdx], hand: newHand };
  return players;
}

function _rankValue(rank: string): number {
  const order: Record<string, number> = {
    '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7,
    '8': 8, '9': 9, '10': 10, J: 11, Q: 12, K: 13, A: 14, Joker: 99,
  };
  return order[rank] ?? 99;
}

function _suitValue(suit: string): number {
  const order: Record<string, number> = {
    Clubs: 1, Diamonds: 2, Hearts: 3, Spades: 4, Joker: 9,
  };
  return order[suit] ?? 9;
}

function _findOpeningMeldGroups(
  hand: Card[],
  requirements: { type: MeldType; minSize: number; count: number }[],
): { type: MeldType; cards: Card[] }[] | null {
  const recurseReq = (
    remaining: Card[],
    reqIndex: number,
    picked: { type: MeldType; cards: Card[] }[],
  ): { type: MeldType; cards: Card[] }[] | null => {
    if (reqIndex >= requirements.length) return picked;
    const req = requirements[reqIndex];

    const recurseCount = (
      cardsLeft: Card[],
      countLeft: number,
      pickedForReq: { type: MeldType; cards: Card[] }[],
    ): { type: MeldType; cards: Card[] }[] | null => {
      if (countLeft === 0) {
        return recurseReq(cardsLeft, reqIndex + 1, [...picked, ...pickedForReq]);
      }

      const meld = findMeldInHand(cardsLeft, req.type, req.minSize);
      if (!meld) return null;

      const ids = new Set(meld.map(c => c.uniqueId));
      const next = cardsLeft.filter(c => !ids.has(c.uniqueId));
      return recurseCount(next, countLeft - 1, [...pickedForReq, { type: req.type, cards: meld }]);
    };

    return recurseCount(remaining, req.count, []);
  };

  return recurseReq(hand, 0, []);
}

function _buildOpeningMeldsFromSelection(
  selected: Card[],
  requirements: { type: MeldType; minSize: number; count: number }[],
): { type: MeldType; cards: Card[] }[] | null {
  if (requirements.length === 0) return null;

  const expectedCount = requirements.reduce((sum, r) => sum + r.minSize * r.count, 0);
  if (selected.length !== expectedCount) return null;

  const byId = new Map(selected.map(c => [c.uniqueId, c]));

  const buildCandidates = (type: MeldType, size: number): Card[][] => {
    const out: Card[][] = [];
    const n = selected.length;
    const recurse = (start: number, acc: Card[]) => {
      if (acc.length === size) {
        const ok =
          (type === 'Set' && isValidSet(acc)) ||
          (type === 'Run' && isValidRun(acc)) ||
          (type === 'Pair' && isValidPair(acc));
        if (ok) out.push([...acc]);
        return;
      }
      for (let i = start; i < n; i += 1) {
        acc.push(selected[i]);
        recurse(i + 1, acc);
        acc.pop();
      }
    };
    recurse(0, []);
    return out;
  };

  const flatReqs: { type: MeldType; minSize: number }[] = [];
  for (const req of requirements) {
    for (let i = 0; i < req.count; i += 1) {
      flatReqs.push({ type: req.type, minSize: req.minSize });
    }
  }

  const reqCandidates = flatReqs.map(r => ({
    type: r.type,
    minSize: r.minSize,
    candidates: buildCandidates(r.type, r.minSize),
  }));

  const backtrack = (
    idx: number,
    used: Set<string>,
    groups: { type: MeldType; cards: Card[] }[],
  ): { type: MeldType; cards: Card[] }[] | null => {
    if (idx >= reqCandidates.length) {
      return used.size === selected.length ? groups : null;
    }
    const req = reqCandidates[idx];
    for (const cand of req.candidates) {
      const ids = cand.map(c => c.uniqueId);
      if (ids.some(id => used.has(id))) continue;
      ids.forEach(id => used.add(id));
      const next = backtrack(idx + 1, used, [...groups, { type: req.type, cards: cand }]);
      if (next) return next;
      ids.forEach(id => used.delete(id));
    }
    return null;
  };

  const result = backtrack(0, new Set<string>(), []);
  if (!result) return null;

  // Normalize card refs back to selected references for stable identity.
  return result.map(g => ({
    type: g.type,
    cards: g.cards.map(c => byId.get(c.uniqueId) ?? c),
  }));
}
