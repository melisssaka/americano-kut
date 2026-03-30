# 🃏 Americano (Küt)

> A love letter to a Turkish card game tradition — built as a full React Native app with CPU opponent, progressive round logic, and bilingual support.

**🚧 Ongoing project — actively developed**

---

## ▶️ Play Now

You don't need to install anything to try it:

| Platform | How |
|---|---|
| 🌐 **Browser** | Go to [play-americano.surge.sh](https://play-americano.surge.sh) and play instantly |
| 🖥️ **Desktop App** | Visit the homepage and download the desktop version |
| 📱 **iPhone** | On Safari, open [play-americano.surge.sh](https://play-americano.surge.sh) → tap the **Share** button → **"Add to Home Screen"** → it installs like a native app |

---

## 🎮 What Is This?

Americano (also called *Küt*) is a Turkish rummy-style card game played with 2 decks + 2 Jokers (106 cards total). It's inspired by games like *51* and *Okey* but follows its own rule system built around **mandatory melds per round**.

This app is a **1v1 Player vs CPU** implementation of the game, featuring:

- 🔁 **13 progressive rounds**, each with a different opening requirement
- 🤖 **CPU opponent** with meld-aware decision making
- 🃏 **Joker logic** — wild cards that can complete any meld, and can be swapped out once you have the real card
- ➕ **Layoffs** — add cards onto existing open melds on the table
- ⚠️ **Penalty system** — including +50 for illegal discards and double penalties for pair rounds
- 🌍 **English & Turkish UI**

---

## 🎯 How To Play

### The Basics

The game runs for **13 rounds**. The player who empties their hand first wins the round. After all 13 rounds, the player with the **lowest total penalty score** wins.

Each player is dealt **13 cards**. One card is placed face-up to start the discard pile.

### Turn Flow

1. **Draw** — take the top discard card, or draw from the deck
2. **Open** (if you haven't yet) — play the required meld combination for this round
3. **Lay off** (if already opened) — add cards to existing melds on the table
4. **Discard** — end your turn by discarding one card

> ⚠️ You cannot lay off cards or open additional melds on the same turn you first open. Opening immediately ends in a discard.

### Taking a Discarded Card

- On the **very first turn**, the starting player may take the face-up card for free, or draw from the deck
- After the first turn, taking a discarded card **also costs you a penalty card** drawn from the deck
- The CPU can also intercept a discarded card if it's useful (even outside its turn), but must draw a penalty card too

### Melds

| Type | Definition | Example |
|---|---|---|
| **Set (Küt)** | 3–4 cards, same rank, different suits | 7♣ 7♦ 7♥ |
| **Run (Seri)** | 3+ cards, same suit, consecutive | 2♠ 3♠ 4♠ |
| **Pair (Çift)** | 2 identical cards (same rank + suit) | 3♣ + 3♣ |

> Pairs only count toward round requirements — they cannot be placed on the table.

### Joker Rules

- Jokers are wild — they complete any meld
- Once a meld with a Joker is on the table, any player (after opening) can **swap the real card in** and take the Joker back into their hand

### Ace Rules

- ✅ A-2-3 (low)
- ✅ Q-K-A (high)
- ❌ K-A-2 or Q-K-A-2 (wrapping not allowed)

---

## 📋 Round Requirements

| Round | Required Opening |
|---|---|
| 1 | One 3-card Set |
| 2 | One 3-card Run |
| 3 | One 3-card Set + One 3-card Run |
| 4 | Two 3-card Sets |
| 5 | Two 3-card Runs |
| 6 | One 4-card Set |
| 7 | One 4-card Run |
| 8 | One 4-card Set + One 4-card Run |
| 9 | Two 4-card Sets |
| 10 | Two 4-card Runs |
| 11 | Four Pairs |
| 12 | One 5-card Run |
| 13 | Close Hand (finish directly, no table melds) |

---

## 🧮 Scoring

| Card | Penalty Points |
|---|---|
| Number cards (2–10) | Face value |
| Face cards (J, Q, K) | 10 points |
| Ace | 11 points |
| Joker | 25 points |

**Special penalties:**
- Discarding a card that could legally be played onto a table meld → **+50 points**
- Pair rounds (Round 11): failing to finish → **double your remaining card value**

---

## 🛠️ Tech Stack

- **React Native** — cross-platform mobile UI
- **Expo (SDK 52)** — build tooling and device APIs
- **TypeScript** — typed throughout
- **Zustand / Custom Hooks** — game state management
- Custom game engine in `src/engine/`

---

## 🚀 Run Locally

```bash
npm install
npm start
```

Then press `i` for iOS simulator, `a` for Android, or `w` for web.

---

## 📁 Project Structure

```
src/
├── engine/
│   ├── types.ts         # Card, meld, player, and round type definitions
│   ├── rules.ts         # Meld validation, scoring, playability checks
│   └── ai.ts            # CPU decision making
├── hooks/
│   └── useAmericano.ts  # Core game state and turn flow
├── screens/
│   └── GameScreen.tsx   # Main game UI
└── i18n.ts              # English / Turkish strings
App.tsx                  # Entry point
```

---

## 💡 What I Learned Building This

This project pushed me across several areas:

- **Game logic architecture** — modelling 13 distinct round conditions, meld validation, and Joker substitution as clean, testable functions in a dedicated engine layer
- **State management at scale** — keeping turn flow, open melds, player hands, and round state in sync without prop drilling chaos
- **React Native & Expo** — real-world mobile development including simulator setup, native module conflicts, and platform differences
- **TypeScript discipline** — strict typing across a complex domain (cards, melds, game phases) that caught many logic errors early
- **AI/CPU logic** — implementing a rule-aware opponent that evaluates its hand and makes decisions based on game state
- **Cross-platform thinking** — the same codebase runs on iOS, Android, and web

---

## 🗺️ Roadmap

- [ ] Multiplayer support (2–5 players)
- [ ] Smarter CPU strategy
- [ ] Animated card interactions
- [ ] Game history / replay
- [ ] Sound effects

---

*Inspired by the Turkish card game tradition of Americano / Küt. Built with ☕ and a lot of card shuffling.*