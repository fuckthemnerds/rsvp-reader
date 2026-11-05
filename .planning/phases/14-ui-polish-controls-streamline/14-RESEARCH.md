# Phase 14 Research: UI Polish, Controls Streamline & Design Refinements

## Executive Summary

Phase 14 refines the reader interface based on direct visual and behavioral feedback:
1. **Chunk Size Popover Picker (1–4 Words)**: Replace `+` / `-` stepper buttons with a single picker button that opens a popover (1, 2, 3, 4 words) matching the highlight mode UX, and ensure words fit comfortably on screen.
2. **Simplified Highlight Modes**: Focus highlight modes on two primary options: **ORP** (always phrase-center for 1 or >1 words) and **Bionic with ORP** (phrase-center ORP + bold prefixes).
3. **Keyboard Shortcut 'H'**: Pressing `H` opens/toggles the Reading Hub & Dashboard directly (pausing playback if reading).
4. **Top-Bar Flush Alignment & Fullscreen Button Uniformity**: Remove `padding-left: 16px` on the top bar so the hamburger button sits flush on the left; strip unnecessary box borders and backdrops from the fullscreen button so both buttons are uniform 48x48 flat icon buttons.
5. **Calibrated Button Contrast**: Soften overly harsh `#8d8d8d` outlines on WPM and controls to subtle, refined Carbon v11 borders (`var(--cds-border-subtle)`).
6. **Sleek "Show on Pause" Toggle**: Replace the raw browser checkbox with an elegant Carbon v11 toggle switch matching the rest of the application.

---

## 1. Top-Bar Layout & Header Button Uniformity

### Current Issue
1. `.top-bar` has `padding: 0 var(--cds-spacing-05);`, causing a 16px indentation on the left of `.rsvp-menu-btn`.
2. `.rsvp-top-btn` (fullscreen button) has a 32px height box, border `1px solid var(--cds-border-subtle)`, and layer background, creating an asymmetric look compared to the flat 48x48 hamburger menu button.

### Solution
- Set `.top-bar { padding: 0; }`.
- Style both `.rsvp-menu-btn` and `.rsvp-top-btn`:
  - `width: var(--cds-spacing-09);` (48px)
  - `height: var(--cds-spacing-09);` (48px)
  - `border: none;`
  - `background: transparent;`
  - `color: var(--cds-icon-primary);`
  - `display: flex; align-items: center; justify-content: center;`
  - Hover: `background-color: var(--cds-background-hover);`
- Result: Hamburger button sits 100% flush on the left edge; fullscreen button sits 100% flush on the right edge. Both have identical geometry and clean flat hover feedback.

---

## 2. Chunk Size Popover Picker (1–4 Words) & Viewport Fit

### Current Issue
The previous implementation added `+` and `-` stepper buttons around the chunk size readout, creating visual clutter and inconsistent UX with the highlight mode dropdown.

### Solution
- Remove `+` and `-` buttons.
- Build `createChunkPicker(doc, options)` in `src/ui/controls.ts`:
  - Trigger button: `.rsvp-chunk-btn` displaying `${wordsPerChunk} WORDS ▼` (or `${wordsPerChunk}W ▼`).
  - Popover menu: `.rsvp-chunk-menu` showing:
    - `1 Word`
    - `2 Words`
    - `3 Words`
    - `4 Words`
  - Checkmark indicator on the active chunk size.
  - Clicking any option immediately updates chunk size, closes the popover, and rebuilds the RSVP stream without losing position.
- **Screen Fit**:
  - Max chunk size is capped at 4 words.
  - With `MAX_CHUNK_CHARS = 28`, text is bounded to 28 characters max.
  - The viewport container (`.viewport-host`) maintains `max-width: 100vw; box-sizing: border-box; overflow: hidden;`.
  - At typical reading font sizes (e.g., 36px–48px), 28 characters fit cleanly within 960px desktop and responsive mobile containers.

---

## 3. Simplified Highlight Modes (ORP & Bionic with ORP)

### Current Issue
Five highlight modes in the dropdown menu ('orp', 'phrase-center', 'bionic', 'hybrid', 'uniform') caused decision fatigue, and 'orp' anchored on the first word rather than the optical center of multi-word chunks.

### Solution
- Streamline user-facing modes to:
  1. **ORP**: Always uses phrase-center ORP geometry.
     - For 1-word chunks: anchors on the word's ORP letter.
     - For multi-word chunks: anchors on the optical center letter of the combined chunk (shifted off spaces).
  2. **Bionic with ORP**: Combines phrase-center ORP pivot letter with bold prefixes on words.
- In `src/engine/orp.ts`:
  Update `resolvePivot` so that both `'orp'` and `'phrase-center'` utilize `phraseCenterPivotIndex`. Both `'bionic'` and `'hybrid'` utilize `phraseCenterPivotIndex` plus bionic bold ranges.

---

## 4. 'H' Keyboard Shortcut for Hub

### Current Issue
Pressing `H` previously competed with highlight mode cycling or WPM speed adjustments.

### Solution
In `src/main.ts`, map key `h` and `H` directly to toggle the Reading Hub & Dashboard:
- If currently on Hub: switches to Reader.
- If on Reader: pauses player and switches to Hub.

---

## 5. Calibrated Contrast for Controls Deck

### Current Issue
The buttons and steppers used `1px solid var(--cds-border-strong, #8d8d8d)`, which was too stark and created excessive contrast against the dark background.

### Solution
- Change borders on `.wpm-control-group`, `.rsvp-pill-badge`, `.rsvp-chunk-btn`, and `.rsvp-highlight-btn` to `1px solid var(--cds-border-subtle)`.
- Use `background-color: var(--cds-layer-01)`.
- Use `color: var(--cds-text-secondary)` for inactive buttons, and `color: var(--cds-text-primary)` with bold 500 weight on active readouts.
- Keep hover state at `var(--cds-layer-hover)`.

---

## 6. Sleek "Show on Pause" Toggle Switch

### Current Issue
`src/ui/pause-view.ts` used an unstyled HTML checkbox `<input type="checkbox"> Show on Pause`, which looked out of place in a Carbon v11 interface.

### Solution
- Redesign the toggle in `src/ui/pause-view.ts` and `src/styles/app.css` into a custom Carbon v11 toggle switch `.rsvp-toggle-switch`:
  - 32px × 16px track with smooth border-radius and background transition (`var(--cds-layer-03)` when off, `var(--cds-interactive)` when on).
  - 12px circular sliding thumb (`translateX(0)` to `translateX(16px)`).
  - Clean text label next to the switch.

---

## 7. Plan Slicing

- **Plan 14-01**: Top-bar flush alignment, uniform flat fullscreen button, calibrated control contrast, and sleek Carbon "Show on Pause" toggle switch.
- **Plan 14-02**: Chunk size popover picker (1–4 words), simplified phrase-center ORP highlight modes, 'H' hub shortcut, and viewport overflow prevention.
