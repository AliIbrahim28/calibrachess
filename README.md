# Chess Coach

A local, browser-first chess coaching app built with **React**, **Vite**, **TypeScript**, **chess.js**, **react-chessboard**, and **Stockfish 19 WASM** (single-threaded lite build). All moves, evaluations, and classifications come strictly from Stockfish running in local Web Workers; an optional Gemini integration rewrites coach explanations in clearer natural language without ever choosing or validating moves.

---

## Features by Stage

- **Stage 1 — Interactive Chessboard**: Legal drag-and-drop and click-to-move, legal square highlights, last-move highlights, promotion picker, full game-over detection (checkmate, stalemate, threefold repetition, insufficient material, 50-move rule), two-column SAN move history with `Back to live`, arrow-key navigation, Undo, Flip Board, and captured pieces.
- **Stage 2 — Stockfish Opponent & Eval Bar**: Two isolated single-threaded WASM Stockfish Web Workers (one opponent configurable from Skill Level 0 to 20, one full-strength analysis engine) and a real-time evaluation bar.
- **Stage 3 — Move Classification**: Classifies every player move using full-strength Stockfish MultiPV (`Brilliant`, `Great`, `Best`, `Excellent`, `Good`, `Inaccuracy`, `Mistake`, `Blunder`, plus `Book` for known openings) with corner badges, icons in the move list, expandable last-move analysis strip, and optional debug metrics.
- **Stage 4 & 4B — Live Coach, Voice & Board Lessons**: Pre-move opponent threat detection, progressive `"Ask first"` / `"Always show"` best-move reveal with line preview, post-move warnings with Take Back / 3-step Hints / Continue, strategy plans by phase, animated board arrows, translucent cloud thought-bubbles, Web Speech narration, and replayable transcript.
- **Audio & End-of-Game Polish**: Zero-dependency Web Audio API synthesized sounds for moves, captures, checks, game outcomes, and every move classification rank, individual persisted switches in Settings, and a flat end-of-game overlay.
- **Stage 6 — Optional Gemini Explanations**: Structured engine-fact prompts, strict response validator (rejects invented moves, inaccurate evaluations, or malformed JSON), 60-second rate-limit cooldown, in-memory + `localStorage` explanation cache (max 500 entries), 2-second voice wait with template fallback, and post-game Review Summary + `"Explain all mistakes"` batch queue.
- **Stage 7 — History, My Weaknesses Stats, Export/Import & Offline Polish**:
  - **History tab**: Auto-saves up to 200 finished games with versioned schema migration (`v1` → `v2`), search by opening/title, filters (result, color, mode, Stockfish strength range), sort, inline rename, single-game PGN download, review without re-analyzing, `"Analyze now"` for unanalyzed saves, and safe `"Delete all history"` confirmation.
  - **Stats tab ("My Weaknesses")**: Accuracy trend line and errors-per-game bar charts (last 20 games), phase breakdown (Opening / Middlegame / Endgame), mistake-type horizontal chart, time-of-damage metrics, White vs Black accuracy split, top 3 rule-based focus areas, optional Gemini 3-sentence training plan, and **"Practice my mistakes"** interactive queue with persisted solved state.
  - **Data Export & Import**: Full JSON backup (`chess-coach-backup-YYYY-MM-DD.json`, API keys strictly excluded), validated import (Merge or Replace, 20 MB limit), full PGN history export, storage usage meter, and Reset Settings.
  - **Offline & Final Polish**: First-run 3-step welcome dialog, `?` keyboard shortcuts dialog, React Error Boundary with one-click data export, Service Worker for offline play (never caches Gemini API calls), brass chess-knight SVG favicon, and lazy-loaded secondary tabs.
- **Watch Two Engines (Part A — Home, Bot Setup & Engine vs Engine Match)**:
  - **Home Screen**: Mode selector (`Play a game` and `Watch two engines`), `"Last used"` tag, quick links (`Open last review`, `History`, `Stats`, `Settings`), and a persistent **Home** button in the header on every screen (with `"Leave this game?"` confirmation when a game or match is in progress).
  - **Bot Setup & Match Runner**: Pick White and Black bot strengths (`Beginner ~800` through `Maximum ~3000+` or a custom approximate rating slider), `"Same strength for both"`, `Swap`, thinking time (`0.2–2.0 s`), move pace (`0.5–5.0 s`), opening variety (`Standard start`, `Random short opening`, `Custom FEN`), 150-move draw safety cap, and optional `"Auto-stop when decided"` (`+10` pawns for 8 consecutive moves).
  - **Live Playback & Both-Sides Classification**: Play/Pause (`Space`), Step one move while paused, speed selector (`0.5x`, `1x`, `2x`, `4x`), non-blocking history browsing (`←`/`→`, `Home`/`End`, `Back to live`), white-black eval bar, and full-strength Stockfish move classification with shared per-FEN cache for both bots.
- **Puzzles — Offline Tactical Training with the Coach**:
  - **Bundled Lichess CC0 Puzzle Library**: 3,400 curated tactical puzzles across 6 difficulty levels (`Beginner` <900, `Easy` 900–1199, `Medium` 1200–1599, `Hard` 1600–1999, `Expert` 2000–2399, `Master` 2400+), lazy-loaded per level and cached by the Service Worker for full offline play.
  - **Modes & Adaptive Rating**: Practice (5 / 10 / 20 / Endless), Streak (continue until first mistake), Timed Rush (3 or 5 minutes, -10s penalty, auto-pauses when tab is hidden), deterministic offline Daily Puzzle, and spaced-repetition **My Mistakes** queue. Adaptive Elo puzzle rating (`K=40` for first 20 puzzles, then `K=24`, floor 400).
  - **Progressive Hints, Alternative Winning Moves & Coach Explanations**: 3-step progressive hints (`H`), optional Stockfish verification for alternative winning moves (`Accept other winning moves`), `"What to learn"` breakdown with solution playback, wrong-move refutation arrow, independent `'puzzle'` voice channel (`M`), and optional validated Gemini rewriting.
- **Board Editor ("Set up a position") & Sandbox**:
  - **Interactive Board Setup**: Piece palette (click or drag to place, drag to move, drag off board / eraser / right-click / long-press to remove, king auto-moves instead of duplicating, rank-1/8 pawns blocked), 60-step Undo/Redo (`Ctrl+Z`/`Ctrl+Y`), Mirror, Flip, 6 built-in templates, FEN/PGN paste & copy, autosaved draft, and **My positions** library (up to 100 positions, exported/imported in backup schema `v5`).
  - **Strict Position Legality Validator (`src/editor/validate.ts`)**: Live validation of kings, adjacent kings, back-rank pawns, piece/pawn totals, promotion budget, doubled-pawn capture counts, check rules (non-mover not in check, triple checks, impossible double checks such as two non-sliders or collinear sliders), en passant legality, and castling consistency, with one-click Fix actions and terminal notices (checkmate, stalemate, insufficient material). *Reachability limit*: full retrograde proof from the standard starting position is not attempted; clearly impossible structural and check configurations are rejected while unusual-but-legal setups show a gentle note.
  - **Play from Setup**: Launch **Play both sides myself** (Sandbox with eval bar, Best move here, `"What can my opponent do?"`, `"What am I threatening?"`, optional move rating, and Continue vs bot), **Play against a bot** (reuses the full Play + Coach experience with FEN move numbering and `"Custom position"` label, excluded from My Weaknesses stats by default unless enabled), or **Watch two engines from here**.

---

## Watch Mode Bot Strength Mapping (Approximate Ratings)

Bot ratings in **Watch two engines** are labeled as **approximate ratings** (`~800` to `~3000+`). On initialization, `Engine` parses `option name UCI_LimitStrength` and `option name UCI_Elo ... min X max Y` from Stockfish's `uci` handshake and configures each bot via `src/engine/strength.ts`:

| Level | Approximate Rating | When `UCI_LimitStrength` / `UCI_Elo` is supported (e.g. `1320–3190`) | Fallback when UCI Elo options are absent |
| --- | --- | --- | --- |
| **Beginner** | `~800` | `UCI_LimitStrength=false`, low `Skill Level` (`0`), `go depth 2` cap | `Skill Level 0`, `go depth 2` cap |
| **Casual** | `~1200` | `UCI_LimitStrength=false`, low `Skill Level` (`3`), `go depth 4` cap | `Skill Level 4`, `go depth 4` cap |
| **Club** | `~1600` | `UCI_LimitStrength=true`, `UCI_Elo=1600`, no depth cap | `Skill Level 7`, no depth cap |
| **Strong** | `~2000` | `UCI_LimitStrength=true`, `UCI_Elo=2000`, no depth cap | `Skill Level 11`, no depth cap |
| **Expert** | `~2400` | `UCI_LimitStrength=true`, `UCI_Elo=2400`, no depth cap | `Skill Level 15`, no depth cap |
| **Maximum** | `~3000+` | `UCI_LimitStrength=false`, `Skill Level 20`, no depth cap | `Skill Level 20`, no depth cap |

Custom ratings between `800` and `3000` use `UCI_LimitStrength=true` + `UCI_Elo=<rating>` whenever inside the engine's advertised `[eloMin, eloMax]` range, interpolate a low `Skill Level` (`0–4`) with a shallow depth cap (`2–5`) below `eloMin`, and use full strength (`Skill Level 20`) at `~3000+` (`>= 2950`).

---

## Setup & Local Development

```bash
cd chess-coach
npm install
npm run dev
```

Open `http://localhost:5173/`.

### Run Tests, Linter & Puzzle Dataset Builder

```bash
npm test              # Vitest unit tests
npm run lint          # oxlint
npm run build:puzzles # Download/build public/puzzles/*.json from Lichess CC0 CSV
```

> **Puzzle Data Attribution**: Puzzles are sourced from the [Lichess Puzzle Database](https://database.lichess.org/#puzzles), released under the **Creative Commons CC0 1.0 Universal (Public Domain)** license. To rebuild offline from a local archive, place `lichess_db_puzzle.csv.zst` at `scripts/data/lichess_db_puzzle.csv.zst` and run `npm run build:puzzles`.

---

## Optional: Setting Up a Gemini API Key

Chess Coach works 100% offline with built-in explanations and requires no API key. If you want Gemini to rewrite coach explanations into warmer, more natural language:

1. Get a free or paid API key from **Google AI Studio**: <https://aistudio.google.com/apikey>.
2. Choose **either** way to configure it:
   - **In the app (Settings tab)**: Open **Settings → Coach explanations**, paste your key into **Gemini API key**, and click **Test connection**.
   - **Via `.env` file**: Copy `.env.example` to `.env` and fill in `VITE_GEMINI_API_KEY`:
     ```env
     VITE_GEMINI_API_KEY=your-key-here
     VITE_GEMINI_MODEL=gemini-3.5-flash-lite
     ```
3. **Changing the model name**: Edit the **Model** input directly in **Settings → Coach explanations** (default: `gemini-3.5-flash-lite`), or set `VITE_GEMINI_MODEL` in `.env`.

> **Privacy & Security Note**: Any API key typed in Settings is stored in your own browser's `localStorage` and sent only to `generativelanguage.googleapis.com`. API keys are **never** included in exported backup files and never printed to the console. Both `VITE_` environment variables and `localStorage` keys are visible in the browser, so this setup is intended for local personal use only.

---

## How Each Mode Works

- **Live Coach Mode**: Toggle **Coach ON** in the header. On your turn, the Coach checks for opponent threats, shows strategic plans, and keeps the best move hidden in `"Ask first"` mode until you click **Show best move**. If you play an inaccuracy, mistake, or blunder matching your threshold, the Coach pauses Stockfish and walks you through what went wrong with Take Back (`Z`), progressive hints (`H`), or Continue (`Enter`).
- **Review Mode**: After a game ends (or when you click any saved game in **History**), click moves in the **Moves** panel (or use `←` / `→`) to inspect move-by-move details, view the **Game Summary**, or click **Explain all mistakes**.
- **Practice My Mistakes**: Open **Stats → Practice my mistakes** to drill up to 20 of your worst blunder/mistake positions one by one. Finding a move rated `Good` or better marks the position solved and moves it to the bottom of your queue.

---

## Folder Structure

```text
chess-coach/
├── public/
│   ├── favicon.svg              # Original brass chess-knight SVG icon
│   └── stockfish/               # Single-threaded Stockfish 19 lite WASM + JS
├── offline/                     # Service worker and the build step that lists its files
├── src/
│   ├── ai/                      # Gemini client, prompts, safety validator, cache, status hook
│   ├── analysis/                # Stockfish MultiPV move classification & queue
│   ├── coach/                   # Rule-based threats, patterns, strategy, lessons, explain
│   ├── components/              # Board, CoachPanel, HistoryTab, StatsTab, Settings, Dialogs
│   ├── data/                    # JSON backup export/import & PGN export
│   ├── engine/                  # Stockfish UCI Web Worker wrapper, strength mapping & lifecycle hook
│   ├── game/                    # Core chess.js game state, review loading, practice mode
│   ├── history/                 # Versioned saved-game storage, migration, openings, filters
│   ├── hooks/                   # Appearance, focus trap, game history, lesson player, sounds
│   ├── screens/                 # HomeScreen, PlayScreen, WatchSetupScreen, WatchScreen
│   ├── stats/                   # Aggregated weakness stats, focus areas, practice queue, SVG charts
│   ├── styles/                  # Design tokens (tokens.css) & flat UI styles (app.css)
│   ├── utils/                   # Web Audio API sound synthesizer
│   ├── voice/                   # Web Speech API speaker & SAN-to-speakable converter
│   └── watch/                   # Short openings, match rules (150-move, auto-stop), useMatch runner
├── .env.example
└── vite.config.ts
```

---

## Building & Deploying as a Static Site

Chess Coach compiles into pure static files (HTML, CSS, JS, and single-threaded WASM — no backend server or `SharedArrayBuffer` headers required):

```bash
npm run build
npm run preview
```

Deploy the generated `dist/` folder to any static host (Netlify, Vercel, Cloudflare Pages, GitHub Pages, or an S3/GCS bucket). Once loaded in a browser over HTTPS (or `localhost`), the Service Worker caches the app shell and Stockfish WASM files for offline play.
