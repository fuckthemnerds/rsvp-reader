# Phase 17 Plan 02: Typography Simplification, Dropdown Styling & Submenu Header Redesign Summary

## Objective
Remove themes and presets from Display & Typography, fix dropdown selection box colors (eliminating native light grey widgets and unreadable white text), enforce sharp 0px corners across all boxes, and update the sidebar submenu header to an icon-only arrow with centered title.

## Tasks Completed

### Task 1: Remove themes & presets, fix dropdown colors, and enforce sharp 0px corners
- Removed color presets buttons (`presetLabel`, `presetRow`, and `.rsvp-preset` / `.rsvp-typo-preset-grid` CSS) from Display & Typography, locking the app to the authentic Carbon v11 dark theme while preserving Irlen reading tint overlays.
- Styled `.rsvp-typography-studio select` with `-webkit-appearance: none`, `appearance: none`, dark field background (`#262626`), high-contrast text (`#f4f4f4`), strong 1px border (`#525252`), and custom embedded SVG chevron arrow (`#c6c6c6`) at `right 10px center`.
- Styled select options with explicit dark background `#262626` and text `#f4f4f4` to prevent native OS light grey styling on WebKitGTK / Linux Wayland.
- Enforced strict `border-radius: 0 !important;` across all selects, inputs, ranges, buttons, groups, 2-column grids, and sidebar subpanel controls.
- Commit: `895e4b9`

### Task 2: Redesign sidebar submenu header (icon-only back arrow & centered title)
- Updated subpanel header in `src/ui/sidebar.ts`: removed the text span (`"Back to Menu"`), leaving only the 32x32 `iconArrowLeft()` SVG button while preserving `aria-label="Back to Menu"` and `title="Back to Menu"`.
- Styled `.rsvp-sidebar-header-subpanel`, `.rsvp-sidebar-back`, and `.rsvp-sidebar-subpanel-title` in `src/styles/app.css` with 0 gap and symmetric 32x32 dimensions to match `.rsvp-sidebar-close`, ensuring the title is centered in the header bar.
- Updated `tests/ui/sidebar.test.ts` to assert that `.rsvp-sidebar-back` contains the SVG arrow without text, and clicking it returns the sidebar subview to `'main'`.
- Commit: `e6999c9`

## Verification Evidence
- Vitest suite: All 544 tests passing across 37 test files (`npm test`).
- Typecheck & Build: `tsc --noEmit` and `vite build` completed cleanly with 0 errors.

## Deviations
None.
