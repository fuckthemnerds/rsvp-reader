---
phase: 12-dedicated-hub-integrated-reader
plan: 03
wave: 2
status: complete
commits:
  - dc583f5: feat(sidebar): unify submenus into hierarchical left sidepanel
  - b3a4c24: feat(controls): add chunk numeric input box and highlight mode options popover
files_modified:
  - src/ui/sidebar.ts
  - src/ui/typography.ts
  - src/ui/controls.ts
  - src/ui/icons.ts
  - src/styles/app.css
  - src/main.ts
  - tests/ui/sidebar.test.ts
  - tests/ui/controls.test.ts
---

# Phase 12 Plan 03 Summary: Hierarchical Left-Docked Submenus & Enhanced Controls

## Accomplishments

1. **Hierarchical Left-Docked Sidebar Subpanels (`src/ui/sidebar.ts`, `src/ui/typography.ts`, `src/styles/app.css`):**
   - Eliminated disconnected right-side and floating typography panels.
   - Built a hierarchical drill-down subpanel mechanism inside `.rsvp-sidebar`.
   - Replaced sidebar header with `< Back to Menu` navigation header and subpanel title when entering subpanel mode (`getSubview() !== 'main'`).
   - Clicking `< Back to Menu` returns smoothly to the primary navigation menu.
   - Closing and reopening the sidebar cleanly resets back to the main menu.
   - Embedded Typography Studio controls directly inside `.rsvp-sidebar-subpanel` with left-docked layout, hidden inner h2, and custom scroll container.
   - Pressing `Escape` in a subpanel returns to the main menu before closing the sidebar.

2. **Chunk Size Direct Numeric Input (`src/ui/controls.ts`, `src/styles/app.css`, `src/main.ts`):**
   - Implemented `.chunk-input` numeric input (`type="number" min="1" max="7"`) paired with `.chunk-pill`.
   - Allows users to directly type any chunk size between 1 and 7, parsing integers and clamping out-of-bounds or invalid inputs (values < 1 clamp to 1, values > 7 clamp to 7, non-numeric values revert).
   - Synchronized with keyboard shortcuts `[` and `]` and cycling pill button.
   - Rebuilds the RSVP engine immediately on chunk size updates while preserving reading position.

3. **Highlight Mode Popover Menu (`src/ui/controls.ts`, `src/styles/app.css`, `src/main.ts`):**
   - Transformed single-click mode cycling into a Carbon v11 dropdown popover menu (`.rsvp-highlight-menu`).
   - Displays all 5 selectable highlight modes simultaneously with full titles and explanatory descriptions:
     - Basic ORP ("Pivot on first content word (Default)")
     - Phrase-Center ORP ("Pivot on chunk visual center")
     - Bionic Prefix ("Bold leading 35% letters")
     - Hybrid ORP+Bionic ("ORP pivot with bionic bolding")
     - Uniform Clean ("Unembellished uniform text")
   - Displays an active checkmark indicator next to the currently selected mode.
   - Automatically closes upon selection, when clicking outside, or on pressing `Escape`.

4. **Testing & Verification (`tests/ui/sidebar.test.ts`, `tests/ui/controls.test.ts`):**
   - Added 10 tests in `tests/ui/sidebar.test.ts` covering semantic structure, open/close, drill-down, back navigation, and state resets.
   - Added 14 tests in `tests/ui/controls.test.ts` covering chunk input typing, clamping, cycling, highlight menu opening, all 5 options, active checks, and dismissal handlers.
   - 100% green tests across 475 Vitest tests and strict TypeScript typechecking.

## Verification Evidence

- `npm test -- tests/ui/sidebar.test.ts`: Passed (10/10 tests)
- `npm test -- tests/ui/controls.test.ts`: Passed (14/14 tests)
- `npm test`: Passed (475/475 tests across 30 test files)
- `npx tsc --noEmit`: 0 errors
- `npm run build`: Success (`dist/assets/index-BiXRkTom.js`, built in 344ms)

## Deviations Handled

1. **Modular Controls Component (`src/ui/controls.ts`):** Extracted `createChunkControl`, `createHighlightControl`, and `createBadgeControls` into `src/ui/controls.ts` to allow isolated unit testing without requiring simulated full-app DOM fixtures or IndexedDB mocks.
2. **Strict Optional Property Types:** Added `| undefined` union to optional options interfaces to satisfy `exactOptionalPropertyTypes: true` in tsconfig.json.
