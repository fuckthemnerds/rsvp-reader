# Plan 15.2 Summary: Annotation Data Model, IndexedDB Store & Sync Engine

## Accomplishments
- Defined `Annotation` model and `HighlightColor` (`yellow`, `green`, `blue`, `pink`, `purple`) in `src/storage/db.ts`.
- Upgraded IndexedDB to version 2 with `annotations` object store and `bookId` index.
- Added `saveAnnotation`, `getAnnotationsForBook`, `getAllAnnotationsForBookIncludingDeleted`, and `deleteAnnotation` (with soft-delete support for sync tombstones).
- Updated library backup export/import to validate and include annotations.
- Implemented `src/sync/notes.ts` for `<md5>.notes.json` sync transport and Last-Write-Wins (LWW) conflict merge with deletion tombstones.
- Extended `SyncTransportImpl` and `LocalSyncTransport` with `readRaw` and `writeRaw`.
- Added unit tests in `tests/db.test.ts` and `tests/sync/notes.test.ts`.

## Verification
- `npm test tests/db.test.ts`: all 7 tests pass.
- `npm test tests/sync/notes.test.ts`: all 6 tests pass.
- `npm test && npm run typecheck`: clean, all 497 tests pass.
