---
phase: 23-critical-runtime-bug-fixes
plan: 08
completed_at: "2026-11-22T01:09:00+01:00"
---

# Summary: Tombstone Notes Sync, Local Conflict Baseline & Active-Book Deletion

## Results
- 3 tasks completed
- All verifications passed (`typecheck`, `npm test` 44/44 files & 669/669 tests, `cargo test` 12/12, `test:jitter`, `test:mobile`)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Include soft-deleted tombstones in notes sync and pass local SQLite state as conflict baseline | `c7bebfb` | ✅ |
| 2 & 3 | Wire `onDeleteBook` cleanup for active book, add integration test, and clean up test typing/unused import | `7ce5eca`, `a56347d` | ✅ |

## Deviations Applied
- [Rule 1 - Bug] Fixed `createBookLoader` test typing (`PendingConflict`) and removed unused `getAnnotationsForBook` import in `src/app/book-loader.ts` (`a56347d`).
