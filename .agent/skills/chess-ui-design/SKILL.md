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
- Desktop (`>= 900px`): locked `100dvh` app shell with zero page scroll.
- Narrow (`< 900px`): board pinned at top (`<= 60dvh`) with independently scrolling panels below; phones (`< 600px`) include a bottom tab bar.
- Move list scrolls strictly inside its own container (`scrollTop`), never scrolling the page.

## Chess-specific styling
- **Eval bar**: Flat green/red bar from the player's perspective with a thin 50% center line (or classic White/Black mode in Settings).
- **Board & badges**: Flat legal move dots/rings, crisp class badges aligned to square corners across resizes and flips.
- **Played vs. Coach suggestion arrows (two visual languages by shape, not color alone)**:
  - **Played moves (game history)**: solid arrow with flat dark ink fill (`--played`) and a 2px light outline (`--played-outline`) for contrast on both light and dark squares in both themes, a thin 2px ring on the from-square, destination class highlight + badge, and a small `--bg-surface-2` label chip (`"You played …"` / `"Opponent played …"` / `"White played …"` / `"Black played …"`) with a solid-arrow SVG icon.
  - **Coach suggestions (best move, alternatives, lines, hints)**: dashed blue arrow (`--class-best`, `stroke-dasharray: 6 4`) at the same width as played arrows, a ~55% opacity ghost piece at the destination square inside a dashed blue outline ring, and a label chip (`"Coach suggests …"`) with a lightbulb SVG icon and blue top border. During line previews, the board frame uses a dashed blue border with a flat `"Coach's idea, not the real game"` banner and `"Exit preview"` button.
  - **Threats & refutations**: dashed red arrow (`--class-blunder`) with a `"Threat: …"` or `"Punishment: …"` label chip.
  - **Overlap & reduced motion**: if a played arrow and a suggestion arrow share the same squares, draw them side by side with a small perpendicular offset so both stay visible. Under `prefers-reduced-motion`, disable arrow animations while keeping solid vs. dashed styles distinct.
- **Speech bubble**: Translucent, cloud-shaped speech/thought bubble styled with `color-mix()` against the active theme surface tokens (keeping board squares and pieces underneath clearly visible in both dark and light themes), a small `"Coach"` header chip with an inline SVG icon, subtle trailing thought-cloud dots pointing toward the target square, high-contrast text with a subtle 1px halo, `pointer-events: none`, clamped within board bounds across flips and resizes, and controlled by a persisted **"Board speech bubble"** toggle switch (ON by default) in Coach settings and the header quick-settings popover.
