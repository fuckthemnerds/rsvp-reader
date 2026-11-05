---
phase: 11-ergonomics-sidebar-controls
plan: 01
subsystem: ui
tags: [touch, controls, keyboard, shortcuts, wpm, time-remaining]

requires:
  - phase: 05
  - phase: 10
provides:
  - Tap-to-read touch controller (`attachTouchControls` with `onTogglePlay`)
  - Cleaner viewport layout without hold button/cue clutter
  - WS/JK text scrub and AD/HL speed keyboard navigation
  - F full-page chapter context toggle
  - In-place inline WPM numeric input editor
  - Estimated reading time-remaining indicator in progress bar
affects:
  - Phase 11 Plan 02 (Sidebar & Hub Integration)

tech-stack:
  added: []
  patterns: [clean-tap-detection, inline-editor, remaining-time-pacing]

key-files:
  created: []
  modified:
    - src/ui/touch.ts
    - src/main.ts
    - src/styles/app.css
    - tests/touch.test.ts

key-decisions:
  - "Detect clean taps (< 24px displacement and < 450ms duration) in attachTouchControls to trigger onTogglePlay without triggering on swipe gestures"
  - "Eliminate holdBtn and holdCue from UI and replace Space keydown hold with instant toggle play/pause"
  - "Map WS / JK / ArrowUp / ArrowDown to vertical text navigation (prev / next chunk)"
  - "Map AD / HL / ArrowLeft / ArrowRight to horizontal speed adjustment (-10 / +10 WPM)"
  - "Map F and V keys to pauseView.toggle() for immediate chapter context display"
  - "Replace window.prompt for WPM with an inline numeric input seamlessly styled inside Carbon wpmControlGroup"
  - "Compute remaining reading time based on remaining words and current WPM, displaying '< 1 min left', 'X min left', or 'Xh Ym left'"

requirements-completed:
  - ERGO-01
  - ERGO-02
  - ERGO-03
  - ERGO-05

duration: 10min
completed: 2026-10-25
---

# Phase 11: Ergonomic Controls, Left Sidebar & Time-Remaining Display — Summary (Plan 01)

**Tap-to-read controls, vim/wasd navigation, inline WPM editor, and time-remaining indicator implemented**

## Performance

- **Duration:** 10 min
- **Started:** 2026-10-25T22:50:00Z
- **Completed:** 2026-10-25T23:00:00Z
- **Tasks:** 3
- **Files modified:** 4
- **Commits:**
  - `f468b48` feat(touch): tap-to-read touch controller and remove hold clutter
  - `463155f` feat(controls): add vim/wasd navigation, F context toggle, and inline WPM editor
  - `f2f7893` feat(progress): display estimated reading time remaining and add touch tests

## Accomplishments

- Enhanced `src/ui/touch.ts` with clean tap detection (`absX < 24 && absY < 24 && deltaTime <= 450ms`) invoking `onTogglePlay` while preserving distinct swipe actions.
- Removed redundant `.hold-cue` overlay and `.hold-trigger-btn` from `src/main.ts` and `src/styles/app.css`. Space keydown and screen taps now cleanly toggle play/pause.
- Added comprehensive keyboard navigation in `src/main.ts`:
  - W/S, K/J, and ArrowUp/ArrowDown for chunk navigation (up/prev and down/next).
  - A/D, H/L, and ArrowLeft/ArrowRight for WPM speed adjustments (left/decrease and right/increase).
  - F and V for chapter context full view toggle.
- Replaced `window.prompt` with an inline number input `.wpm-inline-input` with Enter/blur commit, Escape cancellation, and automatic value clamping (50-1500 WPM).
- Added reading time-remaining calculation to `render()` and updated `progressLabel` to show `${pct}% • ${timeLeftStr} (${state.chunkIndex + 1}/${chunks.length})`.
- Added unit tests in `tests/touch.test.ts` verifying clean tap triggers `onTogglePlay` and swipe gestures do not trigger `onTogglePlay`.
- All 433 Vitest tests pass cleanly. Strict TypeScript typechecking (`tsc --noEmit`) and Vite production build pass without errors.

## Deviations from Plan

None.

---
*Phase: 11-ergonomics-sidebar-controls*
*Completed: 2026-10-25*
