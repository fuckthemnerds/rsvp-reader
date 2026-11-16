# Phase 22 Plan 01 Summary: Mobile Responsive Viewport & Player Paragraph Navigation

Implemented MOB-01 by adding `nextParagraph()` navigation to the RSVP engine `Player`, decoupling typography font sizing into CSS custom properties, and implementing responsive per-frame dynamic fit auto-scaling in the RSVP viewport alongside decoupled context line styling so 1–4 word chunks up to `L_max = 28` and context lines never clip horizontally on 360–412px mobile viewports while strictly maintaining the three-column anti-jitter ORP contract (<0.05px pivot variance and `viewportStylesheet()` free of `font-size:`).

## Tasks Completed

| Task | Name | Commit | Files | Result |
|---|---|---|---|---|
| Task 1 | Add nextParagraph() navigation to Player and verify with unit tests | `f70c53f` | `src/engine/player.ts`, `tests/player.test.ts` | Complete (27 unit tests pass) |
| Task 2 | Implement dynamic fit auto-scaling in viewport, typography custom properties, and decoupled context lines | `f3ed88d` | `src/ui/viewport.ts`, `src/ui/typography.ts`, `src/styles/app.css`, `tests/ui/viewport.test.ts` | Complete (all 38 viewport tests pass, jitter variance 0.0078px) |

## Key Changes

1. **Player `nextParagraph()` Navigation (`src/engine/player.ts`)**:
   - Added `nextParagraph(): void` to the `Player` interface and `createPlayer` return object.
   - Searches forward from active `chunkIndex` up to `chunks.length - 2` for a chunk ending with `paragraphEnd === true`.
   - Jumps to `j + 1`, resetting `frameIndex` to 1 and rescheduling active playback frame if running.
   - Clamps cleanly to `chunks.length - 1` if within the final paragraph.

2. **Typography Custom Property Decoupling (`src/ui/typography.ts`)**:
   - Replaced direct `root.style.fontSize = "${size}px"` with CSS custom properties `--rsvp-user-font-size`, `--rsvp-font-size`, and documentElement's `--rsvp-font-size`.
   - Prevents inline element styles from overriding media queries and forcing child elements (`.rsvp-context-lines`) to lock to 48px.

3. **Per-Frame Dynamic Fit Auto-Scaling (`src/ui/viewport.ts`)**:
   - Clears `grid.style.fontSize` before layout checks to ensure initial unscaled layout.
   - Measures `preCell` and `postCell` `scrollWidth / clientWidth` ratio in browser layout engines.
   - When `maxRatio > 1.01`, auto-scales `grid.style.fontSize = Math.max(12, Math.floor((basePx / maxRatio) * 0.96 * 10) / 10)px` so chunks up to `L_max = 28` fit inside narrow viewports (360–412px) without horizontal clipping.
   - Kept `viewportStylesheet()` string completely free of `font-size:` and `font-family:`, strictly respecting anti-jitter contracts.

4. **Decoupled Context Line & Mobile Viewport Styling (`src/styles/app.css`)**:
   - Viewport host applies `font-size: var(--rsvp-user-font-size, 48px)`.
   - Dimmed context lines styled with `font-size: clamp(14px, 0.35em, 20px)`, `line-height: 1.4`, `word-break: normal`, `overflow-wrap: break-word`.
   - Under `@media (max-width: 640px)`: responsive clamps `.viewport-host { padding: var(--cds-spacing-04) var(--cds-spacing-03); font-size: min(var(--rsvp-user-font-size, 48px), clamp(22px, 7.5vw, 32px)); }` and `.rsvp-context-lines { font-size: clamp(12px, 3.4vw, 15px); line-height: 1.35; padding: 0 var(--cds-spacing-02); }`.

## Verification Evidence

- `npm test tests/player.test.ts`: 27 passing tests (including `nextParagraph` jump from start, jump from middle, boundary jump, and playing reschedule).
- `npm test tests/viewport.test.ts tests/ui/viewport.test.ts`: 38 passing tests (including CSS contract invariance tests, typography custom properties, and dynamic font auto-scaling on overflow).
- `npm test`: Full test suite passes — 42 test files, 638 tests all green.
- `npm run typecheck`: Strict TypeScript typecheck cleanly passes with zero errors.
- `npx @biomejs/biome check`: Biome formatting and lint checks cleanly pass with zero errors.
- `npm run test:jitter`: Playwright anti-jitter test passed with max-min pivot variance of 0.0078px (< 0.05px threshold).
