# Testing Patterns

**Analysis Date:** 2026-10-25

## Test Framework

**Runner:**
- Vitest 5.0.5
- Config: `vitest.config.ts` (two projects)

**Assertion Library:**
- Vitest built-in `expect` (Jest-compatible API)

**Run Commands:**
```bash
npm test                 # single run, all 20 files (403 tests)
npm run test:watch       # watch mode
npm run typecheck        # tsc --noEmit (gates build)
```

## Test File Organization

**Location:**
- `tests/*.test.ts` - engine, storage, sync, scraper, viewport, touch, analytics, md5, integration (16 files)
- `tests/ingest/*.test.ts` - PDF normalizer, OCR, dispatcher, ingest types, benchmark (4 files, jsdom env)

**Naming:**
- `<subject>.test.ts` mirroring the module under test (e.g. `chunk.test.ts` ↔ `src/engine/chunk.ts`)

**Structure:**
```
tests/
├── <module>.test.ts
└── ingest/
    ├── <module>.test.ts
    └── benchmark.test.ts
```

## Test Structure

**Suite Organization:**
```typescript
import { describe, it, expect } from 'vitest';
import { buildChunks } from '../src/engine/chunk';

describe('buildChunks', () => {
  it('splits at punctuation', () => {
    // ...
  });
});
```

**Patterns:**
- `describe` per module/function, `it` per case
- Pure-function tests with literal inputs (no fixtures files)
- Injected `PlayerClock` for deterministic playback tests (manual virtual clock)
- jsdom environment for ingest/scraper (DOMPurify, PDF.js, DOMParser)

## Mocking

**Framework:** Vitest `vi` (mocks, spies, fake timers) where used; many suites avoid mocking by using pure functions.

**Patterns:**
- Fake timers for debounce/sync tests
- Stubs for PDF.js page objects in `tests/ingest/pdf.normalizer.test.ts`
- jsdom provides `indexedDB`/`DOMParser`/`localStorage` for storage/scraper tests
- No mocking framework for Rust; Tauri commands are not exercised in Vitest

**What to Mock:**
- Time (PlayerClock manual implementation)
- Browser globals when running in node env (none currently — engine tests stay pure)

**What NOT to Mock:**
- Engine math (tested as pure functions)
- IndexedDB (real jsdom implementation)

## Fixtures and Factories

**Test Data:**
- Inline literals in test files; no shared fixture directory
- Sample paragraphs in `src/main.ts` (`SAMPLE_PARAGRAPHS`) reused conceptually

**Location:**
- No `tests/fixtures/` or `tests/helpers/` directory

## Coverage

**Requirements:** None enforced (no coverage threshold in `vitest.config.ts`, no coverage provider configured).

**View Coverage:**
```bash
# Not configured; would require adding @vitest/coverage-* and `coverage` config
```

## Test Types

**Unit Tests:**
- Engine: tokenize, chunk, orp, cadence, wpm, player (pure, node env)
- Ingest: PDF normalizer, OCR cache, dispatcher, ingest types (jsdom env)
- Storage: db (IndexedDB), analytics (localStorage)
- Sync: transport + engine
- Scraper: readability, corpus (20 pages)
- UI: viewport (jitter CSS), touch gestures

**Integration Tests:**
- `tests/integration.test.ts` - cross-module flows
- `tests/scraper.corpus.test.ts` - 20-page scraping corpus

**E2E Tests:**
- `verify-rsvp.cjs` - Playwright script launching Chromium against `npm run dev`, checks initial Play button and Space-to-play; jitter gate (ORP reticle x-position stability). No Playwright config committed; run manually.

## Common Patterns

**Async Testing:**
```typescript
it('imports a book', async () => {
  const res = await ingest({ ... });
  expect(res.ok).toBe(true);
});
```

**Error Testing:**
```typescript
expect(() => buildChunks(tokens, 0)).toThrow(RangeError);
```

**Coverage Gaps (high priority):**
- No tests for `src/ui/typography.ts`, `src/ui/pause-view.ts`, `src/ui/library-drawer.ts` (DOM-heavy, untested)
- No tests for `src/sync/webdav.ts` / `src/sync/gdrive.ts` (network, only local transport tested)
- No tests for Rust shell (`src-tauri/`) — no Rust test harness; `cargo` not installed here
- No tests for `src/scraper/browser-extension.ts` (string templates, not executed)
- No Playwright jitter gate in CI (manual `verify-rsvp.cjs` only)
- `renderPageToCanvas` is a stub (returns 1×1 canvas) — OCR path not exercised end-to-end
- `groupIntoParagraphs` in `src/ingest/pdf.ts` has a known incomplete paragraph-grouping implementation (see CONCERNS.md)

---
*Testing analysis: 2026-10-25*
