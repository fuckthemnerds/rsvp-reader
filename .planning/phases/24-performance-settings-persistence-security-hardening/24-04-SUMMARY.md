---
phase: 24-performance-settings-persistence-security-hardening
plan: 04
subsystem: ui
tags: [performance, viewport, pause-view, resizeobserver, dom-delegation]

requires:
  - phase: 24-01
    provides: worker-based ingest baseline
provides:
  - ResizeObserver-based viewport reflow thresholding
  - O(1) pause-view paragraph/chunk indexing
  - delegated pause-view click handling
  - windowed pause-view rendering
affects: [reader-ui, pause-view, viewport]

tech-stack:
  added: []
  patterns:
    - "ResizeObserver with 0.5px width threshold"
    - "Map-based paragraph/chunk indexing"
    - "Event delegation via data-token-index"

key-files:
  created: []
  modified:
    - src/ui/viewport.ts
    - src/ui/pause-view.ts

key-decisions:
  - "Cache container width and only apply reticle offset when width changes > 0.5px"
  - "Use chunksByParagraph and chunkIndexByChunk maps instead of filter/indexOf"
  - "Delegate click handling on the pause-view content root"

patterns-established:
  - "Hot-path DOM reads move to observers, not render loops"
  - "Pause-view lookups are map-based and click handling is delegated"

requirements-completed: [PERF-02]

duration: 5min
completed: 2026-11-22
---

# Phase 24 Plan 04: Viewport and Pause-View Performance Summary

**Viewport reflow reads are now observer-driven and pause-view lookups/delegation are O(1) instead of quadratic.**

## Performance

- **Duration:** ~5 min
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments
- Added a `ResizeObserver` with a 0.5px width threshold in `src/ui/viewport.ts`; per-frame `getBoundingClientRect`/`offsetWidth` reads were removed from the render path.
- Replaced `chunksForParagraph` filtering and `chunks.indexOf` scans in `src/ui/pause-view.ts` with `chunksByParagraph` and `chunkIndexByChunk` maps.
- Replaced per-span click listeners with delegated handling keyed by `data-token-index`.
- Added windowed/chapter rendering around the active chunk.

## task Commits

1. **task 1: viewport ResizeObserver threshold** — `a02cfc4` (perf)
2. **task 2: pause-view O(1) indexing + delegation + windowing** — `33b06e2` (perf)

## Files Created/Modified
- `src/ui/viewport.ts` — ResizeObserver width cache and thresholded reticle offset.
- `src/ui/pause-view.ts` — map-based indexing, delegated clicks, windowed render.

## Decisions Made
- Kept the three-column anti-jitter grid contract unchanged.
- Used chunk-index windowing rather than IntersectionObserver for deterministic tests.

## Deviations from Plan
None — plan executed as written. The executor was interrupted by a usage limit after both task commits; this summary was written by the orchestrator.

## Issues Encountered
- Subagent usage limit reached after task commits; spot-check confirmed both commits and passing `pause-view`/`viewport` tests (53 passed).

## Next Phase Readiness
- PERF-02 viewport/pause-view work is complete.
- Ready for 24-05 (Dashboard N+1, debounced writes, token cache).
