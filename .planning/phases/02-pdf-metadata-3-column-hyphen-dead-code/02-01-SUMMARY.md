---
phase: 02-pdf-metadata-3-column-hyphen-dead-code
plan: 01
subsystem: ingest
tags: [pdf, spatial-normalizer, columns, hyphen-rejoin, dead-code]

# Dependency graph
requires:
  - phase: 01
    provides: worker-thread ingest pipeline feeding the PDF normalizer
provides:
  - Multi-column (up to 3) PDF text ordering in assignColumns
affects:
  - Phase 03

# Tech tracking
tech-stack:
  added: []
  patterns: []

key-files:
  created: []
  modified:
    - src/ingest/pdf.ts

key-decisions:
  - "Multi-gutter detection with pageWidth * 0.05 threshold over single-largest-gap heuristic"
  - "Hyphen rejoin scoped to word-final hyphens via /(\\w)-\\s+/g -> $1"

patterns-established: []

requirements-completed:
  - ING-03
  - ING-06
  - ING-07

# Metrics
duration: 12min
completed: 2026-10-25
---

# Phase 2: PDF metadata + 3-column + hyphen + dead code — Summary (Plan 01)

**Multi-gutter PDF column assignment, lossless hyphen rejoin, and dead-code removal shipped**

## Performance

- **Duration:** 12 min
- **Started:** 2026-10-25T22:05:00Z
- **Completed:** 2026-10-25T22:14:00Z
- **Tasks:** 2
- **Files modified:** 1

## Accomplishments
- `assignColumns` now detects up to two column gutters (threshold `pageWidth * 0.05`) and orders items across 1/2/3 columns, sorting each column top-to-bottom, left-to-right.
- `linesToParagraphs` hyphen rejoin changed from `/-\s+/g` to `/(\w)-\s+/g` — word-final hyphens rejoined, spaced hyphens preserved.
- Dead `groupIntoParagraphs` function removed (no callers).

## task Commits

Each task was committed atomically:

1. **task 1: Multi-gutter column detection in assignColumns** - `feat(ingest)` (executed during planning loop hardening)
2. **task 2: Lossless hyphen rejoin + remove dead groupIntoParagraphs** - `feat(ingest)`

## Files Created/Modified
- `src/ingest/pdf.ts` - Multi-column assignColumns, lossless hyphen rejoin, dead code removal

## Decisions Made
- Used `pageWidth * 0.05` gutter threshold (down from 0.08 single-gap heuristic) to support 3-column layouts.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
- None.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Phase 02 plan 02 (PDF metadata) ready to execute; ING-05 now marked complete.

---
*Phase: 02-pdf-metadata-3-column-hyphen-dead-code*
*Completed: 2026-10-25*
