import type { Card, Meld, RoundRule } from './types';
import { checkRoundCondition, findMeldInHand, canAddToMeld, canReplaceJoker, isCardPlayableEverywhere, isValidSet, isValidRun } from './rules';

// Card value scoring
const getCardValue = (card: Card): number => {
  if (card.isJoker) return 25;
  if (card.rank === 'A') return 11;
  if (['J', 'Q', 'K'].includes(card.rank as string)) return 10;
  return parseInt(card.rank as string);
};

function _aiCombinations<T>(arr: T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (arr.length < k) return [];
  const [first, ...rest] = arr;
  return [
    ..._aiCombinations(rest, k - 1).map(c => [first, ...c]),
    ..._aiCombinations(rest, k),
  ];
}

// ── Near-meld detection (the Joker-usefulness core) ──────────
//
// A "near-meld" is two real cards that a single Joker would turn into a valid
// 3-card meld. There are exactly two shapes:
//   • near-run: two cards of the same suit whose ranks are 1 or 2 apart, so a
//     Joker either extends the pair (gap 1) or fills the hole (gap 2).
//   • near-set: two cards of the same rank in different suits, so a Joker
//     supplies the missing third suit.
// A held Joker is only worth having if it can immediately finish one of these.

const AI_RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

// Ace can sit low (below 2) or high (above K), so it has two possible positions.
function _rankPositions(rank: string): number[] {
  if (rank === 'A') return [-1, 12];
  const i = AI_RANKS.indexOf(rank);
  return i === -1 ? [] : [i];
}

function _isNearRunPair(a: Card, b: Card): boolean {
  if (a.isJoker || b.isJoker) return false;
  if (a.suit !== b.suit) return false;
  if (a.rank === b.rank) return false;
  for (const ia of _rankPositions(a.rank as string)) {
    for (const ib of _rankPositions(b.rank as string)) {
      const d = Math.abs(ia - ib);
      if (d === 1 || d === 2) return true;
    }
  }
  return false;
}

function _isNearSetPair(a: Card, b: Card): boolean {
  if (a.isJoker || b.isJoker) return false;
  return a.rank === b.rank && a.suit !== b.suit;
}

function _isNearMeldPair(a: Card, b: Card): boolean {
  return _isNearRunPair(a, b) || _isNearSetPair(a, b);
}

// True if the (real) cards contain at least one Joker-completable pair.
function _hasNearMeld(cards: Card[]): boolean {
  const reals = cards.filter(c => !c.isJoker);
  for (let i = 0; i < reals.length; i++) {
    for (let j = i + 1; j < reals.length; j++) {
      if (_isNearMeldPair(reals[i], reals[j])) return true;
    }
  }
  return false;
}

// Ids of every card that participates in some near-meld — these are the cards a
// held Joker wants to combine with, so they must be shielded from discard/layoff.
function _cardsInNearMelds(cards: Card[]): Set<string> {
  const reals = cards.filter(c => !c.isJoker);
  const ids = new Set<string>();
  for (let i = 0; i < reals.length; i++) {
    for (let j = i + 1; j < reals.length; j++) {
      if (_isNearMeldPair(reals[i], reals[j])) {
        ids.add(reals[i].uniqueId);
        ids.add(reals[j].uniqueId);
      }
    }
  }
  return ids;
}

const _hasJoker = (hand: Card[]): boolean => hand.some(c => c.isJoker);

// Finds the largest valid meld in hand, including jokers. Returns largest first.
// Because isValidSet / isValidRun already treat a Joker as a wildcard, this also
// covers the "Joker + 2 near-meld cards → play all three" case greedily.
export const aiFindBestMeld = (hand: Card[]): { cards: Card[]; type: 'Set' | 'Run' } | null => {
  if (hand.length < 3) return null;
  const maxSize = Math.min(hand.length - 1, 6);
  for (let size = maxSize; size >= 3; size--) {
    for (const combo of _aiCombinations(hand, size)) {
      if (isValidSet(combo)) return { cards: combo, type: 'Set' };
      if (isValidRun(combo)) return { cards: combo, type: 'Run' };
    }
  }
  return null;
};

export const aiDecideDraw = (
  hand: Card[],
  discardCard: Card | null,
  rule: RoundRule,
  hasOpened: boolean = false,
  allMelds: Meld[] = [],
  deckCount: number = 20,
): 'DECK' | 'DISCARD' => {
  if (!discardCard) return 'DECK';

  const handWithDiscard = [...hand, discardCard];

  // A Joker on the discard pile is worth grabbing whenever it can be used at
  // once — either laid into an existing meld (opened) or paired with a near-meld
  // already in hand so it can be melded immediately.
  if (discardCard.isJoker) {
    if (hasOpened) return 'DISCARD';
    if (_hasNearMeld(hand)) return 'DISCARD';
  }

  // Take if it enables opening this turn
  if (!hasOpened) {
    const canOpenNow = checkRoundCondition(handWithDiscard, rule);
    const couldOpenBefore = checkRoundCondition(hand, rule);
    if (canOpenNow && !couldOpenBefore) return 'DISCARD';
  }

  // Take if already opened and can immediately lay off or extend a meld
  if (hasOpened && isCardPlayableEverywhere(discardCard, allMelds)) return 'DISCARD';

  // Take if it completes a new meld that specifically needs this discard card
  const meldWith = aiFindBestMeld(handWithDiscard);
  if (meldWith && meldWith.cards.some(c => c.uniqueId === discardCard.uniqueId)) return 'DISCARD';

  if (deckCount <= 10) return 'DISCARD';
  return 'DECK';
};

export const aiDecideDiscard = (hand: Card[], opponentMelds: Meld[]): Card => {
  const nonJokers = hand.filter(c => !c.isJoker);
  // Never throw a Joker away while any real card remains to discard instead.
  if (nonJokers.length === 0) return hand[0];

  // Shield cards that a held Joker wants to meld with.
  const protectedIds = _hasJoker(hand) ? _cardsInNearMelds(nonJokers) : new Set<string>();

  const inTier = (playable: boolean, guarded: boolean) =>
    nonJokers.filter(c =>
      isCardPlayableEverywhere(c, opponentMelds) === playable &&
      protectedIds.has(c.uniqueId) === guarded,
    );

  // Preference order (best → worst to let go of):
  //   1. not playable by anyone + not part of a near-meld  → pure junk
  //   2. playable + not part of a near-meld
  //   3. not playable but part of a near-meld
  //   4. playable and part of a near-meld                  → last resort
  const tiers = [
    inTier(false, false),
    inTier(true,  false),
    inTier(false, true),
    inTier(true,  true),
  ];

  const candidates = tiers.find(t => t.length > 0) ?? nonJokers;
  return [...candidates].sort((a, b) => getCardValue(b) - getCardValue(a))[0];
};

export const aiFindLayoff = (hand: Card[], playerMelds: Meld[], opponentMelds: Meld[]) => {
  // Never lay a Joker off onto a meld (that wastes it — it belongs in one of the
  // CPU's own melds), and never lay off a card a held Joker is waiting to use.
  const protectedIds = _hasJoker(hand) ? _cardsInNearMelds(hand) : new Set<string>();
  const layoffCards = hand
    .filter(c => !c.isJoker && !protectedIds.has(c.uniqueId))
    .sort((a, b) => getCardValue(b) - getCardValue(a));

  for (const card of layoffCards) {
    for (const meld of opponentMelds) {
      if (canAddToMeld(card, meld)) return { card, meldId: meld.id };
    }
  }

  for (const card of layoffCards) {
    for (const meld of playerMelds) {
      if (canAddToMeld(card, meld)) return { card, meldId: meld.id };
    }
  }

  return null;
};

export const aiFindReplacement = (hand: Card[], playerMelds: Meld[], opponentMelds: Meld[]) => {
  // Only ever pull a Joker off the table when it will be used right away. If the
  // CPU already holds a Joker, use that one first rather than hoarding another.
  if (_hasJoker(hand)) return null;

  // Prefer to give the meld our highest-value real card so hand penalty drops.
  const candidates = hand
    .filter(c => !c.isJoker)
    .sort((a, b) => getCardValue(b) - getCardValue(a));

  const tryMelds = (melds: Meld[], position: 'opponent' | 'own') => {
    for (const meld of melds) {
      if (!meld.cards.some(c => c.isJoker)) continue;
      for (const card of candidates) {
        if (!canReplaceJoker(card, meld)) continue;
        // After this card moves onto the table and the Joker comes into hand, is
        // there still a near-meld the freed Joker can finish? If not, leave the
        // Joker where it is.
        const remaining = hand.filter(c => c.uniqueId !== card.uniqueId && !c.isJoker);
        if (_hasNearMeld(remaining)) {
          return { card, meldId: meld.id, position };
        }
      }
    }
    return null;
  };

  return tryMelds(opponentMelds, 'opponent') ?? tryMelds(playerMelds, 'own');
};

// Kept for backwards compatibility — use aiFindBestMeld for joker-aware search
export const aiFindAnyMeld = (hand: Card[]) => {
  const run = findMeldInHand(hand, 'Run', 3);
  if (run) return { cards: run, type: 'Run' as const };

  const set = findMeldInHand(hand, 'Set', 3);
  if (set) return { cards: set, type: 'Set' as const };

  return null;
};
