---
name: chess-ui-design
description: Visual system, colour schemes, layout, motion and chess-specific UI rules for calibrachess (one design, Scoresheet, in two schemes: Scoresheet and Night). Read before touching any screen, CSS or board visuals.
---

# Chess UI Design

One design: a club scoresheet. Printed blue rules, navy ink for what the player writes, a red pen for what the coach marks. It comes in two colour schemes that share every shape, size and position:

| `data-theme` | Name | Idea |
|---|---|---|
| `light` (default) | Scoresheet | The paper pad. |
| `dark` | Night | The same sheet with the lights down: blue-black page, chalk-blue lines, a calmer board. |

Never copy another chess site's logo, pieces, icons, colours or wording.

## Files
- `src/styles/tokens.css` defines every colour (both schemes, board included), font, size, radius, shadow and duration. Every other CSS file uses `var(--…)` only.
- `src/styles/scoresheet.css` is how each shared part is drawn (keys, rail, panel, moments, home cards). It loads after the other drawing files.
- `src/styles/side-layout.css` moves the play shell's parts when a phone lies on its side. Position and size only. It loads last.
- `src/styles/tokens.test.ts` fails if a name is used but never defined, or if a colour exists in one scheme and not the other.
- `src/hooks/appearanceModel.ts` lists the schemes and piece sets and migrates old saves. `LookPickers.tsx` is Settings > Appearance.
- New UI goes in new components and new CSS files. Do not grow `app.css` or the giant files (`PlayScreen`, `ReviewScreen`, `PuzzleScreen`, `useCoach`, `useMatch`, `useChessGame`).

## Design rules
1. The board is the one crafted object; everything else is quieter.
2. **Red belongs to the coach.** Mistakes, blunders, lost points and dangerous buttons are red. Focus rings, switches, live markers, eval bars and selected things are not: use navy ink (`--text`, `--ivory`) or blue ink (`--ink-blue`).
3. Paper is nearly square (2px); keys own 3px. Always `--radius-*`, never a number.
4. Shadows are a hard offset or nothing. Never a soft grey card shadow.
5. Separate by space and rules before boxes.
6. Big type tight (-0.02 to -0.04em), small type plain, sentence case. No all-caps labels.
7. One orchestrated motion per screen; reduced motion turns it off.
8. Words are designed too: plain, short, the same name for the same action.
9. A piece shown outside the board sits on a board square (`--board-light` / `--board-dark`), so black pieces can be seen at night.
Avoid: graphite + amber, purple gradients, glassmorphism, emoji icons, the same weight everywhere, warm cream + terracotta.

## Schemes and tokens
- `data-theme` on `<html>` is `'light' | 'dark'`. An inline script in `index.html` sets it before the app loads, so Night never flashes white. Keep it in step with `appearanceModel`.
- `data-scheme="light" | "dark"` on any element gives it that scheme's colours (Settings uses it to draw each card in its own scheme).
- A new colour goes in both blocks of `tokens.css`. Text needs 4.5:1 on `--bg`, `--surface` and `--surface-2` in both.
- Core: `--bg`, `--surface`, `--surface-2`, `--line`, `--rule`, `--text`, `--text-2`, `--muted`.
- Keys: `--key`, `--key-edge`, `--key-ink`, `--key-hover`, `--key-depth`; primary key `--ivory`, `--ivory-edge`, `--ivory-ink`, `--ivory-hover` (an old name: it is navy on paper and near-white at night).
- Board: `--board-light`, `--board-dark`, `--board-coord-light`, `--board-coord-dark`, `--board-case` (box-shadow rings), `--case-reach`, `--sq-*` highlights, `--arrow-*`.
- Ratings: `--brilliant`, `--great`, `--best`, `--excellent`, `--good`, `--book`, `--inaccuracy`, `--mistake`, `--blunder`, plus `--class-*`, `--class-*-bg` and `--class-*-tint`. Components build those three names at runtime, so a text search won't find every use. `--ink-blue` is the second pen (focus, live markers, hints), never a rating.
- Older names (`--bg-surface`, `--text-primary`, `--accent`, …) are aliases; use the new names in new code.

## Fonts
- Self-hosted, latin subset, in `src/assets/fonts/`, OFL only, licences in `src/assets/fonts/licenses/`. No font CDNs.
- Libre Franklin is the printed form (all UI). Kalam is the handwriting (moves, coach words, verdicts), through `--font-hand` and `--font-verdict`.
- Numbers that line up (eval, move numbers): `font-variant-numeric: tabular-nums`.

## Keys (buttons)
- One button system: `src/components/ui/Button.tsx` (variants primary, secondary, link, icon, ghost, danger; sizes md, sm, xs; optional `kbd` hint). It renders `.btn` classes styled in `buttons.css`.
- A key has a hard offset edge of `--key-depth`. Pressing moves the key onto it (`--dur-key`, `--ease-key`); a held or active key stays down.
- Primary = the `--ivory` key. One primary per area at most (Review's walkthrough key is plain while "Analyze now" is offered).
- Keyboard hint chips (`kbd`) show the shortcut next to the label: H hint, B best move, Backspace take back, F flip, arrows step, ? shortcuts.

## Plungers (turn indicators)
- Each player strip (`PlayerStrip`) ends in a plunger showing whose turn it is: "Your move" / "To move" (raised, ink dot) or "Waiting" (pushed down, flat). It says "Check" when the side to move is in check.
- The plunger has a fixed size so changing state never moves anything. Its motion uses `--dur-plunger` (120ms).

## Eval windows (`.lcd`)
- `.lcd`: small fixed-size readout drawn as a ruled box, tabular numbers.
- Used for: eval in the Play scoresheet moment and the phone top bar (`+0.3`, `-0.9`, `M3`), eval change in a moment (`+0.3 → -0.9`), Review header eval (from White's side), Puzzle rush clock (`m:ss`, red under 20s) and streak count.
- An LCD keeps a fixed size for its content so updating it never shifts layout.

## Layout
- Desktop (≥900px, unless the window is short enough for the sideways phone layout below): every screen except Play sits in `.app-frame` = 76px `ModeRail` + the screen. Play draws its own rail. The rail's "c" mark is the Home button.
- Play, Review and Puzzle solving share the Play shell: player strip on top, board, player strip below; panel on the right (420px, 340px at ≤1200px). Board size comes from the viewport only, so nothing inside the panel can resize it. The page never scrolls; only the feed pane scrolls.
- Phone upright (<900px): board full width at the top, panel tabs below, a 60px action bar (Hint / Take back / Best move / More) on Play. Home lists every mode, and so does the top of every game menu.
- Phone on its side (`isSideLayout`: 560 to 899px wide and wider than tall, or up to 1023px wide and at most 500px tall): board full height on the left; top bar, both players in one row, panel and action bar stacked on the right. Play, Review and Puzzle solving share it. The same condition is written in `useStillBoardSize.ts` and `side-layout.css`; a test compares them.
- Board letters shrink on squares under 46px so they stay clear of the pieces.
- Home: headline, "Continue game" card while a game is live (Play stays mounted but hidden), today's puzzle card, six mode entries (Play, Puzzles, Review last game, Watch, Editor, Import), links to History, Stats and Settings.

## Chess-specific styling
- Piece sets: **Calibra** (our own, `src/pieces/calibra/`, rules in its README) and Classic (react-chessboard). Any new set must be our own or permissively licensed (no NC, no SA/GPL) and credited in About > Credits. Ghost (coach idea) pieces use the active set.
- Piece rules: every piece must read at 40px and as a 20px captured piece; White and Black share one shape and differ by fill; the foot stays clear of the board letters.
- Board case: `--board-case` box-shadow rings (a printed frame). Box-shadow only, so the board box never changes.
- Eval bar: white and black by default (green and red is a choice in Settings). 12px track beside the board (`STILL_BOARD_LAYOUT.evalBarPx` 34 includes the gap), no label on desktop; phone shows the LCD chip.
- Captured pieces are grouped by type with a count; at night they get a thin light edge so black pieces stay visible.
- Arrows in Review, Puzzles, Editor and Sandbox: played moves are solid dark ink with a light outline, coach suggestions are dashed green with a ghost piece, threats are dashed red. Shape, not colour alone, tells them apart. Overlapping arrows are offset side by side.
- Arrows on Play and Watch are all solid and differ by colour only (blue, green, red). That is a known gap, not the rule to follow.
- Arrow labels ("You played …", "Coach suggests …") are for screen readers. They are not drawn on the board.
- Nine ratings, best first: Brilliant `!!`, Great `!`, Best (star), Excellent (double tick), Good (tick), Book (open book), Inaccuracy `?!`, Mistake `?`, Blunder `??`. Names, order and one-line meanings live in `MOVE_MARK_META` (`src/analysis/types.ts`), the drawings in `MoveClassGlyph`. Always show the icon, with the word where there is room, never colour alone.
- Brilliant means a real sacrifice that works (`src/analysis/sacrifice.ts`), so it stays rare. Great skips easy recaptures and mate in one. Book is only a label: the rating underneath is kept, and a book move that goes wrong shows its rating.
- Ratings go by the win chance a move cost. One exception: a Mistake that really loses a piece is a Blunder. Walking into a mate in a lost game, an even trade or the engine's own move is never a Blunder. In the first six moves Inaccuracy and Mistake are one step softer, except in Practice and "Try a better move". A game drawn by repetition counts as a draw.
- The coach only says what the board shows. "Won", "hanging", "defends", "developing" and the like come from the checks in `src/analysis/exchange.ts` and `src/coach/moveFacts.ts`; add a check there before adding a claim, and a test in `src/coach/truthful.test.ts`. When there is nothing concrete to say, name the move and stop: no stock phrases like "keeps your pieces coordinated".

## Coach text never goes on the board
- No coach text, speech bubbles or explanations over the board. The board only carries arrows, square highlights, ghost pieces and the class badge.
- All coach text goes to the feed in the panel.
- While a line is previewed the board gets a dashed green frame, and "Coach's idea, not the real game" stands on the lower player strip (`PreviewDock`; the sandbox toolbar in Sandbox).

## Feed rules (Play scoresheet, Puzzle feed, Review moments)
- Play: a scoresheet of full-move rows (move number, White, Black, rating icon + word, eval). Book moves are grouped into one row with the opening name. The latest notable move opens as a big moment: kicker (`10. d4 · Mistake` + LCD eval change), a display-font verdict, a plain why that names the better move once ("Better was d4, then c5 e4."), and keys (Take back, Show the line, Keep playing). An Inaccuracy keeps its verdict at note size (18px): the big pen is for mistakes, blunders and moves worth celebrating.
- A new move's remark appears at once as "thinking" (typing dots) and is updated in place when classified (same key): no flicker, no duplicate, no layout jump. A taken-back move's row disappears with it.
- One plan tip per game phase (it follows the position while the moves are still book); an opponent slip is shown after the player's next move.
- Puzzle feed: progress notes replace each other, identical consecutive rows are dropped, hints are "Hint n/3" (the idea, then the piece, then the move), the newest wrong/solved/failed shows as a big moment, max 20 rows, reset per puzzle.
- Review: the Moments tab lists key moments (my inaccuracies, mistakes and blunders, opponent blunders, great moves, the turning point); the move on the board opens in place.

## Motion
- CSS only, no animation libraries. Move things with `transform` and `opacity`, never with size or position. The eval bar's height and the progress bars' width are the only exceptions; colours may fade.
- Durations from tokens: `--dur-key` 60ms (key press), `--dur-hover` 140ms, pieces 180ms (`PIECE_ANIMATION_MS` in `Board.tsx`), `--dur-plunger` 120ms, `--dur-arrive` 220ms (new feed row or moment), `--dur-sheet` 240ms (sheets, dialogs), `--dur-eval` 400ms (eval bar).
- The class badge on the destination square pops in (scale + fade) when a move is classified.

## Reduced motion
- Under `prefers-reduced-motion: reduce`: piece animation off (`showAnimations: false`), no badge pop, no row or moment slide, no moving typing dots, keys don't move down (colour change only), feed scrolling is instant. Solid vs dashed arrows stay distinct.

## Accessibility
- Text contrast ≥4.5:1 in both schemes, board coordinates included.
- `:focus-visible` ring uses `--focus-ring` on every interactive element.
- Full keyboard: every action has a button; shortcuts are listed in the "?" dialog. A hidden screen must not take keys.
- Dialogs use `role="dialog"`, `aria-modal` and `aria-labelledby`.

## Settings storage
- Any renamed, removed or added setting gets a safe migration with a version flag and tests (see `appearanceModel`, sound settings v2, `opponentRating`, `retiredSettings`).
