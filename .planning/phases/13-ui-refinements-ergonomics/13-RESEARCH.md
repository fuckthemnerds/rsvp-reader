# Phase 13 Research: UI Refinements, High-Contrast Ergonomics & Viewport Fixes

## Executive Summary

Phase 13 targets specific usability, contrast, and layout issues identified in user testing:
1. **Hub Button Placement**: Remove the awkward top-bar Hub button adjacent to the hamburger menu; incorporate Hub & Dashboard navigation seamlessly into the top of the sidebar.
2. **Full Chapter Context Button**: Fix the sidebar context action so it switches to the reader view, pauses the player, and smoothly reveals the inline chapter context.
3. **Bionic Mode Bold Rendering**: Fix the CSS font-variation-settings inheritance that previously overrode and suppressed the `font-weight` emphasis on bionic letters.
4. **Chunk Size Repetition Elimination**: Replace the duplicate side-by-side `[ 3 ^v ] [ 3W ]` boxes with a single unified stepper `[-] [ 3w ] [+]` with direct numeric typing, matching the WPM control pattern.
5. **High-Contrast Styling**: Elevate contrast for badges, steppers, borders, and progress/time-remaining text from dim helper gray to crisp readable tokens.
6. **Centered Controls HUD**: Re-center the controls toolbar (`max-width: 960px; margin: 0 auto; justify-content: center;`) so buttons and progress indicators sit comfortably in the center near the reading reticle instead of being pushed to the outer edges.

---

## 1. Top-Bar & Sidebar Hub Integration

### Problem
In `src/main.ts`, `hubBtn` was appended directly after `menuBtn` in `topBarLeft`:
`topBarLeft.append(menuBtn, hubBtn, brand, divider, headerBookTitle);`
This created visual clutter with two adjacent navigation buttons ("Hamburger" + "Hub") before the brand title.

### Solution
- Remove `hubBtn` from the top bar.
- Make "Reading Hub & Dashboard" the primary top navigation action in `src/ui/sidebar.ts`, accented with the dashboard icon and shortcut badge (`H` or `D`).
- Preserve keyboard shortcut `H` (when paused) and `Escape` for instant view switching.

---

## 2. Chapter Context Sidebar Activation

### Problem
Clicking "Full Chapter Context" in the sidebar did not work reliably because:
1. It did not ensure the active view was `'reader'`.
2. It did not pause the player before opening, causing running players to immediately dismiss the context on the next animation frame.
3. `openView()` in `src/ui/pause-view.ts` did not explicitly pause an active player.

### Solution
- In `src/main.ts` `onOpenContext`:
  ```typescript
  onOpenContext: () => {
    setView('reader');
    if (player?.getState().playing) {
      player.pause();
    }
    pauseView?.open();
  }
  ```
- In `src/ui/pause-view.ts` `openView`:
  ```typescript
  function openView(): void {
    if (currentPlayer.getState().playing) {
      currentPlayer.pause();
    }
    open = true;
    element.classList.add('is-open');
    viewport.element.classList.add('rsvp-context-hidden');
    render(currentPlayer.getState());
  }
  ```

---

## 3. Bionic Mode Bold Rendering Bug

### Problem
In `src/ui/viewport.ts`:
```css
.${BIONIC_CLASS} {
  font-weight: calc(var(--rsvp-weight, 400) + 200);
}
```
In `src/ui/typography.ts`:
```typescript
root.style.fontVariationSettings = `'wght' ${weight}`;
```
Per CSS Fonts Module Level 4:
`font-variation-settings` on a parent element has higher priority than `font-weight` on child elements!
Because `fontVariationSettings: 'wght' 400` was set on `viewport.element`, all child spans had their variable font weight locked to 400 regardless of their `font-weight` style. Furthermore, standard non-variable fonts lacked a forced bold fallback.

### Solution
In `src/ui/viewport.ts`, update `.${BIONIC_CLASS}` styling:
```css
.${BIONIC_CLASS} {
  font-weight: 700 !important;
  font-variation-settings: 'wght' calc(var(--rsvp-weight, 400) + 200) !important;
}
```
And in `src/styles/app.css`:
```css
.rsvp-viewport__char--bionic {
  font-weight: 700 !important;
  font-variation-settings: 'wght' calc(var(--rsvp-weight, 400) + 200) !important;
}
```
This guarantees +200 weight on variable fonts and bold weight on standard fonts.

---

## 4. Chunk Control Repetition & High-Contrast Design

### Problem
`createChunkControl` generated both an `<input class="chunk-input">` and a `<button class="chunk-pill">`, resulting in redundant side-by-side boxes:
`[ 3 ^v ] [ 3W ] [ BIONIC ]`
Both boxes had low border contrast, dark gray text, and the reading time display used `--cds-text-helper` (low-contrast dark gray).

### Solution
- **Unified Stepper Control**:
  Replace dual boxes with a single unified stepper group `[-] [ 3w ] [+]`, matching the WPM stepper:
  - Left button: `[-]` steps chunk down by 1.
  - Center button/readout: `[ 3w ]` displays current words per chunk; clicking it turns it into an inline numeric editor (1–7) or directly edits the value.
  - Right button: `[+]` steps chunk up by 1.
- **High-Contrast Borders & Colors**:
  - Update stepper groups and buttons with crisp borders (`var(--cds-border-strong, #8d8d8d)`), clear background hover states, and bright text (`var(--cds-text-primary)`).
  - Update `.progress` text color to `var(--cds-text-secondary, #c6c6c6)` and `var(--cds-text-primary)` for high visibility.
- **Centered HUD Layout**:
  - Wrap `.controls` in a centered container:
    ```css
    .controls {
      max-width: 960px;
      margin: 0 auto;
      justify-content: center;
      gap: var(--cds-spacing-06);
    }
    ```
  - Controls sit centered directly under the reading viewport.

---

## 5. Plan Structure

- **Plan 13-01: Controls HUD Overhaul (Chunk Stepper, High Contrast & Centered Layout)**
  - Tasks: Unified chunk stepper, high-contrast borders and reading time text, centered layout.
- **Plan 13-02: Bionic Mode Bold Fix, Sidebar Hub Navigation & Chapter Context Wiring**
  - Tasks: Bionic CSS fix with font-variation-settings override, remove top-bar Hub button, fix sidebar chapter context activation.
