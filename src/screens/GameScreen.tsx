import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity,
  Alert, ScrollView, ActivityIndicator,
  Animated, PanResponder, LayoutChangeEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAmericano } from '../hooks/useAmericano';
import type { Card, Meld } from '../engine/types';
import { ROUND_RULES } from '../engine/types';
import { sortMeldForDisplay } from '../engine/rules';
import { t, tRoundDescription, type Lang } from '../i18n';

const SUIT_SYMBOL: Record<string, string> = {
  Hearts: '♥', Diamonds: '♦', Clubs: '♣', Spades: '♠', Joker: '🃏',
};
const IS_RED: Record<string, boolean> = {
  Hearts: true, Diamonds: true, Clubs: false, Spades: false, Joker: false,
};

// ── Hand-grid geometry ───────────────────────────────────────
const COLUMNS   = 6;
const CARD_RATIO = 1.4;   // height / width
const GAP_X     = 6;
const GAP_Y     = 8;
const SELECT_LIFT = -8;   // selected cards float up by this many px
const MOVE_SLOP = 8;      // finger travel beyond which a touch becomes a drag

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Largest card that fits `cardCount` cards laid out in a fixed 6-column grid
 * inside the available area. As the hand shrinks the row-count drops, each row
 * grows taller, and the cards scale up until they hit the per-column width cap.
 */
export function computeCardSize(areaWidth: number, areaHeight: number, cardCount: number) {
  if (cardCount <= 0 || areaWidth <= 0 || areaHeight <= 0) return { w: 0, h: 0 };
  const rows = Math.ceil(cardCount / COLUMNS);
  const wByWidth  = (areaWidth  - (COLUMNS - 1) * GAP_X) / COLUMNS;
  const hByHeight = (areaHeight - (rows    - 1) * GAP_Y) / rows;
  const wByHeight = hByHeight / CARD_RATIO;
  const w = Math.max(0, Math.floor(Math.min(wByWidth, wByHeight)));
  return { w, h: Math.floor(w * CARD_RATIO) };
}

export default function GameScreen() {
  const [lang, setLang] = useState<Lang>('en');

  const {
    game, msg, errorMsg, penaltyMsg,
    selectedCardIds, jokerLayoffDialog, jokerOpeningDialog,
    startGame, nextRound, clearPenalty,
    userDrawFromDeck, userTakeDiscard,
    userOpenMeld, userAddToMeld, userDiscard,
    completeJokerLayoff, completeJokerOpening,
    toggleSelect, reorderHand, arrangeHandForSet, arrangeHandForRun, clearError,
  } = useAmericano(lang);

  const clearSelection = useCallback(() => {
    selectedCardIds.forEach(id => toggleSelect(id));
  }, [selectedCardIds, toggleSelect]);

  useEffect(() => {
    if (errorMsg) {
      Alert.alert(t(lang, 'invalid_move_title'), errorMsg, [{ text: t(lang, 'ok'), onPress: clearError }]);
    }
  }, [errorMsg, lang]);

  useEffect(() => {
    if (jokerLayoffDialog) {
      Alert.alert(
        t(lang, 'joker_placement_title'),
        t(lang, 'joker_placement_message'),
        [
          { text: t(lang, 'joker_left'),  onPress: () => completeJokerLayoff('left') },
          { text: t(lang, 'joker_right'), onPress: () => completeJokerLayoff('right') },
        ],
        { cancelable: false },
      );
    }
  }, [jokerLayoffDialog, lang]);

  useEffect(() => {
    if (jokerOpeningDialog) {
      Alert.alert(
        t(lang, 'joker_placement_title'),
        t(lang, 'joker_placement_message'),
        [
          { text: t(lang, 'joker_left'),  onPress: () => completeJokerOpening('left') },
          { text: t(lang, 'joker_right'), onPress: () => completeJokerOpening('right') },
        ],
        { cancelable: false },
      );
    }
  }, [jokerOpeningDialog, lang]);

  useEffect(() => {
    if (penaltyMsg) {
      Alert.alert(
        t(lang, 'penalty_title'),
        penaltyMsg,
        [{ text: t(lang, 'got_it'), onPress: clearPenalty }],
        { cancelable: false },
      );
    }
  }, [penaltyMsg, lang]);

  // ── Start screen ──────────────────────────────────────────
  if (!game) {
    return (
      <SafeAreaView style={styles.root}>
        <View style={styles.centerScreen}>
          <Text style={styles.titleText}>{t(lang, 'game_title')}</Text>
          <View style={styles.langRow}>
            <TouchableOpacity
              style={[styles.langBtn, lang === 'en' && styles.langBtnActive]}
              onPress={() => setLang('en')}
            >
              <Text style={styles.langBtnText}>🇺🇸 {t(lang, 'lang_english')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.langBtn, lang === 'tr' && styles.langBtnActive]}
              onPress={() => setLang('tr')}
            >
              <Text style={styles.langBtnText}>🇹🇷 {t(lang, 'lang_turkish')}</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity style={styles.primaryBtn} onPress={startGame}>
            <Text style={styles.primaryBtnText}>{t(lang, 'start_game')}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // ── Game over ─────────────────────────────────────────────
  if (game.phase === 'GAME_OVER') {
    return (
      <SafeAreaView style={styles.root}>
        <View style={styles.centerScreen}>
          <Text style={[styles.titleText, { color: game.winnerId === 'user' ? '#e8b84b' : '#e74c3c' }]}>
            {game.winnerId === 'user' ? t(lang, 'you_won') : t(lang, 'cpu_won')}
          </Text>
          <View style={styles.scoreBox}>
            <Text style={styles.scoreBoxText}>{t(lang, 'you_label')}: {game.players[0].penaltyPoints}</Text>
            <Text style={styles.scoreBoxText}>{t(lang, 'cpu_label')}: {game.players[1].penaltyPoints}</Text>
          </View>
          <TouchableOpacity style={styles.primaryBtn} onPress={startGame}>
            <Text style={styles.primaryBtnText}>{t(lang, 'play_again')}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // ── Round over ────────────────────────────────────────────
  if (game.phase === 'ROUND_OVER') {
    const winnerLabel = game.winnerId === 'user' ? t(lang, 'you_label') : t(lang, 'cpu_label');
    return (
      <SafeAreaView style={styles.root}>
        <View style={styles.centerScreen}>
          <Text style={styles.titleText}>{t(lang, 'round_over_title', { round: game.round })}</Text>
          <Text style={styles.subtitleText}>{t(lang, 'won_this_round', { winner: winnerLabel })}</Text>
          <View style={styles.scoreBox}>
            <Text style={styles.scoreBoxText}>{t(lang, 'you_label')}: {game.players[0].penaltyPoints}</Text>
            <Text style={styles.scoreBoxText}>{t(lang, 'cpu_label')}: {game.players[1].penaltyPoints}</Text>
          </View>
          {game.round < 13 && (
            <TouchableOpacity style={styles.primaryBtn} onPress={nextRound}>
              <Text style={styles.primaryBtnText}>{t(lang, 'next_round')}</Text>
            </TouchableOpacity>
          )}
        </View>
      </SafeAreaView>
    );
  }

  // ── Derived state ─────────────────────────────────────────
  const myPlayer  = game.players[0];
  const cpuPlayer = game.players[1];
  const isMyTurn      = game.turnIndex === 0;
  const isDrawPhase   = isMyTurn && game.phase === 'DRAW';
  const isActionPhase = isMyTurn && game.phase === 'ACTION';
  const canTakeDiscard = isDrawPhase && game.discardPile.length > 0;
  const topDiscard = game.discardPile.length > 0
    ? game.discardPile[game.discardPile.length - 1]
    : null;
  const rule = ROUND_RULES.find(r => r.round === game.round)!;
  const canTargetMeld =
    selectedCardIds.length === 1 &&
    myPlayer.hasOpened &&
    isActionPhase &&
    !game.justOpened;
  const roundDescription = tRoundDescription(lang, game.round) || rule.description;

  const showMeldBtn =
    selectedCardIds.length >= 2 &&
    isActionPhase &&
    !game.justOpened;
  const showDiscardBtn =
    selectedCardIds.length === 1 &&
    isActionPhase;

  const statusText = isMyTurn
    ? (msg === t(lang, 'cpu_thinking') ? t(lang, 'draw_prompt') : msg)
    : msg;

  // ── Game screen ───────────────────────────────────────────
  return (
    <SafeAreaView style={styles.root}>

      {/* ── 1. HEADER ─────────────────────────────────────── */}
      <View style={styles.header}>
        <Text style={styles.roundText} numberOfLines={1}>
          {t(lang, 'round_header', { round: game.round, description: roundDescription })}
        </Text>
        <View style={[styles.statusPill, isMyTurn ? styles.statusPillMy : styles.statusPillCpu]}>
          <Text style={styles.statusText} numberOfLines={1}>
            {isMyTurn ? `▶ ${statusText}` : `⚙ ${statusText}`}
          </Text>
        </View>
      </View>

      {/* ── 2. CPU AREA ───────────────────────────────────── */}
      <View style={styles.cpuArea}>
        <View style={styles.cpuTopRow}>
          <View style={styles.cpuHandPile}>
            {cpuPlayer.hand.slice(0, Math.min(6, cpuPlayer.hand.length)).map((_, i) => (
              <View key={i} style={[styles.cardBack, { marginLeft: i > 0 ? -16 : 0 }]} />
            ))}
          </View>
          <Text style={styles.cpuLabel}>{t(lang, 'cpu_label')} • {cpuPlayer.hand.length} {t(lang, 'cards_label')}</Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.meldsScroll} contentContainerStyle={styles.meldsScrollContent}>
          {cpuPlayer.melds.length === 0 ? (
            <View style={styles.emptyMeldsHint}>
              <Text style={styles.emptyMeldsText}>{t(lang, 'cpu_melds_placeholder')}</Text>
            </View>
          ) : (
            cpuPlayer.melds.map(meld => (
              <MeldGroup
                key={meld.id}
                meld={meld}
                onPress={() => canTargetMeld && userAddToMeld(meld.id)}
                highlight={canTargetMeld}
                lang={lang}
              />
            ))
          )}
        </ScrollView>
      </View>

      {/* ── 3. TABLE ROW (deck / discard / scores) ────────── */}
      <View style={styles.centerRow}>
        <TouchableOpacity
          style={[styles.deckPile, !isDrawPhase && styles.dimmed]}
          onPress={() => isDrawPhase && userDrawFromDeck()}
          activeOpacity={isDrawPhase ? 0.7 : 1}
        >
          <Text style={styles.pileLabel}>{t(lang, 'deck_label')}</Text>
          <Text style={styles.deckCount}>{game.deck.length}</Text>
          {isDrawPhase && <Text style={styles.tapHint}>{t(lang, 'tap')}</Text>}
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.discardPile, !canTakeDiscard && styles.dimmed]}
          onPress={() => canTakeDiscard && userTakeDiscard()}
          activeOpacity={canTakeDiscard ? 0.7 : 1}
        >
          {topDiscard ? (
            <>
              <CardFace card={topDiscard} w={52} h={72} selected={false} />
              {canTakeDiscard && (
                <View style={styles.penaltyBadge}>
                  <Text style={styles.penaltyBadgeText}>{t(lang, 'plus_one_card')}</Text>
                </View>
              )}
            </>
          ) : (
            <Text style={styles.emptyPileText}>{t(lang, 'empty')}</Text>
          )}
        </TouchableOpacity>

        <View style={styles.scorePanel}>
          <Text style={styles.scoreName}>{t(lang, 'you_label')}</Text>
          <Text style={styles.scoreNum}>{myPlayer.penaltyPoints}</Text>
          <View style={styles.scoreDivider} />
          <Text style={styles.scoreName}>{t(lang, 'cpu_label')}</Text>
          <Text style={styles.scoreNum}>{cpuPlayer.penaltyPoints}</Text>
        </View>

        {!isMyTurn && (
          <View style={styles.thinkingBadge}>
            <ActivityIndicator color="#e8b84b" size="small" />
          </View>
        )}
      </View>

      {/* ── 4. USER MELDS (your table melds) ──────────────── */}
      <View style={styles.userMeldsArea}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.meldsScroll} contentContainerStyle={styles.meldsScrollContent}>
          {myPlayer.melds.length === 0 ? (
            <View style={styles.emptyMeldsHint}>
              <Text style={styles.emptyMeldsText}>{t(lang, 'your_melds_placeholder')}</Text>
            </View>
          ) : (
            myPlayer.melds.map(meld => (
              <MeldGroup
                key={meld.id}
                meld={meld}
                onPress={() => canTargetMeld && userAddToMeld(meld.id)}
                highlight={canTargetMeld}
                lang={lang}
              />
            ))
          )}
        </ScrollView>
      </View>

      {/* ── 5. ACTION BAR (only on my turn) ───────────────── */}
      {isMyTurn && (
        <View style={styles.actionBar}>
          {showMeldBtn && (
            <TouchableOpacity style={styles.meldBtn} onPress={userOpenMeld}>
              <Text style={styles.meldBtnText}>
                {myPlayer.hasOpened
                  ? t(lang, 'play_meld_btn', { count: selectedCardIds.length })
                  : t(lang, 'open_btn',      { count: selectedCardIds.length })}
              </Text>
            </TouchableOpacity>
          )}
          {showDiscardBtn && (
            <TouchableOpacity
              style={styles.discardBtn}
              onPress={() => userDiscard(selectedCardIds[0])}
            >
              <Text style={styles.discardBtnText}>{t(lang, 'discard_btn')}</Text>
            </TouchableOpacity>
          )}
          {selectedCardIds.length > 0 && (
            <TouchableOpacity style={styles.clearBtn} onPress={clearSelection}>
              <Text style={styles.clearBtnText}>{t(lang, 'clear_btn')}</Text>
            </TouchableOpacity>
          )}
          {!showMeldBtn && !showDiscardBtn && selectedCardIds.length === 0 && (
            <Text style={styles.actionHint}>
              {isDrawPhase ? t(lang, 'draw_prompt') : t(lang, 'select_cards_hint')}
            </Text>
          )}
        </View>
      )}

      {/* ── 6. HAND (fills all remaining space) ───────────── */}
      <View style={styles.handArea}>
        <View style={styles.handToolbar}>
          <Text style={styles.handInfo}>
            {t(lang, 'hand_label', { count: myPlayer.hand.length })}
            {'  '}
            <Text style={{ color: myPlayer.hasOpened ? '#2ecc71' : '#e8b84b' }}>
              {myPlayer.hasOpened ? t(lang, 'opened') : t(lang, 'must_open')}
            </Text>
          </Text>
          <View style={styles.arrangeBtns}>
            <TouchableOpacity style={styles.arrangeBtn} onPress={arrangeHandForSet}>
              <Text style={styles.arrangeBtnText}>{t(lang, 'display_set')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.arrangeBtn} onPress={arrangeHandForRun}>
              <Text style={styles.arrangeBtnText}>{t(lang, 'display_run')}</Text>
            </TouchableOpacity>
          </View>
        </View>

        <HandGrid
          cards={myPlayer.hand}
          selectedCardIds={selectedCardIds}
          onTap={toggleSelect}
          onReorder={reorderHand}
        />
      </View>

    </SafeAreaView>
  );
}

// ── Hand grid (6-column, measured, drag-to-reorder) ──────────

function HandGrid({ cards, selectedCardIds, onTap, onReorder }: {
  cards: Card[];
  selectedCardIds: string[];
  onTap: (id: string) => void;
  onReorder: (from: number, to: number) => void;
}) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [dragIndex, setDragIndex]   = useState<number | null>(null);
  const [targetIndex, setTargetIndex] = useState<number | null>(null);

  // Shared animated values for the single card being dragged.
  const pan   = useRef(new Animated.ValueXY()).current;
  const scale = useRef(new Animated.Value(1)).current;

  // Refs kept in sync with render so the (once-built) PanResponders read fresh data.
  const dragIndexRef   = useRef<number | null>(null);
  const targetIndexRef = useRef<number | null>(null);
  const positionsRef   = useRef<{ x: number; y: number }[]>([]);
  const geomRef        = useRef({ cellW: 0, cellH: 0, leftPad: 0, topPad: 0, rows: 0, w: 0, h: 0 });
  const countRef       = useRef(cards.length);
  const onReorderRef   = useRef(onReorder);
  const onTapRef       = useRef(onTap);
  const draggedPosAnimRef = useRef<Animated.ValueXY | null>(null);
  onReorderRef.current = onReorder;
  onTapRef.current     = onTap;

  const { w, h } = computeCardSize(size.w, size.h, cards.length);
  const rows    = Math.ceil(cards.length / COLUMNS) || 1;
  const cellW   = w + GAP_X;
  const cellH   = h + GAP_Y;
  const gridW   = COLUMNS * w + (COLUMNS - 1) * GAP_X;
  const gridH   = rows * h + (rows - 1) * GAP_Y;
  const leftPad = Math.max(0, (size.w - gridW) / 2);
  const topPad  = Math.max(0, (size.h - gridH) / 2);

  const positions = cards.map((_, i) => ({
    x: leftPad + (i % COLUMNS) * cellW,
    y: topPad  + Math.floor(i / COLUMNS) * cellH,
  }));

  // Publish current geometry to refs for the gesture handlers.
  positionsRef.current   = positions;
  countRef.current       = cards.length;
  dragIndexRef.current   = dragIndex;
  targetIndexRef.current = targetIndex;
  geomRef.current = { cellW, cellH, leftPad, topPad, rows, w, h };

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize(prev => (prev.w === width && prev.h === height ? prev : { w: width, h: height }));
  };

  // ── Stable gesture callbacks (read everything through refs) ──
  const registerDragged = useCallback((v: Animated.ValueXY) => {
    draggedPosAnimRef.current = v;
  }, []);

  const startDrag = useCallback((index: number) => {
    const home = positionsRef.current[index];
    if (!home) return;
    pan.setOffset({ x: home.x, y: home.y });
    pan.setValue({ x: 0, y: 0 });
    setDragIndex(index);
    setTargetIndex(index);
    Animated.spring(scale, { toValue: 1.1, useNativeDriver: true, friction: 8 }).start();
  }, []);

  const moveDrag = useCallback((index: number, dx: number, dy: number) => {
    const home = positionsRef.current[index];
    const g = geomRef.current;
    if (!home || g.cellW <= 0 || g.cellH <= 0) return;
    const cx = home.x + dx + g.w / 2;
    const cy = home.y + dy + g.h / 2;
    const col = clamp(Math.floor((cx - g.leftPad) / g.cellW), 0, COLUMNS - 1);
    const row = clamp(Math.floor((cy - g.topPad)  / g.cellH), 0, Math.max(0, g.rows - 1));
    const next = clamp(row * COLUMNS + col, 0, countRef.current - 1);
    if (next !== targetIndexRef.current) setTargetIndex(next);
  }, []);

  const endDrag = useCallback((index: number) => {
    const from = index;
    const to   = targetIndexRef.current ?? index;
    const home = positionsRef.current[from];
    const dest = positionsRef.current[to] ?? home;
    Animated.parallel([
      Animated.spring(pan, {
        toValue: { x: dest.x - home.x, y: dest.y - home.y },
        useNativeDriver: true, friction: 10, tension: 120,
      }),
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, friction: 8 }),
    ]).start(() => {
      // Snap the dropped card's resting position to its landing slot so it does
      // not flash back to its old cell when it stops being the dragged card.
      draggedPosAnimRef.current?.setValue({ x: dest.x, y: dest.y });
      pan.setOffset({ x: 0, y: 0 });
      pan.setValue({ x: 0, y: 0 });
      setDragIndex(null);
      setTargetIndex(null);
      if (from !== to) onReorderRef.current(from, to);
    });
  }, []);

  const handleTap = useCallback((id: string) => onTapRef.current(id), []);

  return (
    <View style={styles.handGrid} onLayout={onLayout}>
      {w > 0 && dragIndex !== null && targetIndex !== null && positions[targetIndex] && (
        <View
          pointerEvents="none"
          style={[styles.placeholder, {
            width: w, height: h,
            transform: [
              { translateX: positions[targetIndex].x },
              { translateY: positions[targetIndex].y },
            ],
          }]}
        />
      )}

      {w > 0 && cards.map((card, i) => {
        const slot = displaySlot(i, dragIndex, targetIndex);
        const pos  = positions[slot] ?? positions[i];
        const selected  = selectedCardIds.includes(card.uniqueId);
        return (
          <DragCard
            key={card.uniqueId}
            card={card}
            index={i}
            w={w}
            h={h}
            slotX={pos.x}
            slotY={pos.y + (selected ? SELECT_LIFT : 0)}
            selected={selected}
            isDragging={dragIndex === i}
            pan={pan}
            scale={scale}
            onStart={startDrag}
            onMove={moveDrag}
            onEnd={endDrag}
            onTap={handleTap}
            registerDragged={registerDragged}
          />
        );
      })}
    </View>
  );
}

/** Where card `i` should visually rest, given an in-progress drag. */
function displaySlot(i: number, dragI: number | null, targetI: number | null): number {
  if (dragI === null || targetI === null) return i;
  if (i === dragI) return targetI;
  if (dragI < targetI) return (i > dragI && i <= targetI) ? i - 1 : i;
  return (i >= targetI && i < dragI) ? i + 1 : i;
}

// ── Draggable card ───────────────────────────────────────────

function DragCard({
  card, index, w, h, slotX, slotY,
  selected, isDragging, pan, scale,
  onStart, onMove, onEnd, onTap, registerDragged,
}: {
  card: Card; index: number; w: number; h: number;
  slotX: number; slotY: number;
  selected: boolean; isDragging: boolean;
  pan: Animated.ValueXY; scale: Animated.Value;
  onStart: (i: number) => void;
  onMove: (i: number, dx: number, dy: number) => void;
  onEnd: (i: number) => void;
  onTap: (id: string) => void;
  registerDragged: (v: Animated.ValueXY) => void;
}) {
  const posAnim = useRef(new Animated.ValueXY({ x: slotX, y: slotY })).current;

  // Live refs so the once-built PanResponder always sees current values.
  const indexRef = useRef(index);   indexRef.current = index;
  const idRef    = useRef(card.uniqueId); idRef.current = card.uniqueId;
  const armedRef = useRef(false);
  const cb = useRef({ onStart, onMove, onEnd, onTap, registerDragged });
  cb.current = { onStart, onMove, onEnd, onTap, registerDragged };

  // Ease non-dragged cards to their resting slot whenever it changes.
  useEffect(() => {
    if (isDragging) return;
    Animated.spring(posAnim, {
      toValue: { x: slotX, y: slotY },
      useNativeDriver: true, friction: 12, tension: 140,
    }).start();
  }, [slotX, slotY, isDragging]);

  // Expose this card's resting value to the parent while it is the dragged one.
  useEffect(() => {
    if (isDragging) cb.current.registerDragged(posAnim);
  }, [isDragging]);

  const responder = useRef(
    PanResponder.create({
      // Claim the touch immediately so a still press can become a tap...
      onStartShouldSetPanResponder: () => true,
      // ...but only hijack it as a drag once the finger has actually moved.
      onMoveShouldSetPanResponder: (_e, g) => Math.hypot(g.dx, g.dy) > MOVE_SLOP,
      onPanResponderGrant: () => { armedRef.current = false; },
      onPanResponderMove: (_e, g) => {
        if (!armedRef.current) {
          if (Math.hypot(g.dx, g.dy) <= MOVE_SLOP) return;
          // First real movement → begin dragging this card right away.
          armedRef.current = true;
          cb.current.onStart(indexRef.current);
        }
        pan.setValue({ x: g.dx, y: g.dy });
        cb.current.onMove(indexRef.current, g.dx, g.dy);
      },
      onPanResponderRelease: (_e, g) => {
        if (armedRef.current) {
          armedRef.current = false;
          cb.current.onEnd(indexRef.current);
        } else if (Math.hypot(g.dx, g.dy) <= MOVE_SLOP) {
          // No drag happened → treat as a tap (select / deselect).
          cb.current.onTap(idRef.current);
        }
      },
      onPanResponderTerminate: () => {
        if (armedRef.current) {
          armedRef.current = false;
          cb.current.onEnd(indexRef.current);
        }
      },
    }),
  ).current;

  const transform = isDragging
    ? [{ translateX: pan.x }, { translateY: pan.y }, { scale }]
    : [{ translateX: posAnim.x }, { translateY: posAnim.y }];

  return (
    <Animated.View
      {...responder.panHandlers}
      style={[
        styles.gridCard,
        {
          width: w, height: h,
          transform,
          zIndex: isDragging ? 999 : 1,
          opacity: isDragging ? 0.9 : 1,
        },
      ]}
    >
      <CardFace card={card} w={w} h={h} selected={selected} />
    </Animated.View>
  );
}

// ── Card face ────────────────────────────────────────────────

function CardFace({ card, w, h, selected }: {
  card: Card; w: number; h: number; selected: boolean;
}) {
  const fs      = Math.max(8,  Math.round(h * 0.14));
  const suitFs  = Math.max(12, Math.round(h * 0.26));
  const pad     = Math.max(2,  Math.round(h * 0.05));
  const suit    = card.suit as string;
  const color   = card.isJoker ? '#8e44ad' : IS_RED[suit] ? '#c0392b' : '#1a1a2e';
  const corner  = card.isJoker ? 'J' : (card.rank as string);
  const symbol  = SUIT_SYMBOL[suit] ?? '';

  return (
    <View style={[
      styles.card,
      { width: w, height: h, padding: pad },
      selected && styles.cardSelected,
    ]}>
      <Text style={[styles.cardCorner, { color, fontSize: fs }]}>{corner}</Text>
      <Text style={[styles.cardCenter, { color, fontSize: suitFs }]}>{symbol}</Text>
      <Text style={[styles.cardCorner, { color, fontSize: fs, alignSelf: 'flex-end' }]}>{corner}</Text>
    </View>
  );
}

// ── Meld group ───────────────────────────────────────────────

function MeldGroup({ meld, onPress, highlight, lang }: {
  meld: Meld; onPress: () => void; highlight: boolean; lang: Lang;
}) {
  const sorted  = sortMeldForDisplay(meld.cards, meld.type);
  const CARD_W  = 36;
  const overlap = -Math.round(CARD_W * 0.3);
  const label   = meld.type === 'Set' ? t(lang, 'meld_set')
                : meld.type === 'Run' ? t(lang, 'meld_run')
                : t(lang, 'meld_pair');

  return (
    <TouchableOpacity
      style={[styles.meldGroup, highlight && styles.meldGroupHighlight]}
      onPress={onPress}
      activeOpacity={highlight ? 0.7 : 1}
    >
      <Text style={styles.meldLabel}>{label}</Text>
      <View style={styles.meldCards}>
        {sorted.map((card, i) => (
          <View key={card.uniqueId} style={{ marginLeft: i > 0 ? overlap : 0 }}>
            <CardFace card={card} w={CARD_W} h={52} selected={false} />
          </View>
        ))}
      </View>
    </TouchableOpacity>
  );
}

// ── Styles ───────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0d5c2e' },

  // ── Centre screens (start / round-over / game-over)
  centerScreen:   { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 20, padding: 24 },
  titleText:      { color: '#e8b84b', fontSize: 30, fontWeight: '800', textAlign: 'center' },
  subtitleText:   { color: 'rgba(255,255,255,0.7)', fontSize: 18, textAlign: 'center' },
  primaryBtn:     { backgroundColor: '#e8b84b', paddingHorizontal: 40, paddingVertical: 14, borderRadius: 30 },
  primaryBtnText: { color: '#1a1a2e', fontWeight: '800', fontSize: 18 },
  langRow:        { flexDirection: 'row', gap: 10 },
  langBtn:        { backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' },
  langBtnActive:  { borderColor: '#e8b84b', backgroundColor: 'rgba(232,184,75,0.18)' },
  langBtnText:    { color: '#fff', fontSize: 13, fontWeight: '600' },
  scoreBox:       { backgroundColor: 'rgba(0,0,0,0.35)', borderRadius: 16, padding: 20, gap: 8, minWidth: 200 },
  scoreBoxText:   { color: '#fff', fontSize: 17, fontWeight: '600', textAlign: 'center' },

  // ── 1. Header
  header:         { backgroundColor: 'rgba(0,0,0,0.35)', paddingHorizontal: 14, paddingVertical: 7, gap: 4 },
  roundText:      { color: '#e8b84b', fontWeight: '700', fontSize: 13, textAlign: 'center' },
  statusPill:     { borderRadius: 20, paddingHorizontal: 14, paddingVertical: 5, alignSelf: 'center' },
  statusPillMy:   { backgroundColor: '#e8b84b' },
  statusPillCpu:  { backgroundColor: 'rgba(255,255,255,0.15)' },
  statusText:     { fontWeight: '700', fontSize: 12, color: '#1a1a2e' },

  // ── 2. CPU area
  cpuArea:        { height: 152, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)', paddingHorizontal: 10, paddingTop: 8, paddingBottom: 10 },
  cpuTopRow:      { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  cpuHandPile:    { flexDirection: 'row', alignItems: 'center' },
  cardBack:       { width: 26, height: 38, backgroundColor: '#1a5276', borderRadius: 5, borderWidth: 1, borderColor: '#2980b9' },
  cpuLabel:       { color: 'rgba(255,255,255,0.4)', fontSize: 11 },

  // ── Melds scroll (shared for cpu + user)
  meldsScroll:        { flex: 1 },
  meldsScrollContent: { alignItems: 'center', paddingHorizontal: 2, paddingVertical: 6, gap: 6 },
  emptyMeldsHint:     { minHeight: 68, borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.15)', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 6, justifyContent: 'center' },
  emptyMeldsText:     { color: 'rgba(255,255,255,0.2)', fontSize: 11 },
  meldGroup:          { backgroundColor: 'rgba(0,0,0,0.3)', borderRadius: 8, padding: 4, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  meldGroupHighlight: { borderColor: '#e8b84b', borderWidth: 2 },
  meldLabel:          { color: 'rgba(255,255,255,0.4)', fontSize: 8, marginBottom: 2 },
  meldCards:          { flexDirection: 'row' },

  // ── 3. Table row
  centerRow:      { height: 106, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)' },
  deckPile:       { width: 60, height: 84, backgroundColor: '#1a5276', borderRadius: 10, borderWidth: 2, borderColor: '#2980b9', alignItems: 'center', justifyContent: 'center', gap: 2 },
  pileLabel:      { color: '#fff', fontSize: 10, fontWeight: '700' },
  deckCount:      { color: '#7fb3d3', fontSize: 22, fontWeight: '800' },
  tapHint:        { color: '#e8b84b', fontSize: 9, fontWeight: '700' },
  discardPile:    { width: 60, height: 84, backgroundColor: '#1e3a2f', borderRadius: 10, borderWidth: 2, borderColor: '#27ae60', alignItems: 'center', justifyContent: 'center' },
  emptyPileText:  { color: 'rgba(255,255,255,0.3)', fontSize: 10 },
  penaltyBadge:   { position: 'absolute', bottom: -10, backgroundColor: '#e74c3c', borderRadius: 8, paddingHorizontal: 5, paddingVertical: 2 },
  penaltyBadgeText: { color: '#fff', fontSize: 8, fontWeight: '700' },
  scorePanel:     { alignItems: 'center', minWidth: 60 },
  scoreName:      { color: 'rgba(255,255,255,0.5)', fontSize: 10 },
  scoreNum:       { color: '#fff', fontSize: 22, fontWeight: '800' },
  scoreDivider:   { height: 1, width: 32, backgroundColor: 'rgba(255,255,255,0.15)', marginVertical: 3 },
  thinkingBadge:  { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.3)', alignItems: 'center', justifyContent: 'center' },
  dimmed:         { opacity: 0.35 },

  // ── 4. User melds
  userMeldsArea:  { height: 118, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)', paddingHorizontal: 10, paddingVertical: 8 },

  // ── 5. Action bar
  actionBar:      { minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: 'rgba(0,0,0,0.3)' },
  meldBtn:        { backgroundColor: '#e8b84b', paddingHorizontal: 22, paddingVertical: 10, borderRadius: 24, borderBottomWidth: 3, borderBottomColor: '#c49a0a' },
  meldBtnText:    { color: '#1a1a2e', fontWeight: '800', fontSize: 14 },
  discardBtn:     { backgroundColor: '#e74c3c', paddingHorizontal: 22, paddingVertical: 10, borderRadius: 24, borderBottomWidth: 3, borderBottomColor: '#a93226' },
  discardBtnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  clearBtn:       { backgroundColor: 'rgba(255,255,255,0.14)', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  clearBtnText:   { color: '#fff', fontWeight: '700', fontSize: 14 },
  actionHint:     { color: 'rgba(255,255,255,0.35)', fontSize: 12, textAlign: 'center' },

  // ── 6. Hand
  handArea:       { flex: 1, minHeight: 0, paddingTop: 6 },
  handToolbar:    { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, marginBottom: 4 },
  handInfo:       { color: 'rgba(255,255,255,0.55)', fontSize: 11 },
  arrangeBtns:    { flexDirection: 'row', gap: 6 },
  arrangeBtn:     { backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' },
  arrangeBtnText: { color: '#e9f3ea', fontSize: 11, fontWeight: '600' },

  handGrid:       { flex: 1, minHeight: 0, position: 'relative' },
  gridCard:       { position: 'absolute', left: 0, top: 0 },
  placeholder:    { position: 'absolute', left: 0, top: 0, borderRadius: 7, borderWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(232,184,75,0.7)', backgroundColor: 'rgba(232,184,75,0.12)' },

  // ── Card
  card:           { backgroundColor: '#fff', borderRadius: 7, borderWidth: 2, borderColor: '#ddd', alignItems: 'center', justifyContent: 'space-between' },
  cardCorner:     { fontWeight: '800', alignSelf: 'flex-start' },
  cardCenter:     { fontWeight: '400' },
  cardSelected:   { borderColor: '#e8b84b', borderWidth: 2.5, shadowColor: '#e8b84b', shadowOpacity: 0.7, shadowRadius: 6 },
});
