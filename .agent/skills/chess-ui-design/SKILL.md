---
name: chess-ui-design
description: Visual system, layout, motion and chess-specific UI rules for Chess Coach (design "Tournament clock"). Read before touching any screen, CSS or board visuals.
---

# Chess UI Design: "Tournament clock"

Our own design, inspired by a chess-site feel and a club tournament clock: walnut case, ivory and dark keys, an LCD window, a red lamp. Never copy another chess site's logo, pieces, icons, colours or wording.

## Files
- `src/styles/tokens.css` is the only place a colour, font, radius, shadow or duration is defined. Every other file uses `var(--…)`.
- New UI goes in new components and new CSS files (`play-shell.css`, `play-panel.css`, `buttons.css`, `review.css`, `puzzles.css`, `modes.css`, `home.css`, `shell.css`, …). Do not grow `app.css` or the giant files (`PlayScreen`, `ReviewScreen`, `PuzzleScreen`, `useCoach`, `useMatch`).

## Themes and tokens
- Two themes: **Hall** (dark, default) and **Day** (light). `data-theme` on `<html>` stays `'dark' | 'light'` (dark = Hall, light = Day). UI labels say Hall and Day.
- Core tokens: `--bg`, `--surface`, `--surface-2`, `--line`, `--rule`, `--text`, `--text-2`, `--muted`.
- Keys: `--key`, `--key-edge`, `--key-ink`, `--key-hover`, `--key-depth` (dark keys); `--ivory`, `--ivory-edge`, `--ivory-ink`, `--ivory-hover` (the primary key; in Day the "ivory" key is the dark walnut one).
- Case and accents: `--case`, `--case-dark`, `--inlay`, `--ink-red` (underlines, focus, lamp), `--ink-red-text` (ink red used as text, tuned to 4.5:1), `--lamp`, `--focus-ring`.
- LCD: `--lcd-bg`, `--lcd-ink`, `--lcd-ghost`, `--font-lcd`.
- Classification: `--class-{best,great,good,book,inaccuracy,mistake,blunder}` plus `-bg` and `-tint` variants.
- Older names (`--bg-surface`, `--text-primary`, `--accent`, …) are aliases of the new palette so old markup keeps working. Use the new names in new code.
- Spacing `--space-1…7`; radii 6 / 10 / 14 (`--radius-sm/md/lg`).
- Board themes: Claret (default), Wood, Green, Slate via `data-board-theme`. Coordinates on every theme clear 4.5:1.

## Fonts
- Self-hosted, latin subset, in `src/assets/fonts/`. No font CDNs.
- **Archivo** (variable, 100–900) for everything: `--font-sans`, also `--font-display`.
- Display titles: Archivo at `font-stretch: var(--display-stretch)` (62%), `font-weight: var(--display-weight)` (800), `letter-spacing: var(--display-tracking)`. Use the condensed cut only on titles of 1rem and up; smaller section titles use normal width, weight 700.
- **DSEG7** (`--font-lcd`) only inside LCD windows, for numbers (eval, clock, streak). It loads only when an LCD shows.
- Numbers that line up (eval, move numbers): `font-variant-numeric: tabular-nums`.

## Keys (buttons)
- One button system: `src/components/ui/Button.tsx` (variants primary, secondary, link, icon, ghost, danger; sizes md, sm, xs; optional `kbd` hint). It renders `.btn` classes styled in `buttons.css`.
- A key has a 1px edge and a solid drop of `--key-depth` (`box-shadow: 0 var(--key-depth) 0 var(--key-edge)`). Pressing moves it down by the depth (`--dur-key`, `--ease-key`); a held or active key stays down.
- Primary = ivory key. One primary per area at most.
- Keyboard hint chips (`kbd`) show the shortcut next to the label: H hint, B best move, Backspace take back, F flip, arrows step, ? shortcuts.

## Plungers (turn indicators)
- Each player strip (`PlayerStrip`) ends in a plunger showing whose turn it is: "Your move" / "To move" (raised, red lamp dot) or "Waiting" (pushed down, flat). It says "Check" when the side to move is in check.
- The plunger has a fixed size so changing state never moves anything. Its motion uses `--dur-plunger` (120ms).

## LCD windows
- `.lcd`: small rectangle, `--lcd-bg` background, `--lcd-ink` digits in DSEG7, tabular numbers, radius 3px.
- Used for: eval in the Play scoresheet moment and the phone top bar (`+0.3`, `-0.9`, `M3`), eval change in a moment (`+0.3 → -0.9`), Review header eval (from White's side), Puzzle rush clock (`m:ss`, red under 20s) and streak count.
- An LCD keeps a fixed size for its content so updating it never shifts layout.

## Layout
- Desktop (≥900px): every screen except Play sits in `.app-frame` = 76px `ModeRail` + the screen. Play draws its own rail. The rail's "c" mark is the Home button.
- Play, Review and Puzzle solving share the Play shell: player strip on top, board, player strip below; panel on the right (420px, 340px at ≤1200px). Board size comes from the viewport only, so nothing inside the panel can resize it. The page never scrolls; only the feed pane scrolls.
- Phone (<900px): board full width at the top, panel tabs below, a 60px action bar (Hint / Take back / Best move / More) on Play. Home lists every mode.
- Home: headline, "Continue game" card while a game is live (Play stays mounted but hidden), today's puzzle card, six mode entries (Play, Puzzles, Review last game, Watch, Editor, Import), links to History, Stats and Settings.

## Chess-specific styling
- Pieces: our own **Pebble** set, drawn by `scripts/buildPebblePieces.mjs` (`npm run build:pieces`, no deps). Parts are convex polygons grown by a radius, so outline and rim are exact offsets. Optional faces (`data-piece-faces="off"` hides them). Ghost (coach idea) pieces use the active set.
- Piece set rules: never use pieces copied from another site; every piece must read at 40px and when blurred 2px (squint test); white and black differ by fill and rim, not by detail; recheck the piece QA sheets after any change.
- Board case: walnut box-shadow rings around the board (2px ivory inlay, case, 1px dark edge, one soft shadow). Box-shadow only, so the board box never changes.
- Eval bar: 10px, no label on Play (the number shows in an LCD); hidden on phone.
- Arrows: played moves are solid dark ink with a light outline and a "You played …" chip; coach suggestions are dashed blue with a ghost piece and a "Coach suggests …" chip; threats are dashed red. Shape, not colour alone, tells them apart. Overlapping arrows are offset side by side.
- Classification is always **word + dot** (for example "● Mistake"), never colour alone.

## Coach text never goes on the board
- No coach text, speech bubbles or explanations over the board. The board only carries arrows, square highlights, ghost pieces, short arrow chips and the class badge.
- All coach text goes to the feed in the panel.

## Feed rules (Play scoresheet, Puzzle feed, Review moments)
- Play: a scoresheet of full-move rows (move number, White, Black, class word + dot, eval). Book moves are grouped into one row with the opening name. The latest notable move opens as a big moment: kicker (`10. d4 · Mistake` + LCD eval change), a display-font verdict, a plain why, "Better was …", and keys (Take back, Show the line, Keep playing).
- A new move's remark appears at once as "thinking" (typing dots) and is updated in place when classified (same key): no flicker, no duplicate, no layout jump. A taken-back move's row disappears with it.
- One plan tip per game phase; an opponent slip is shown after the player's next move.
- Puzzle feed: progress notes replace each other, identical consecutive rows are dropped, hints are "Hint n/3", the newest wrong/solved/failed shows as a big moment, max 20 rows, reset per puzzle.
- Review: the Moments tab lists key moments (my inaccuracies, mistakes and blunders, opponent blunders, great moves, the turning point); the move on the board opens in place.
- Feeds auto-scroll only their own pane, never the page.

## Motion
- CSS only, no animation libraries. Animate `transform` and `opacity` only.
- Durations from tokens: `--dur-key` 70ms (key press), `--dur-hover` 140ms, `--dur-move` 180ms (pieces, `PIECE_ANIMATION_MS` in `Board.tsx`), `--dur-plunger` 120ms, `--dur-arrive` 220ms (new feed row or moment), `--dur-sheet` 280ms (sheets, dialogs), `--dur-eval` 400ms (eval bar).
- The class badge on the destination square pops in (scale + fade) when a move is classified.

## Reduced motion
- Under `prefers-reduced-motion: reduce`: piece animation off (`showAnimations: false`), no badge pop, no row or moment slide, no moving typing dots, keys don't move down (colour change only), feed scrolling is instant. Solid vs dashed arrows stay distinct.

## Accessibility
- Text contrast ≥4.5:1 in both themes.
- `:focus-visible` ring uses `--focus-ring` on every interactive element.
- Full keyboard: every action has a button; shortcuts are listed in the "?" dialog. A hidden screen must not take keys.
- Dialogs use `role="dialog"`, `aria-modal` and `aria-labelledby`.

## Settings storage
- Any renamed, removed or added setting gets a safe migration with a version flag and tests (see `appearanceModel`, sound settings v2, `opponentLevel`, `retiredSettings`).
