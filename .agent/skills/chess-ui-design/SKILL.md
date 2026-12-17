---
name: chess-ui-design
description: Visual system, designs, layout, motion and chess-specific UI rules for Chess Coach (four designs: Scoresheet default, Demo wall, Pocket set, Tournament clock). Read before touching any screen, CSS or board visuals.
---

# Chess UI Design

The app has one structure and four **designs**. A design swaps the whole token set (colours, fonts, type scale, radii, shadows, motion, the three board palettes, the default piece set, icon treatment) through `data-design` on `<html>`. Markup and layout are shared; a design never changes where things are or how big the board is.

| id | Name | First mode | Concept | Fonts | Pieces |
|---|---|---|---|---|---|
| `scoresheet` (default) | Scoresheet | light | A club scoresheet: printed blue rules, navy ink, a red pen for the coach. | Libre Franklin + Kalam | Calibra |
| `demo-wall` | Demo wall | dark | The demo board on a tournament hall wall at night: slate green, chalk words, one yellow magnet for what is live. | Big Shoulders Display + Atkinson Hyperlegible | Chessnut |
| `pocket-set` | Pocket set | light | A plastic travel set: one body colour (picked with the board) shared by case, keys and board. | Baloo 2 + Figtree | Kiwen Suwi |
| `clock` | Tournament clock | dark | The Batch 3 look: walnut case, ivory keys, LCD, red lamp. | Archivo + DSEG7 | Calibra |

Never copy another chess site's logo, pieces, icons, colours or wording.

## Files
- `src/styles/tokens.css` defines every token for Tournament clock and the shared scales. Each other design lives in one file, `src/styles/design-<id>.css`, imported after all other CSS in `src/main.tsx`. Every other CSS file uses `var(--…)` only.
- `src/design/designs.ts` lists the designs (label, concept, first mode, default pieces, board slot names, picker swatch). `designStore.ts` shares the current design with components. `DesignPicker` sits in Settings > Appearance.
- New UI goes in new components and new CSS files. Do not grow `app.css` or the giant files (`PlayScreen`, `ReviewScreen`, `PuzzleScreen`, `useCoach`, `useMatch`).

## Adding or changing a design
- Scope every selector with `:root[data-design='<id>']` (dark: `...[data-theme='dark']`, boards: `...[data-board-theme='x']` and `:root[data-design='<id>'] [data-board-swatch='x']`). `src/design/designs.test.ts` fails if a selector part is unscoped. Later import order beats tokens.css at equal specificity.
- Define both modes in full (every core, key, case, LCD, class, arrow, square and overlay token). Each design is drawn for one mode first; the other must still pass contrast.
- Display type must go through `--font-display`, `--display-weight`, `--display-stretch`, `--display-tracking`; verdicts through `--font-verdict` / `--verdict-weight`. Never hard-code a family or a stretch in a component file.
- Fonts: OFL only, self-hosted woff2 latin subset in `src/assets/fonts/`, OFL text in `src/assets/fonts/licenses/`. At most two families per design. A font only downloads when its design is active.
- Add the id to `DesignId`, `DESIGNS`, the pre-paint map in `index.html`, and the shot map in the proof tools. Run the contrast check on text pairs and board coordinates (≥4.5:1).
- Critique at least twice (Play start, mid-game, blunder, Puzzles, Review, Home; 1440/1024/390; both modes) against the rules below, and log the rounds.

## Design rules (from Batch 4 research)
1. The board is the one crafted object; everything else is quieter.
2. Each design borrows one real object from chess's world. No generic cards.
3. Radius says what a thing is (paper 2–3px, plates 2px, moulded plastic 14–18px); keys own their shape.
4. Shadows are physical (a hard offset, a moulded bottom edge, a lit edge) or absent. Never a soft grey card shadow.
5. Separate by space and grey steps before borders.
6. One accent, one job (Scoresheet red pen = coach marks; Demo wall yellow = what is live; Pocket set body colour = the set itself; Clock red = the lamp).
7. Big type tight (-0.02 to -0.04em), small type plain, sentence case. No all-caps labels.
8. Every palette, the boards included, comes from one colour family.
9. One orchestrated motion per screen; reduced motion turns it off.
10. Words are designed too: plain, short, the same name for the same action.
Avoid: graphite + amber, purple gradients, glassmorphism, Inter/IBM Plex/Roboto/Space Grotesk/Poppins, emoji icons, the same weight everywhere, warm cream + terracotta, tinted #111 near-black.

## Themes and tokens
- `data-theme` on `<html>` is `'dark' | 'light'`. Picking a design switches to its first mode, its first board and its pieces; the person can change each afterwards.
- `?design=<id>` previews a design for one visit without saving. Saves made before designs existed get the default design once (mode, board slot and pieces kept).
- An inline script in `index.html` sets `data-design`, `data-theme` and `data-board-theme` before the app loads, so a light design never flashes dark. Keep it in step with `appearanceModel`.
- Core tokens: `--bg`, `--surface`, `--surface-2`, `--line`, `--rule`, `--text`, `--text-2`, `--muted`.
- Keys: `--key`, `--key-edge`, `--key-ink`, `--key-hover`, `--key-depth`; primary key `--ivory`, `--ivory-edge`, `--ivory-ink`, `--ivory-hover` (the name is historical: in each design it is that design's primary key colour).
- Case and accents: `--case`, `--case-dark`, `--inlay`, `--ink-red`, `--ink-red-text` (as text, ≥4.5:1), `--lamp`, `--focus-ring`, `--board-case` (box-shadow rings round the board), `--case-reach`.
- LCD: `--lcd-bg`, `--lcd-ink`, `--lcd-ghost`, `--font-lcd` (DSEG7 only in Tournament clock).
- Classification: `--best`, `--good`, `--book`, `--inaccuracy`, `--mistake`, `--blunder`, `--brilliant` (plus `--class-*` aliases).
- Board slots are `wood`, `green`, `slate` in `data-board-theme`; each design names them (Clock: Walnut/Olive/Ebony, Scoresheet: Diagram/Ink/Carbon, Demo wall: Slate/Felt/Chalk, Pocket set: Lemon/Mint/Sky, which also set the body colour). Coordinates on every board clear 4.5:1.
- Older names (`--bg-surface`, `--text-primary`, `--accent`, …) are aliases; use the new names in new code.

## Fonts
- Self-hosted, latin subset, in `src/assets/fonts/`. No font CDNs. Licences in `src/assets/fonts/licenses/`.
- Numbers that line up (eval, move numbers): `font-variant-numeric: tabular-nums`.
- Tournament clock: Archivo (titles at `--display-stretch` 62%, weight 800) and DSEG7 in LCD windows only.

## Keys (buttons)
- One button system: `src/components/ui/Button.tsx` (variants primary, secondary, link, icon, ghost, danger; sizes md, sm, xs; optional `kbd` hint). It renders `.btn` classes styled in `buttons.css`.
- A key's depth is the design's: Clock and Pocket set use a solid bottom drop of `--key-depth`, Scoresheet a hard offset, Demo wall shows depth only while pressed. Pressing moves the key by its depth (`--dur-key`, `--ease-key`); a held or active key stays down.
- Primary = the `--ivory` key. One primary per area at most (Review's walkthrough key is plain while "Analyze now" is offered).
- Keyboard hint chips (`kbd`) show the shortcut next to the label: H hint, B best move, Backspace take back, F flip, arrows step, ? shortcuts.

## Plungers (turn indicators)
- Each player strip (`PlayerStrip`) ends in a plunger showing whose turn it is: "Your move" / "To move" (raised, red lamp dot) or "Waiting" (pushed down, flat). It says "Check" when the side to move is in check.
- The plunger has a fixed size so changing state never moves anything. Its motion uses `--dur-plunger` (120ms).

## LCD windows
- `.lcd`: small fixed-size readout, `--lcd-bg` background, `--lcd-ink`, tabular numbers. Clock draws it as a DSEG7 window; other designs restyle it (Scoresheet a ruled box, Demo wall a plate, Pocket set a pill).
- Used for: eval in the Play scoresheet moment and the phone top bar (`+0.3`, `-0.9`, `M3`), eval change in a moment (`+0.3 → -0.9`), Review header eval (from White's side), Puzzle rush clock (`m:ss`, red under 20s) and streak count.
- An LCD keeps a fixed size for its content so updating it never shifts layout.

## Layout
- Desktop (≥900px): every screen except Play sits in `.app-frame` = 76px `ModeRail` + the screen. Play draws its own rail. The rail's "c" mark is the Home button.
- Play, Review and Puzzle solving share the Play shell: player strip on top, board, player strip below; panel on the right (420px, 340px at ≤1200px). Board size comes from the viewport only, so nothing inside the panel can resize it. The page never scrolls; only the feed pane scrolls.
- Phone (<900px): board full width at the top, panel tabs below, a 60px action bar (Hint / Take back / Best move / More) on Play. Home lists every mode.
- Home: headline, "Continue game" card while a game is live (Play stays mounted but hidden), today's puzzle card, six mode entries (Play, Puzzles, Review last game, Watch, Editor, Import), links to History, Stats and Settings.

## Chess-specific styling
- Piece sets in `src/pieces/<set>/`: **Calibra** (our own, bundled), **Kiwen Suwi** (neverRare, CC BY 4.0) and **Chessnut** (Alexis Luengas, Apache 2.0), both lazy-loaded with their licence and ATTRIBUTION.md, plus Classic (react-chessboard). Only permissive licences (no NC, no SA/GPL); credit every licensed set in About > Credits. Ghost (coach idea) pieces use the active set.
- Piece set rules: never use pieces copied from another site; every piece must read at 40px and when blurred 2px (squint test); white and black differ by fill and rim, not by detail; recheck the piece QA sheets after any change.
- Board case: `--board-case` box-shadow rings around the board, drawn per design (walnut case, printed diagram frame, dark lit frame, plastic case). Box-shadow only, so the board box never changes.
- Eval bar: 12px track beside the board (`STILL_BOARD_LAYOUT.evalBarPx` 34 includes the gap), no label on desktop; phone shows the LCD chip.
- Captured pieces are grouped by type with a count; in dark modes they get a thin light edge so black pieces stay visible.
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
- Each design may tune `--ease-key`, `--dur-key` and `--dur-sheet` (ink is quick, a magnet snaps, plastic springs). Defaults from tokens: `--dur-key` 70ms (key press), `--dur-hover` 140ms, `--dur-move` 180ms (pieces, `PIECE_ANIMATION_MS` in `Board.tsx`), `--dur-plunger` 120ms, `--dur-arrive` 220ms (new feed row or moment), `--dur-sheet` 280ms (sheets, dialogs), `--dur-eval` 400ms (eval bar).
- The class badge on the destination square pops in (scale + fade) when a move is classified.

## Reduced motion
- Under `prefers-reduced-motion: reduce`: piece animation off (`showAnimations: false`), no badge pop, no row or moment slide, no moving typing dots, keys don't move down (colour change only), feed scrolling is instant. Solid vs dashed arrows stay distinct.

## Accessibility
- Text contrast ≥4.5:1 in both modes of every design, board coordinates included.
- `:focus-visible` ring uses `--focus-ring` on every interactive element.
- Full keyboard: every action has a button; shortcuts are listed in the "?" dialog. A hidden screen must not take keys.
- Dialogs use `role="dialog"`, `aria-modal` and `aria-labelledby`.

## Settings storage
- Any renamed, removed or added setting gets a safe migration with a version flag and tests (see `appearanceModel`, sound settings v2, `opponentLevel`, `retiredSettings`).
