---
phase: 24-performance-settings-persistence-security-hardening
plan: 08
subsystem: lifecycle-and-tests
tags: [tauri, window, onCloseRequested, sync-flush, vitest]
requires:
  - phase: 24-07
    provides: saveTextFile native export helper
provides:
  - Tauri onCloseRequested close-flush registration helper
  - close-time progress, syncEngine, and notes flush in src/main.ts
  - native export and close-flush tests in tests/export-native.test.ts
affects: [close-flush, main, export-native]
tech-stack:
  added: []
  patterns: [close-requested-prevent-default-destroy, dependency-injected-window-hook]
key-files:
  created:
    - src/app/close-flush.ts
    - tests/export-native.test.ts
  modified:
    - src/main.ts
key-decisions:
  - "Guard onCloseRequested with an isClosing flag and finally destroy() so exit never traps the window open if flush rejects"
requirements-completed: [PERF-04]
duration: 6min
completed: 2026-11-26
---

# Phase 24 Plan 08: Close-Time Sync Flush & Native Export Tests Summary

**Wired Tauri `onCloseRequested` sync flush on exit and added unit coverage for native save dialogs, fallbacks, and exit flushing.**

## Accomplishments

- Added `registerCloseFlushHandler` in `src/app/close-flush.ts` using `@tauri-apps/api/window` `getCurrentWindow().onCloseRequested(...)` with `preventDefault()`, re-entrancy guard, and `finally { await appWindow.destroy(); }`.
- Wired `registerCloseFlushHandler` in `src/main.ts` to flush pending progress, `syncEngine.flush()`, and `syncBookNotes(...)` on native window close while keeping `beforeunload` as a fallback.
- Created `tests/export-native.test.ts` covering Tauri save dialog flow, dialog cancel, browser blob fallback, close-flush ordering, error resilience, and re-entrant close calls.

## Self-Check: PASSED

- `npm run typecheck` passed
- `npm run lint` passed (0 errors)
- `npm test -- tests/export-native.test.ts` passed (5 tests)
