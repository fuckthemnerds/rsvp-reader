---
phase: 01-worker-thread-ingest-performance-gate
plan: 01
subsystem: ingest
tags: [worker, epub, pdf, offscreen-canvas, domparser, sanitizer]

requires: []
provides:
  - Dedicated ingest Web Worker module and main-thread client
  - Worker-native DOMParser-based EPUB sanitization (no window/DOMPurify dependency)
affects:
  - Phase 02
  - Phase 04

tech-stack:
  added: []
  patterns: [web-worker-rpc, domparser-sanitization]

key-files:
  created:
    - src/ingest/worker.ts
    - src/ingest/worker-client.ts
  modified:
    - src/ingest/epub.ts
    - src/ingest/index.ts

key-decisions:
  - "Use DOMParser-based element stripping in Web Worker instead of DOMPurify, as DOMParser does not execute scripts"
  - "Auto-create fflate EPUB loader directly from Uint8Array inside ingest() so worker invocation is self-contained"

requirements-completed:
  - ING-01

duration: 15min
completed: 2026-10-25
---

# Phase 1: Worker-thread ingest + performance gate — Summary (Plan 01)

**Web Worker ingest entry point, main-thread client, and worker-native EPUB sanitizer shipped**

## Performance

- **Duration:** 15 min
- **Started:** 2026-10-25T21:40:00Z
- **Completed:** 2026-10-25T21:55:00Z
- **Tasks:** 2
- **Files modified:** 4

## Accomplishments
- Created `src/ingest/worker.ts` as the dedicated module Web Worker entry point, receiving `IngestMessage` and responding with `IngestResponseMessage`.
- Created `src/ingest/worker-client.ts` providing `ingestInWorker`, spawning the worker on demand, managing request IDs, and returning a Promise resolving to `DocumentBook`.
- Replaced DOMPurify with DOMParser element filtering in `src/ingest/epub.ts` so EPUB chapters sanitize cleanly in worker context without window/DOM dependencies.
- Re-exported `ingestInWorker` from `src/ingest/index.ts`.

## Decisions Made
- Used DOMParser in Worker environment for script/style stripping instead of bundling a jsdom/DOMPurify polyfill.
- Supported direct byte array ingestion in `ingest()` to simplify worker messaging.

## Deviations from Plan
None.

## Issues Encountered
None.

---
*Phase: 01-worker-thread-ingest-performance-gate*
*Completed: 2026-10-25*
