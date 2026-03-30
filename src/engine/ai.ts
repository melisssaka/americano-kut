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

// Finds the largest valid meld in hand, including jokers. Returns largest first.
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
  if (nonJokers.length === 0) return hand[0];

  const playableCards = nonJokers.filter(c => isCardPlayableEverywhere(c, opponentMelds));
  const nonPlayableCards = nonJokers.filter(c => !isCardPlayableEverywhere(c, opponentMelds));

  const candidates = nonPlayableCards.length > 0 ? nonPlayableCards : playableCards;
  return candidates.sort((a, b) => getCardValue(b) - getCardValue(a))[0];
};

export const aiFindLayoff = (hand: Card[], playerMelds: Meld[], opponentMelds: Meld[]) => {
  for (const card of hand.sort((a, b) => getCardValue(b) - getCardValue(a))) {
    for (const meld of opponentMelds) {
      if (canAddToMeld(card, meld)) {
        return { card, meldId: meld.id };
      }
    }
  }

  for (const card of hand.sort((a, b) => getCardValue(b) - getCardValue(a))) {
    for (const meld of playerMelds) {
      if (canAddToMeld(card, meld)) {
        return { card, meldId: meld.id };
      }
    }
  }

  return null;
};

export const aiFindReplacement = (hand: Card[], playerMelds: Meld[], opponentMelds: Meld[]) => {
  for (const card of hand.sort((a, b) => getCardValue(a) - getCardValue(b))) {
    for (const meld of opponentMelds) {
      if (canReplaceJoker(card, meld)) {
        return { card, meldId: meld.id, position: 'opponent' as const };
      }
    }
  }

  for (const card of hand.sort((a, b) => getCardValue(b) - getCardValue(a))) {
    for (const meld of playerMelds) {
      if (canReplaceJoker(card, meld)) {
        return { card, meldId: meld.id, position: 'own' as const };
      }
    }
  }

  return null;
};

// Kept for backwards compatibility — use aiFindBestMeld for joker-aware search
export const aiFindAnyMeld = (hand: Card[]) => {
  const run = findMeldInHand(hand, 'Run', 3);
  if (run) return { cards: run, type: 'Run' as const };

  const set = findMeldInHand(hand, 'Set', 3);
  if (set) return { cards: set, type: 'Set' as const };

  return null;
};
