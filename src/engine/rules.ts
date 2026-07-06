import type { Card, Meld, MeldType, Suit, RoundRule } from './types';
import { ROUND_RULES } from './types';

const RANKS = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];

export const sortCards = (cards: Card[]): Card[] => {
  return [...cards].sort((a, b) => {
    if (a.isJoker) return 1;
    if (b.isJoker) return -1;
    return RANKS.indexOf(a.rank as string) - RANKS.indexOf(b.rank as string);
  });
};

export const getExpandedMeld = (meld: Meld): { rank: string; suit: string; original: Card }[] => {
  const cards = meld.cards;

  if (meld.type === 'Set') {
    const nonJokers = cards.filter(c => !c.isJoker);
    if (nonJokers.length === 3 && cards.length === 4) {
      const suits: Suit[] = ['Hearts', 'Diamonds', 'Clubs', 'Spades'];
      const present = nonJokers.map(c => c.suit);
      const missing = suits.find(s => !present.includes(s as any));
      if (missing) {
        return cards.map(c => {
          if (!c.isJoker) return { rank: c.rank as string, suit: c.suit as string, original: c };
          return { rank: nonJokers[0].rank as string, suit: missing, original: c };
        });
      }
    }
    return cards.map(c => ({ rank: c.rank as string, suit: c.suit as string, original: c }));
  }

  // Run logic
  const nonJokers = cards.filter(c => !c.isJoker);
  if (nonJokers.length === 0) return [];

  const hasAce = nonJokers.some(c => c.rank === 'A');
  const hasLow = nonJokers.some(c => ['2','3','4','5'].includes(c.rank as string));
  const isLowRun = hasAce && hasLow;

  const getRankIdx = (r: string) => (r === 'A' && isLowRun) ? -1 : RANKS.indexOf(r);

  const targetSuit = nonJokers[0].suit as string;
  const firstRealIdx = meld.cards.findIndex(c => !c.isJoker);
  if (firstRealIdx === -1) return [];

  const anchorRankIdx = getRankIdx(meld.cards[firstRealIdx].rank as string);
  const startRankIdx = anchorRankIdx - firstRealIdx;

  return meld.cards.map((c, i) => {
    const currentIdx = startRankIdx + i;
    const rankStr = currentIdx === -1 ? 'A' : RANKS[currentIdx];
    return { rank: rankStr, suit: targetSuit, original: c };
  });
};

export const canReplaceJoker = (card: Card, meld: Meld): boolean => {
  const expanded = getExpandedMeld(meld);
  const target = expanded.find(slot =>
    slot.rank === card.rank &&
    slot.suit === card.suit &&
    slot.original.isJoker
  );
  return !!target;
};

export const sortMeldForDisplay = (cards: Card[], type: MeldType): Card[] => {
  if (type === 'Set') return sortCards(cards);

  const nonJokers = cards.filter(c => !c.isJoker);
  const jokers    = cards.filter(c =>  c.isJoker);
  if (nonJokers.length === 0) return cards;

  const hasAce = nonJokers.some(c => c.rank === 'A');
  const hasLow = nonJokers.some(c => ['2','3','4','5'].includes(c.rank as string));
  const isLowRun = hasAce && hasLow;

  const sortedNon = [...nonJokers].sort((a, b) => {
    let idxA = RANKS.indexOf(a.rank as string);
    let idxB = RANKS.indexOf(b.rank as string);
    if (isLowRun) {
      if (a.rank === 'A') idxA = -1;
      if (b.rank === 'A') idxB = -1;
    }
    return idxA - idxB;
  });

  const result: Card[] = [];
  let currentRankIdx = isLowRun ? -1 : RANKS.indexOf(sortedNon[0].rank as string);
  let jokerIdx = 0;
  let nonJokerIdx = 0;
  let loops = 0;

  while (result.length < cards.length && loops < 50) {
    loops++;
    const targetRank = currentRankIdx === -1 ? 'A' : RANKS[currentRankIdx];
    if (nonJokerIdx < sortedNon.length && sortedNon[nonJokerIdx].rank === targetRank) {
      result.push(sortedNon[nonJokerIdx++]);
    } else if (jokerIdx < jokers.length) {
      result.push(jokers[jokerIdx++]);
    }
    currentRankIdx++;
    if (currentRankIdx >= RANKS.length && !isLowRun) break;
  }

  return result.length === cards.length ? result : [...sortedNon, ...jokers];
};

export const isValidSet = (cards: Card[]): boolean => {
  if (cards.length < 3 || cards.length > 4) return false;
  const nonJokers = cards.filter(c => !c.isJoker);
  if (nonJokers.length === 0) return true;
  const targetRank = nonJokers[0].rank;
  if (!nonJokers.every(c => c.rank === targetRank)) return false;
  const suits = nonJokers.map(c => c.suit);
  return new Set(suits).size === nonJokers.length;
};

export const isValidRun = (cards: Card[]): boolean => {
  if (cards.length < 3) return false;
  const nonJokers = cards.filter(c => !c.isJoker);
  if (nonJokers.length < 2) return true;
  const targetSuit = nonJokers[0].suit;
  if (!nonJokers.every(c => c.suit === targetSuit)) return false;
  if (new Set(nonJokers.map(c => c.rank)).size !== nonJokers.length) return false;

  const checkSequence = (sorted: Card[], aceAsLow: boolean): boolean => {
    const getIdx = (r: string) => (r === 'A' && aceAsLow) ? -1 : RANKS.indexOf(r);
    const first = getIdx(sorted[0].rank as string);
    const last  = getIdx(sorted[sorted.length - 1].rank as string);
    return cards.length >= (last - first + 1);
  };

  const sortedHigh = [...nonJokers].sort((a, b) =>
    RANKS.indexOf(a.rank as string) - RANKS.indexOf(b.rank as string)
  );
  if (checkSequence(sortedHigh, false)) return true;

  if (nonJokers.some(c => c.rank === 'A')) {
    const sortedLow = [...nonJokers].sort((a, b) => {
      const ia = a.rank === 'A' ? -1 : RANKS.indexOf(a.rank as string);
      const ib = b.rank === 'A' ? -1 : RANKS.indexOf(b.rank as string);
      return ia - ib;
    });
    if (checkSequence(sortedLow, true)) return true;
  }
  return false;
};

export const isValidPair = (cards: Card[]): boolean => {
  if (cards.length !== 2) return false;
  const [a, b] = cards;
  if (a.isJoker || b.isJoker) return false; // jokers cannot form pairs
  return a.rank === b.rank && a.suit === b.suit; // identical card from both decks
};

export const canAddToMeld = (card: Card, meld: Meld): boolean => {
  const newCards = [...meld.cards, card];
  if (meld.type === 'Set') return isValidSet(newCards);
  if (meld.type === 'Run') return isValidRun(newCards);
  return false;
};

export const isCardPlayableEverywhere = (card: Card, allMelds: Meld[]): boolean => {
  return allMelds.some(m => canAddToMeld(card, m) || canReplaceJoker(card, m));
};

export const calculateScore = (hand: Card[]): number => {
  return hand.reduce((total, card) => {
    if (card.isJoker) return total + 25;
    if (card.rank === 'A') return total + 11;
    if (['J','Q','K'].includes(card.rank as string)) return total + 10;
    return total + parseInt(card.rank as string);
  }, 0);
};

export const findMeldInHand = (
  hand: Card[],
  type: MeldType,
  minSize: number,
  strictSize = false,
): Card[] | null => {
  const sorted = sortCards(hand);

  if (type === 'Set') {
    // Group by rank
    const grouped: Record<string, Card[]> = {};
    for (const c of sorted.filter(c => !c.isJoker)) {
      if (!grouped[c.rank]) grouped[c.rank] = [];
      // Only unique suits
      if (!grouped[c.rank].some(x => x.suit === c.suit)) grouped[c.rank].push(c);
    }
    for (const rank in grouped) {
      const cards = grouped[rank];
      if (strictSize) {
        if (cards.length === minSize) return cards;
        if (cards.length > minSize) return cards.slice(0, minSize);
      } else {
        if (cards.length >= minSize) return cards.slice(0, minSize);
      }
    }
  }

  if (type === 'Run') {
    const grouped: Record<string, Card[]> = {};
    for (const c of sorted.filter(c => !c.isJoker)) {
      const s = c.suit as string;
      if (!grouped[s]) grouped[s] = [];
      grouped[s].push(c);
    }
    for (const suit in grouped) {
      const suitCards = grouped[suit];
      if (suitCards.length < minSize) continue;
      for (let len = minSize; len <= suitCards.length; len++) {
        for (let i = 0; i <= suitCards.length - len; i++) {
          const subset = suitCards.slice(i, i + len);
          if (isValidRun(subset)) return subset;
        }
      }
    }
  }

  if (type === 'Pair') {
    // A pair must be two IDENTICAL cards — same rank AND same suit — which is
    // possible because the game is played with two decks. Group by rank+suit,
    // never by rank alone (9♠ + 9♣ is NOT a valid pair).
    const grouped: Record<string, Card[]> = {};
    for (const c of sorted.filter(c => !c.isJoker)) {
      const key = `${c.rank}-${c.suit}`;
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(c);
    }
    for (const key in grouped) {
      if (grouped[key].length >= 2) return grouped[key].slice(0, 2);
    }
  }

  return null;
};

export const checkRoundCondition = (hand: Card[], rule: RoundRule): boolean => {
  if (rule.isCloseHand) return _canFullyMeld(hand);

  // Try to find all required groups without reusing cards
  return _satisfiesRequirements(hand, rule.requirements, 0);
};

function _satisfiesRequirements(
  remaining: Card[],
  reqs: RoundRule['requirements'],
  idx: number,
): boolean {
  if (idx >= reqs.length) return true;
  const req = reqs[idx];

  // Find `count` non-overlapping melds of this type/size
  return _findNGroups(remaining, req.type, req.minSize, req.count, idx, reqs);
}

function _findNGroups(
  hand: Card[],
  type: MeldType,
  minSize: number,
  count: number,
  reqIdx: number,
  allReqs: RoundRule['requirements'],
): boolean {
  if (count === 0) return _satisfiesRequirements(hand, allReqs, reqIdx + 1);
  const meld = findMeldInHand(hand, type, minSize);
  if (!meld) return false;
  const ids = new Set(meld.map(c => c.uniqueId));
  const rest = hand.filter(c => !ids.has(c.uniqueId));
  return _findNGroups(rest, type, minSize, count - 1, reqIdx, allReqs);
}

// Close hand: entire hand must decompose into valid melds
function _canFullyMeld(cards: Card[]): boolean {
  return findAllMelds(cards) !== null;
}

// Returns the actual meld groupings if cards can be fully melded, otherwise null.
export function findAllMelds(cards: Card[]): { type: MeldType; cards: Card[] }[] | null {
  if (cards.length === 0) return [];
  const [first, ...rest] = cards;
  for (let size = 2; size <= cards.length; size++) {
    const combos = _combinations(rest, size - 1);
    for (const combo of combos) {
      const subset = [first, ...combo];
      const type: MeldType | null = isValidSet(subset) ? 'Set' : isValidRun(subset) ? 'Run' : null;
      if (type) {
        const remaining = cards.filter(c => !subset.includes(c));
        const further = findAllMelds(remaining);
        if (further !== null) return [{ type, cards: subset }, ...further];
      }
    }
  }
  return null;
}

function _combinations<T>(arr: T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (arr.length < k) return [];
  const [first, ...rest] = arr;
  return [
    ..._combinations(rest, k - 1).map(c => [first, ...c]),
    ..._combinations(rest, k),
  ];
}

// Compatibility aliases and helpers used by gameEngine.ts
export const ROUND_WIN_BONUS = -25;
export const PLAYABLE_DISCARD_PENALTY = 50;

export const isValidMeld = (cards: Card[]): boolean => (
  isValidSet(cards) || isValidRun(cards)
);

export const isValidCloseHand = (cards: Card[]): boolean => _canFullyMeld(cards);

export const inferMeldType = (cards: Card[]): MeldType | null => {
  if (isValidSet(cards)) return 'Set';
  if (isValidRun(cards)) return 'Run';
  return null;
};

export const getRequirementForRound = (round: number) => ROUND_RULES.find(r => r.round === round) || null;

export const satisfiesRoundRequirement = (groups: Card[][], requirement: import('./types').RoundRule): boolean => {
  if (requirement.isCloseHand) return isValidCloseHand(groups.flat());
  const reqs = requirement.requirements.slice();
  const used = new Set<number>();
  for (const req of reqs) {
    let found = 0;
    for (let i = 0; i < groups.length; i++) {
      if (used.has(i)) continue;
      const g = groups[i];
      const typeMatches = req.type === 'Set' ? isValidSet(g)
        : req.type === 'Run' ? isValidRun(g)
        : req.type === 'Pair' ? isValidPair(g)
        : false;
      if (typeMatches && g.length >= req.minSize) {
        used.add(i);
        found += 1;
        if (found === req.count) break;
      }
    }
    if (found < req.count) return false;
  }
  return true;
};

export const isPlayableDiscard = (card: Card, allMelds: Meld[]) => isCardPlayableEverywhere(card, allMelds);

export const calculateHandPenalty = (hand: Card[]) => calculateScore(hand);

// export alias for older name
export const ROUND_REQUIREMENTS = ROUND_RULES;