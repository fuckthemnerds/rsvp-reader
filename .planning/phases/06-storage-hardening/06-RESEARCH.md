# Phase 6: Storage hardening — Research

## Summary

Analytics unbounded growth in localStorage; backup import trusts shape. Fix in src/storage/analytics.ts (cap) and src/storage/db.ts (validation).

## Key findings

- recordReadingSession appends to localStorage array; cap to MAX_SESSIONS (200), drop oldest.
- importBackup JSON.parse + put without validation. Add isValidBook/isValidProgress guards; throw on malformed.
- Tests: analytics cap + backup rejection.

## Risks

- Cap must not break existing analytics tests (session count still correct under cap).
- Validation must accept valid StoredBookRecord (id, title, paragraphs array, format) and ReadingProgressRecord (bookId, chunkIndex number, wpm number).EOF
echo done
