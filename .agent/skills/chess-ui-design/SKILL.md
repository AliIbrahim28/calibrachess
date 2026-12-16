---
name: chess-ui-design
description: Layout, visual design tokens, and chess-specific UI conventions for Chess Coach.
---

# Chess UI Design

## Visual System
- Warm charcoal and cream palette with burnished brass accent (`src/styles/tokens.css`).
- Serif headings, sans UI controls, monospace SAN moves and evaluations.
- Flat surfaces separated by 1px hairline borders; no neon glows, no gradients, no emoji.
- Dark theme default with a persisted Light theme toggle and three board themes (`wood`, `green`, `slate`).

## Layout
- Desktop (`>= 900px`): locked `100dvh` app shell with zero page scroll. On Play, the board (with eval bar) takes all the room left of a fixed-width (384px) coach panel; nothing shifts when coach messages arrive.
- Narrow (`< 900px`): board pinned at top (`<= 60dvh`) with the coach feed directly below it and independently scrolling panels; board controls stay reachable without page scroll. Phones (`< 600px`) include a bottom tab bar. The last-move card is hidden below 900px on Play because the feed already shows that verdict.
- Move list scrolls strictly inside its own container (`scrollTop`), never scrolling the page.

## Chess-specific styling
- **Eval bar**: Flat green/red bar from the player's perspective with a thin 50% center line (or classic White/Black mode in Settings).
- **Board & badges**: Flat legal move dots/rings, crisp class badges aligned to square corners across resizes and flips.
- **Played vs. Coach suggestion arrows (two visual languages by shape, not color alone)**:
  - **Played moves (game history)**: solid arrow with flat dark ink fill (`--played`) and a 2px light outline (`--played-outline`) for contrast on both light and dark squares in both themes, a thin 2px ring on the from-square, destination class highlight + badge, and a small `--bg-surface-2` label chip (`"You played …"` / `"Opponent played …"` / `"White played …"` / `"Black played …"`) with a solid-arrow SVG icon.
  - **Coach suggestions (best move, alternatives, lines, hints)**: dashed blue arrow (`--class-best`, `stroke-dasharray: 6 4`) at the same width as played arrows, a ~55% opacity ghost piece at the destination square inside a dashed blue outline ring, and a label chip (`"Coach suggests …"`) with a lightbulb SVG icon and blue top border. During line previews, the board frame uses a dashed blue border with a flat `"Coach's idea, not the real game"` banner and `"Exit preview"` button.
  - **Threats & refutations**: dashed red arrow (`--class-blunder`) with a `"Threat: …"` or `"Punishment: …"` label chip.
  - **Overlap & reduced motion**: if a played arrow and a suggestion arrow share the same squares, draw them side by side with a small perpendicular offset so both stay visible. Under `prefers-reduced-motion`, disable arrow animations while keeping solid vs. dashed styles distinct.

## Coach text (no text on the board)
- **Never draw coach text over the board.** No speech or thought bubbles. The board only carries arrows, square highlights, ghost pieces, short arrow label chips and the class badge.
- All coach text goes to the **coach feed** in the Coach panel (`src/components/coachFeed/`): a chat-style list with a small original SVG coach avatar (no emoji), newest message at the bottom, auto-scrolling to the newest.
- Every player move gets one message with a short move label (`12. Nf3`, `12... Nf6`) and, once known, its class chip (own SVG glyph + label, colours from `--class-*` tokens).
- Within ~100ms of a player move the message appears as **"thinking"** (three animated dots). When Stockfish classifies the move, the same message element is updated in place (same key), so there is no flicker, duplicate or layout jump. A taken-back move's message disappears with it.
- Lesson narration (warning walkthroughs, praise, threat/best-move/strategy tips) is written into the feed: lines attached to the move they explain, revealed step by step while the lesson plays; other tips appear as their own "Coach tip" message.
- The live warning text (headline, why, pattern, next time, hints) sits inside that move's message; its buttons (Take back, Hint, Continue) and the Position / Show best move / Strategy cards sit in the action dock under the feed. The feed and the dock scroll on their own; the page never scrolls.

## Motion
- CSS only, no animation libraries. Use transform/opacity so nothing reflows.
- Pieces: react-chessboard animation 180ms (`PIECE_ANIMATION_MS` in `Board.tsx`), player and bot moves alike.
- Class badge on the destination square: pops in (scale + fade, ~200ms) each time a new move is classified.
- New coach message: fade + 6px slide up, 150ms. Replaced message content: 150ms fade.
- Typing dots: 1s loop, staggered 150ms.
- Coach panel buttons: hover changes border/background; press scales to 0.97.
- **Reduced motion** (`prefers-reduced-motion: reduce`): no movement animations at all. Piece animation is off (`showAnimations: false`), badge/message/dot animations are off, buttons do not scale, feed scrolling is instant; state changes are immediate.
