# Phase 11: Ergonomic Controls, Left Sidebar & Time-Remaining Display — Research

## Summary

User feedback identified several UX friction points in the reading interface:
1. **Hold-to-Read Friction**: The requirement to hold mouse/space or screen to keep reading is tiring and redundant. On phones and desktop, touching/clicking the viewport or pressing Space should simply toggle reading (play/pause). The dedicated "Hold to Read" button and `.hold-cue` overlay are redundant clutter.
2. **Keybindings**: Fast reading adjustments need quick keyboard access. Support `W` and `K` for speed up (+10 WPM), `S` and `J` for speed down (-10 WPM) alongside arrow keys. `F` should directly toggle full-page chapter context view (`pauseView.toggle()`).
3. **Inline WPM Changer**: Clicking the WPM badge currently triggers `window.prompt(...)`. It should switch seamlessly to an inline numeric input right in place, allowing direct editing and committing via Enter or blur.
4. **Scattered Top-Bar Controls vs Left Sidebar**: Top-bar right currently scatters Context, Library, Display, and Dashboard buttons across the header. Instead, a clean hamburger menu on the left should open a unified sliding navigation sidebar with all major destinations (Library, Chapter Context, Display Studio, Reading Hub & Dashboard).
5. **Time-Remaining Estimate**: The progress bar shows `X / Y (Z%)` but lacks an estimated reading time. Adding dynamic time remaining (`X min left`) based on remaining words and current WPM gives immediate value and reading pacing.

## Architectural Changes

### 1. Touch & Screen Controls (`src/ui/touch.ts` & `src/main.ts`)
- In `src/ui/touch.ts`:
  - Detect clean taps (`deltaTime < 450ms` and `dist < 24px`) vs swipes.
  - Trigger `options.onTogglePlay()` on clean tap.
  - Swipes (up/down for speed, left/right for chunk scrub) continue to work cleanly.
- In `src/main.ts`:
  - Remove `.hold-trigger-btn` from controls layout.
  - Remove `.hold-cue` from the stage.
  - Tapping viewport or pressing Space toggles `player.play()` / `player.pause()`.

### 2. Keyboard Navigation (`src/main.ts`)
- Text Navigation (vertical axis):
  - `w`, `W`, `k`, `K`, `ArrowUp`: Previous chunk (`player?.prev()`).
  - `s`, `S`, `j`, `J`, `ArrowDown`: Next chunk (`player?.next()`).
- Speed Controls (horizontal axis):
  - `a`, `A`, `h`, `H`, `ArrowLeft`: Decrease speed (-10 WPM).
  - `d`, `D`, `l`, `L`, `ArrowRight`: Increase speed (+10 WPM).
- Full View Toggle:
  - `f`, `F`: `pauseView?.toggle()` (open full chapter context view).
- All keybindings ignored when focus is inside an input/textarea.

### 3. Inline WPM Editing (`src/main.ts` & `src/styles/app.css`)
- Replace `window.prompt` on `wpmLabel`.
- Clicking `wpmLabel` hides the text and injects an `<input type="number" min="50" max="1500" class="wpm-inline-input">` inside `wpmControlGroup`.
- Automatically selects the input value.
- On Enter or blur:
  - Validates and clamps input between 50 and 1500.
  - Updates `player.setWpm(value)` and `currentWpm`.
  - Removes the input and restores `wpmLabel`.
- On Escape: cancel without saving.

### 4. Progress Display with Estimated Time Left (`src/main.ts`)
- In `render(state)`:
  - Compute `remainingChunks = Math.max(0, chunks.length - (state.chunkIndex + 1))`.
  - Compute `remainingWords = remainingChunks * wordsPerChunk`.
  - Compute `remainingMinutes = state.wpm > 0 ? remainingWords / state.wpm : 0`.
  - Format time remaining:
    - `< 1 min`: `< 1 min left` (or exact seconds if < 30s).
    - `< 60 min`: `Math.ceil(remainingMinutes) min left`.
    - `>= 60 min`: `${Math.floor(remainingMinutes / 60)}h ${Math.round(remainingMinutes % 60)}m left`.
  - Render in `progressLabel`: `${pct}% • ${timeLeftStr} (${state.chunkIndex + 1}/${chunks.length})`.

### 5. Left Sliding Navigation Sidebar (`src/ui/sidebar.ts`, `src/ui/icons.ts`, `src/styles/app.css`)
- Export `iconMenu()` from `src/ui/icons.ts` (Carbon 20px Menu hamburger icon).
- Create `src/ui/sidebar.ts` with `createSidebar(doc, options)`.
  - Options:
    - `onOpenLibrary: () => void`
    - `onOpenContext: () => void`
    - `onOpenDisplay: () => void`
    - `onOpenDashboard: () => void`
  - Elements:
    - Sidebar backdrop overlay (clicking closes sidebar).
    - Left-sliding container with Carbon v11 styling.
    - Header with app brand logo and close button.
    - Menu item list with icons and keyboard shortcut badges:
      - 📚 Library & Web Clip
      - 📖 Chapter Context (`F`)
      - 📊 Reading Hub & Dashboard (`D`)
      - 🎨 Typography & Themes
    - Footer with current book title and reading progress.
- In `src/main.ts`:
  - Add hamburger menu button to `topBarLeft`.
  - Clean up `topBarRight` (only minimal fullscreen and sync status).
  - Pressing `Escape` closes the sidebar if open.

## Risks & Mitigations
- **Touch Event Collisions**: Swipes must not trigger play/pause toggle. Mitigated by checking movement distance (`absX < 24 && absY < 24`) before firing `onTogglePlay`.
- **Keyboard Shortcuts during Typing**: All keys (`w`, `s`, `j`, `k`, `f`, `Space`) must ignore events when focus is inside an `HTMLInputElement` or `HTMLTextAreaElement`.
- **Z-Index and Overlay Stacking**: The sidebar, dashboard, pause view, and library drawer all use overlays. Ensure consistent z-index hierarchy and that opening one drawer cleanly manages other views.
