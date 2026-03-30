export type Suit = 'Hearts' | 'Diamonds' | 'Clubs' | 'Spades';
export type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'A';
export type MeldType = 'Set' | 'Run' | 'Pair';

export interface Card {
  uniqueId: string;
  suit: Suit | 'Joker';
  rank: Rank | 'Joker';
  value: number;
  isJoker: boolean;
  // compatibility alias used by some engine code
  id?: string;
}

export interface Meld {
  id: string;
  cards: Card[];
  type: MeldType;
  // optional owner (used in engine)
  ownerId?: string;
}

export interface Player {
  id: string;
  name: string;
  hand: Card[];
  melds: Meld[];       // Melds this player has on the table
  hasOpened: boolean;
  penaltyPoints: number;
  // engine compatibility fields
  totalScore?: number;
  roundPenalty?: number;
}

export type PlayerID = 'human' | 'cpu';

export type DrawSource = 'deck' | 'discard';

export type TurnPhase = 'draw' | 'action' | 'discard';

export interface JokerPlaceholder {
  meldId: string;
  cardIndex: number;
  representsRank?: Rank;
  representsSuit?: Suit;
}

export interface GameState {
  deck: Card[];
  discardPile: Card[];
  tableMelds: Meld[];
  jokerPlaceholders: JokerPlaceholder[];
  players: Record<PlayerID, Player>;
  currentTurn: PlayerID;
  currentRound: number;
  turnPhase: TurnPhase;
  isFirstTurnOfRound: boolean;
  roundOver: boolean;
  gameOver: boolean;
  roundWinnerId: PlayerID | null;
  gameWinnerId: PlayerID | null;
  lastAction: string;
  discardPenaltyTriggered: boolean;
}

export interface RoundRule {
  round: number;
  description: string;
  requirements: { type: MeldType; minSize: number; count: number }[];
  isCloseHand: boolean;
}

export const ROUND_RULES: RoundRule[] = [
  { round:  1, description: 'One 3-card Set',               requirements: [{ type: 'Set', minSize: 3, count: 1 }],                                             isCloseHand: false },
  { round:  2, description: 'One 3-card Run',               requirements: [{ type: 'Run', minSize: 3, count: 1 }],                                             isCloseHand: false },
  { round:  3, description: 'One 3-card Set + One 3-card Run', requirements: [{ type: 'Set', minSize: 3, count: 1 }, { type: 'Run', minSize: 3, count: 1 }],   isCloseHand: false },
  { round:  4, description: 'Two 3-card Sets',              requirements: [{ type: 'Set', minSize: 3, count: 2 }],                                             isCloseHand: false },
  { round:  5, description: 'Two 3-card Runs',              requirements: [{ type: 'Run', minSize: 3, count: 2 }],                                             isCloseHand: false },
  { round:  6, description: 'One 4-card Set',               requirements: [{ type: 'Set', minSize: 4, count: 1 }],                                             isCloseHand: false },
  { round:  7, description: 'One 4-card Run',               requirements: [{ type: 'Run', minSize: 4, count: 1 }],                                             isCloseHand: false },
  { round:  8, description: 'One 4-card Set + One 4-card Run', requirements: [{ type: 'Set', minSize: 4, count: 1 }, { type: 'Run', minSize: 4, count: 1 }],   isCloseHand: false },
  { round:  9, description: 'Two 4-card Sets',              requirements: [{ type: 'Set', minSize: 4, count: 2 }],                                             isCloseHand: false },
  { round: 10, description: 'Two 4-card Runs',              requirements: [{ type: 'Run', minSize: 4, count: 2 }],                                             isCloseHand: false },
  { round: 11, description: 'Three Pairs',                  requirements: [{ type: 'Pair', minSize: 2, count: 3 }],                                            isCloseHand: false },
  { round: 12, description: '5-card Run',                   requirements: [{ type: 'Run', minSize: 5, count: 1 }],                                             isCloseHand: false },
  { round: 13, description: 'Close Hand',                   requirements: [],                                                                                  isCloseHand: true  },
];

// compatibility alias
export const ROUND_REQUIREMENTS = ROUND_RULES;

export const RUN_ORDER: Rank[] = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
