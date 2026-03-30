import type { Card, Suit, Rank } from "./types";

const SUITS: Suit[] = ["Hearts", "Diamonds", "Clubs", "Spades"];
const RANKS: Rank[] = ["2","3","4","5","6","7","8","9","10","J","Q","K","A"];

let _counter = 0;
const makeId = () => `${Date.now()}_${++_counter}_${Math.random().toString(36).slice(2)}`;

const getValue = (rank: Rank): number => {
  if (["J","Q","K"].includes(rank)) return 10;
  if (rank === "A") return 11;
  return parseInt(rank);
};

const shuffle = <T>(arr: T[]): T[] => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export const createGameDeck = (): Card[] => {
  const deck: Card[] = [];
  for (let d = 0; d < 2; d++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        const id = makeId();
        deck.push({ uniqueId: id, id, suit, rank, value: getValue(rank), isJoker: false });
      }
    }
  }
  for (let j = 0; j < 2; j++) {
    const id = makeId();
    deck.push({ uniqueId: id, id, suit: "Joker", rank: "Joker", value: 25, isJoker: true });
  }
  return shuffle(deck);
};

export const createShuffledDeal = () => {
  const deck = createGameDeck();
  // deal 13 cards each
  const humanHand = deck.slice(0, 13);
  const cpuHand = deck.slice(13, 26);
  const remainingDeck = deck.slice(26);
  const topDiscard = remainingDeck.shift()!;
  return { humanHand, cpuHand, remainingDeck, topDiscard };
};