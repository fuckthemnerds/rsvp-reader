---
phase: 17-ui-polish-syncthing-picker-font-clarity
plan: 01
completed_at: 2026-11-05T19:28:30+01:00
duration_minutes: 12
---

# Summary: Phase 17 Plan 01 (Dashboard Polish, Vim Navigation, and Notes Persistence)

## Results
- 2 tasks completed
- All verifications passed (544 Vitest tests passing, tsc typecheck clean, Vite production build clean)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Rename Dashboard, fix empty grey screen switching, and restore vim navigation | 452ea31 | ✅ |
| 2 | Fix notes and highlights saving (SQLite foreign key & composer save flow) | 894f7e4 | ✅ |

## Deviations Applied
None — executed as planned.

## Files Changed
- `src/main.ts`: Restored vim navigation `h`/`H` mapping to `player.prev()`; eagerly called `hubView.render()`; ensured `loadDocumentBook` and startup persist book to SQLite; wrapped `onAddAnnotation` in try/catch and error logging.
- `src/ui/hub-view.ts`: Renamed title and aria-label to 'Dashboard'; added `renderSkeleton` so container is pre-populated and never displays blank grey screen.
- `src/ui/sidebar.ts`: Renamed nav item to 'Dashboard'; removed 'H' badge; updated `createNotesPanel` save button handler to async with `await options.onAddAnnotation` and error handling.
- `src/ui/pause-view.ts`: Made note input save and color swatch click handlers async and awaited `onAddAnnotationCallback`.
- `src/storage/dashboard.ts`: Optimized `fetchDashboardData` to avoid reading full book unless `totalParagraphs` is missing.
- `tests/ui/hub-view.test.ts`: Updated title assertion to 'Dashboard'.
- `tests/ui/sidebar.test.ts`: Verified 'Dashboard' item has no 'H' badge and verified composer saving with async and Ctrl+Enter.
- `tests/db.test.ts`: Added tests verifying `SAMPLE_BOOK` annotations persist and orphan book annotations reject foreign key constraints.

## Verification
- `npm test -- tests/ui/hub-view.test.ts tests/ui/sidebar.test.ts`: ✅ 24 tests passed
- `npm test -- tests/ui/sidebar.test.ts tests/db.test.ts`: ✅ 26 tests passed
- `npm run typecheck`: ✅ Clean zero errors
- `npm test`: ✅ 544 tests passed across 37 test files
- `npm run build`: ✅ Production build succeeded cleanly
