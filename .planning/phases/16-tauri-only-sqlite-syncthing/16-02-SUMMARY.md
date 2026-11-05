# Plan 16.2 Summary: SQLite Storage & Legacy IDB Migration

## Accomplishments
- Implemented `SqlDriver` interface in `src/storage/driver.ts` supporting `NodeSqliteDriver` (Node 24 native `node:sqlite.DatabaseSync`) for tests and `TauriSqlDriver` (`@tauri-apps/plugin-sql`) for Tauri runtime.
- Implemented schema migrations in `src/storage/migrations.ts` defining versioned tables and indexes for `books`, `progress`, `annotations`, `analytics_sessions`, and `app_settings` with foreign key cascade delete.
- Refactored `src/storage/db.ts` to execute all library, progress, and annotation operations through SQLite with zero IndexedDB dependencies, while preserving existing TypeScript interfaces.
- Refactored `src/storage/analytics.ts` to store reading sessions directly in the SQLite `analytics_sessions` table, strictly enforcing the 200 row cap on insert.
- Implemented one-time legacy migration in `src/storage/migrate-idb.ts` that safely imports books, progress, and annotations from `rsvp-reader-db` and reading analytics from `localStorage`, recording migration completion in `app_settings` (`idb_migrated = '1'`).
- Wired startup migration in `src/main.ts` prior to loading library books.
- Created `tests/storage/sqlite.test.ts` (5 tests) and `tests/storage/migrate-idb.test.ts` (2 tests) running against real SQLite instances.
- Updated `tests/db.test.ts` and `tests/analytics.test.ts` to run directly on SQLite using `resetDbForTesting()`.

## Verification
- `npx vitest run tests/storage/sqlite.test.ts`: 5 passed.
- `npx vitest run tests/db.test.ts tests/analytics.test.ts`: 11 passed.
- `npx vitest run tests/storage/migrate-idb.test.ts`: 2 passed.
- `npm test`: all 35 test files and 517 tests passed.
- `npm run typecheck`: clean with 0 errors.
- `npm run build`: successful production build.

## Commits
- `03c6184 feat(phase-16): implement SqlDriver abstraction and migrations`
- `55a88d1 feat(phase-16): refactor db.ts and analytics.ts to use SQLite repository`
- `c2a0b06 feat(phase-16): implement one-time IndexedDB to SQLite migration`
