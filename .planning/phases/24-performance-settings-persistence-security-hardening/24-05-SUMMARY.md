---
phase: 24-performance-settings-persistence-security-hardening
plan: 05
subsystem: performance
tags: [sqlite, wal, dashboard, cache, debounce]
requires:
  - phase: 24-01
    provides: worker-based ingest baseline
provides:
  - migration v3 paragraph_count and token_count columns with backfill
  - WAL pragma in runMigrations
  - single-query listProgress and count-based Dashboard aggregation
  - per-book tokenCache and debounced paused progress writes in main.ts
affects: [storage, dashboard, main, book-loader]
tech-stack:
  added: []
  patterns: [single-query progress map, token caching, debounced persistence]
key-files:
  created: []
  modified:
    - src/storage/migrations.ts
    - src/storage/db.ts
    - src/storage/dashboard.ts
    - src/app/book-loader.ts
    - src/main.ts
    - tests/db.test.ts
    - tests/storage/sqlite.test.ts
    - tests/dashboard.test.ts
key-decisions:
  - "Backfill paragraph_count and token_count during migration v3 for legacy rows"
  - "Only sync notes on transition to paused (or explicit annotation edits), not on every paused keypress"
requirements-completed: [PERF-02]
duration: 12min
completed: 2026-11-26
---

# Phase 24 Plan 05: Dashboard N+1, Count Columns & Write Debouncing Summary

**Eliminated Dashboard N+1 book reads, added SQLite v3 count columns + WAL mode, cached book tokens, and debounced paused progress writes.**

## Accomplishments

- Added migration v3 (`paragraph_count`, `token_count`), `PRAGMA journal_mode = WAL;`, `backfillBookCounts`, `listProgress()`, and `getAppSettingNumber()` in `src/storage/migrations.ts` and `src/storage/db.ts`.
- Replaced Dashboard N+1 `getBook` / `getProgress` fetches in `src/storage/dashboard.ts` with `listBooks()` + `listProgress()` and token-based `percentComplete` calculation.
- Added `tokenCache`, `scheduleProgressWrite` (250 ms debounce), `flushPendingProgress`, and transition-only `syncBookNotes` in `src/main.ts` and `src/app/book-loader.ts`.

## Task Commits

1. **Task 1: Migration v3 + WAL pragma + count columns in db** — `0512d26` (`feat`)
2. **Task 2: Dashboard count-based + token progress** — `5e9bdbf` (`perf`)
3. **Task 3: Token cache + debounced progress writes in main.ts** — committed on `main` (`perf(24-05)`)

## Self-Check: PASSED

- `npm run typecheck` passed
- `npm test` passed (45 files, 681 tests)
