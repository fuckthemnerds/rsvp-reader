# Phase 2: PDF metadata + 3-column + hyphen + dead code — Research

## Summary

Brownfield. All changes confined to `src/ingest/pdf.ts` (plus tests in `tests/ingest/`). No new deps. Worker path already routes through `ingestPdfSelectable`, so metadata flows through postMessage automatically.

## Key findings

- `assignColumns` (pdf.ts:54) detects only the single largest horizontal gap → 1 or 2 columns. Need multi-gutter detection (up to 2 gutters → 3 columns), then sort each column's items top-to-bottom and concatenate columns left-to-right.
- `linesToParagraphs` (pdf.ts:290) uses `.replace(/-\s+/g, '')` which also eats the space after any spaced hyphen (e.g. "foo - bar"). Restrict to word-boundary hyphens: `/(\w)-\s+/g → $1`.
- `groupIntoParagraphs` (pdf.ts:105) is dead code (only definition, no callers). Decision: **delete** it (cleaner than implementing a duplicate of groupLines+linesToParagraphs). Remove from any imports (none exist).
- `ingestPdfSelectable` hardcodes `title: 'PDF Document'`, `author: 'Unknown'`. PDF.js provides `doc.getMetadata()` → `{ info, metadata }`. Use `info.Title` / `info.Author`, falling back to the current defaults when absent/empty. Note: `getMetadata()` may throw on some docs; guard with try/catch.
- `isScannedPage`, `dropHeadersFooters`, `groupLines` already correct; leave untouched.
- Tests: `tests/ingest/pdf.normalizer.test.ts` exists; add metadata/3-col/hyphen cases. Add a new test file `tests/ingest/pdf.metadata.test.ts`? Keep in existing normalizer file for locality. Actually metadata needs a PDF fixture; tests may mock `pdfjsLib.getDocument`. Check how benchmark test mocks.

## Test strategy

- Pure functions tested directly (assignColumns, linesToParagraphs).
- Metadata tested by mocking `pdfjsLib.getDocument` to return a doc with `getMetadata`. Existing dispatcher/benchmark tests show the mocking pattern. Let me check `tests/ingest/benchmark.test.ts`.

## Risks

- `getMetadata` is async and may be unavailable in test stubs; handle gracefully.
- Multi-gutter threshold: use pageWidth * 0.05 to detect gutters on dense 3-col layouts; keep 2-col behavior (existing test gap >8% → still >5%).
- Deleting `groupIntoParagraphs` is a breaking export change but no callers; safe.