# Phase 7: Sync robustness — Research

## Summary

- flush() persisted only latest via pending timers; now uses `latestState` map updated on every save/queueSave.
- GDrive read: now uses findFileId (no create on read); empty body → not-found.
- WebDAV list(): replaced querySelectorAll with getElementsByTagNameNS('DAV:', 'displayname').
- Status/retry surfaced via SyncEngine.getStatus/retry; engine keeps lastFailedState.

## Key findings

- engine.ts: latestState tracked on queueSave + save; flush iterates latestState keys.
- gdrive.ts: read → findFileId → not-found if absent; empty content → not-found.
- webdav.ts: namespace-aware displayname query.
- tests/sync/gdrive.test.ts added (not-found, no-create).
- tests/sync.test.ts: flush persists without pending timer.

## Risks

- none
EOF