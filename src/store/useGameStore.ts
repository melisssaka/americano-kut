import { create } from 'zustand';
import { GameState, Card, PlayerID, DrawSource } from '../engine/types';

import {
  initGame,
  initRound,
  drawCard,
  playOpeningMeld,
  playMeld,
  addToMeld,
  replaceJoker,
  discardCard,
  startNextRound,
  EngineResult,
} from '../engine/gameEngine';

interface GameStore {
  // State
  game: GameState | null;

  // UI-only state
  selectedCards: Card[];
  errorMessage:  string | null;
  isAnimating:   boolean;

  // Actions
  startGame: () => void;
  nextRound: () => void;
  humanDraw: (source: DrawSource) => void;
  humanOpeningMeld: (groups: Card[][]) => void;
  humanPlayMeld: () => void;
  humanAddToMeld: (meldId: string, card: Card) => void;
  humanReplaceJoker: (meldId: string, cardIndex: number, realCard: Card) => void;
  humanDiscard: (card: Card) => void;

  // Selection helpers
  toggleCardSelection: (card: Card) => void;
  clearSelection: () => void;
  clearError: () => void;
  runCpuTurn: () => Promise<void>;
}

function applyResult(set: SetFn, result: EngineResult): void {
  if (result.error) {
    set({ errorMessage: result.error });
  } else {
    set({ game: result.state, errorMessage: null });
  }
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export const useGameStore = create<GameStore>((set, get) => ({
  game:          null,
  selectedCards: [],
  errorMessage:  null,
  isAnimating:   false,

  startGame: () => {
    const state = initGame();
    set({ game: state, selectedCards: [], errorMessage: null });
  },

  nextRound: () => {
    const { game } = get();
    if (!game) return;
    const result = startNextRound(game);
    applyResult(set, result);
    set({ selectedCards: [] });
  },

  humanDraw: (source) => {
    const { game } = get();
    if (!game) return;
    if (game.currentTurn !== 'human') return;
    const result = drawCard(game, source);
    applyResult(set, result);
  },

  humanOpeningMeld: (groups) => {
    const { game } = get();
    if (!game) return;
    if (game.currentTurn !== 'human') return;
    const result = playOpeningMeld(game, groups);
    applyResult(set, result);
    if (!result.error) set({ selectedCards: [] });
  },

  humanPlayMeld: () => {
    const { game, selectedCards } = get();
    if (!game || selectedCards.length < 2) return;
    if (game.currentTurn !== 'human') return;
    const result = playMeld(game, selectedCards);
    applyResult(set, result);
    if (!result.error) set({ selectedCards: [] });
  },

  humanAddToMeld: (meldId, card) => {
    const { game } = get();
    if (!game) return;
    if (game.currentTurn !== 'human') return;
    const result = addToMeld(game, meldId, card);
    applyResult(set, result);
    if (!result.error) set({ selectedCards: [] });
  },

  humanReplaceJoker: (meldId, cardIndex, realCard) => {
    const { game } = get();
    if (!game) return;
    if (game.currentTurn !== 'human') return;
    const result = replaceJoker(game, meldId, cardIndex, realCard);
    applyResult(set, result);
    if (!result.error) set({ selectedCards: [] });
  },

  humanDiscard: (card) => {
    const { game } = get();
    if (!game) return;
    if (game.currentTurn !== 'human') return;
    const result = discardCard(game, card);
    applyResult(set, result);
    if (!result.error) set({ selectedCards: [] });
  },

  toggleCardSelection: (card) => {
    const { selectedCards } = get();
    const already = selectedCards.some(c => c.id === card.id);
    set({
      selectedCards: already
        ? selectedCards.filter(c => c.id !== card.id)
        : [...selectedCards, card],
    });
  },

  clearSelection: () => set({ selectedCards: [] }),

  clearError: () => set({ errorMessage: null }),

  runCpuTurn: async () => {
    const { game } = get();
    if (!game || game.currentTurn !== 'cpu' || game.roundOver) return;

    set({ isAnimating: true });

    const { runCpuFullTurn } = await import('../engine/ai');

    await delay(600);

    let current = get().game!;
    const steps = runCpuFullTurn(current);

    for (const step of steps) {
      await delay(400);
      set({ game: step });
    }

    set({ isAnimating: false });
  },
}));

export const selectGame          = (s: GameStore) => s.game;
export const selectHumanPlayer   = (s: GameStore) => s.game?.players.human ?? null;
export const selectCpuPlayer     = (s: GameStore) => s.game?.players.cpu ?? null;
export const selectCurrentTurn   = (s: GameStore) => s.game?.currentTurn ?? null;
export const selectTurnPhase     = (s: GameStore) => s.game?.turnPhase ?? null;
export const selectTableMelds    = (s: GameStore) => s.game?.tableMelds ?? [];
export const selectDiscardTop    = (s: GameStore) => s.game?.discardPile[0] ?? null;
export const selectRound         = (s: GameStore) => s.game?.currentRound ?? 0;
export const selectSelectedCards = (s: GameStore) => s.selectedCards;
export const selectErrorMessage  = (s: GameStore) => s.errorMessage;
export const selectIsAnimating   = (s: GameStore) => s.isAnimating;
export const selectRoundOver     = (s: GameStore) => s.game?.roundOver ?? false;
export const selectGameOver      = (s: GameStore) => s.game?.gameOver ?? false;