# calibrachess

A chess coach that runs entirely in your browser. Play a bot, and the coach marks your game the way a trainer would: what each move cost, why, and what was better.

Every move, score and rating comes from Stockfish 19 running on your own device. There is no server and no account, and it works offline after the first visit. If you add your own Gemini key, Gemini may reword an explanation. It never picks or judges a move.

## What you can do

| Mode | What it's for |
|---|---|
| **Play** | A bot from about 800 to 3000, with hints, take back, and a coach that speaks up when a move matters. The game survives a refresh. |
| **Review** | Walk through a finished game: key moments, "Try a better move", best lines. |
| **Puzzles** | 3,400 Lichess puzzles in six levels: practice, streak, 3 or 5 minute rush, a daily puzzle, and your own past misses. |
| **Watch** | Two bots play each other, with commentary and a match report. |
| **Editor and Sandbox** | Set up any position, then play it, analyze it or watch it. |
| **Import** | Your games from Chess.com or Lichess, a pasted PGN, or a file. |
| **History and Stats** | Up to 200 games, your weak spots, and "Practice my mistakes". |

### The nine ratings

Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Blunder. A move is rated by how much win chance it cost:

| Lost win chance | Rating |
|---|---|
| under 2 points | Excellent (Best if it is the engine's own move) |
| 2 to 5 | Good |
| 5 to 10 | Inaccuracy |
| 10 to 20 | Mistake (Blunder if it also hangs a piece) |
| 20 or more | Blunder |

Great is the only strong move in the position. Brilliant is a real sacrifice that works. Book is a known opening move. Inaccuracies and mistakes in the first six moves are rated one step softer.

## Run it

You need Node 22.12 or newer.

```bash
npm install
npm run dev       # http://localhost:5173
```

| Command | What it does |
|---|---|
| `npm test` | Unit tests (Vitest) |
| `npm run lint` | oxlint |
| `npm run build` | Type check, then a production build in `dist/` |
| `npm run preview` | Serve that build. Offline mode only works here, not in `dev` |
| `npm run build:puzzles` | Rebuild `public/puzzles/` from the Lichess database |

`dist/` is plain static files, so any static host works. Serve it over HTTPS, or offline mode stays off.

## Gemini (optional)

Open **Settings > Coach explanations** and paste a key from [Google AI Studio](https://aistudio.google.com/apikey). It stays in your browser, goes only to Google, and is left out of backups.

For local use you can also copy `.env.example` to `.env`. **Never set `VITE_GEMINI_API_KEY` for a public build:** Vite writes it into the site's code, where anyone can read it.

## How it is built

React 19, TypeScript, Vite, chess.js, react-chessboard and Stockfish 19 lite (WebAssembly, in Web Workers). Everything is saved in `localStorage`.

```text
src/
  App.tsx        which screen is showing, and the live game that stays alive behind it
  app/           screen loading, Back button, retired settings
  screens/       one file per screen (Review lives in components/ReviewScreen.tsx)
  components/    shared parts; play/, puzzle/, review/, home/, shell/ and ui/ by area
  chess/         piece names, values and other basics everything shares
  engine/        the Stockfish worker and how bot ratings map to its settings
  analysis/      move ratings, sacrifices, what a trade is worth, repetition
  coach/         threats, patterns, hints, lessons: every word the coach says
  review/        the Review walkthrough and "Try a better move"
  watch/         bot matches, draw rules, commentary, match report
  puzzles/       loading, picking, checking, rating, repeat queue
  game/          the live game and its saved copy
  history/       saved games, openings, storage problems
  stats/         weak spots and "Practice my mistakes"
  data/          backups and PGN export
  import/        Chess.com, Lichess and PGN
  editor/        position editor and its legality checks
  voice/         speech and how moves are read out
  ai/            the optional Gemini rewording, and the checks on what it returns
  pieces/        our own piece set, Calibra
  hooks/ utils/  appearance, sounds, focus, small helpers
  styles/        tokens.css (colours, sizes), scoresheet.css (the look), one file per area
offline/         the service worker, filled in at build time
public/          the engine, the puzzles, the icon
```

Before changing how anything looks, read `.agent/skills/chess-ui-design/SKILL.md`. It holds the design rules, and also the rules for ratings and for what the coach may claim.

### Bot strength

Ratings are approximate. `src/engine/strength.ts` maps them to Stockfish:

| Level | Rating | How |
|---|---|---|
| Beginner | 800 | Skill Level 0, looks 2 half-moves ahead |
| Casual | 1200 | Skill Level 3, looks 4 half-moves ahead |
| Club, Strong, Expert | 1600, 2000, 2400 | Stockfish's own `UCI_Elo` limit |
| Maximum | 3000+ | No limit |

## Credits

- Engine: [Stockfish](https://stockfishchess.org/), GPL-3.0.
- Puzzles: the [Lichess puzzle database](https://database.lichess.org/#puzzles), CC0.
- Board: [react-chessboard](https://github.com/Clariity/react-chessboard), MIT. Rules: [chess.js](https://github.com/jhlywa/chess.js), BSD-2-Clause.
- Fonts: Libre Franklin and Kalam, SIL Open Font License. Licence texts are in `src/assets/fonts/licenses/`.
- Pieces: Calibra is our own. Classic comes with react-chessboard.
