# Phase 20 Plan 02 Summary: Granular Foliate CFI Locators & CI Coverage Enforcement (ING-08 & QA-04)

## Overview
Implemented `ING-08` and `QA-04` by introducing precise sub-paragraph and token-level Foliate CFI locator generation, bidirectional CFI parsing, and DOM range round-trip capabilities in `src/ingest/epub.ts`, and configuring Vitest v8 coverage enforcement (`QA-04`) with strict thresholds (90%+ statements, 85%+ branches, 90%+ functions/lines on critical engine modules) across the project.

## Tasks Completed

| Task | Description | Status | Commit |
|------|-------------|--------|--------|
| Task 1 | Implement granular Foliate CFI sub-offset generation (ING-08) | Completed | `fb80134` |
| Task 2 | Configure Vitest test coverage enforcement (QA-04) | Completed | `c5e4828` |

## Key Changes

### 1. Granular Foliate CFI Sub-Offset Generation (`src/ingest/epub.ts`, `src/types/foliate-js.d.ts`)
- Imported `foliate-js/epubcfi.js` and added TypeScript module declarations in `src/types/foliate-js.d.ts`.
- Enhanced `extractParagraphs`:
  - Directly queries block elements and traverses deep text nodes to generate standards-compliant Foliate CFIs referencing child elements, IDs, and initial text node offsets (e.g. `epubcfi(/6/2!/4/2/1:0)` and `epubcfi(/6/2!/4/4[intro]/1:0)`).
  - Handles non-block element fallbacks by computing running character offsets against body text.
- Added `parseCfi`: Deconstructs single and range CFIs (`epubcfi(/6/4!/4/2/10:5)` format) into structured metadata (`spineStep`, `innerPath`, `charOffset`, `isRange`, `startOffset`, `endOffset`).
- Added `generateTokenCfi`: Derives sub-paragraph CFIs pointing directly to character offsets (`/1:${offset}`) from any base or paragraph CFI.
- Added `resolveCfiToRange` & `rangeToCfi`: Round-trip DOM Range resolution and reconstruction against document trees for both point and range CFIs.
- Added `findTokenIndexForCfi`: Maps any incoming CFI or range to the exact token index in reading order, supporting exact matches, `CFI.compare` ordering, and sub-offset interpolation within paragraphs.

### 2. Vitest Test Coverage Enforcement (`vitest.config.ts`, `package.json`)
- Installed `@vitest/coverage-v8` matching pinned Vitest 5.0.5.
- Configured coverage in `vitest.config.ts`:
  - Provider: `v8`.
  - Include: `['src/engine/**/*.ts', 'src/storage/**/*.ts', 'src/sync/**/*.ts']`.
  - Enforced thresholds: `src/engine/**/*.ts` at minimum 90% statements, 85% branches, 90% functions, 90% lines.
  - Enforced thresholds on storage and sync modules.
- Added `"test:coverage": "vitest run --coverage"` npm script.

## Verification Results
- **Unit Tests**:
  - `tests/ingest/epub.cfi.test.ts`: 8/8 tests passing (granular CFI generation, character offset derivations, single/range CFI parsing, DOM Range round-trip, token locator resolution).
  - Total Vitest Suite: 41 test files passed, 611 tests passed.
- **Coverage**:
  - `npm run test:coverage`: Exits 0, all coverage thresholds met.
  - Engine coverage: 93.27% statements (threshold 90%), 92.21% branches (threshold 85%), 95.65% functions (threshold 90%), 95.65% lines (threshold 90%).
- **TypeScript & Build**:
  - `npm run typecheck`: Clean (0 errors).
  - `npm run build`: Clean (0 errors).

## Deviations
- Preserved `tokenizeParagraphs` locator reference identity (`token.locator === paragraph.locator`) to satisfy existing engine contracts (`tests/tokenize.test.ts`), while providing `generateTokenCfi` and `findTokenIndexForCfi` in `src/ingest/epub.ts` to achieve token-level CFI precision and round-trip seeking.

## Commits
1. `fb80134`: `feat(phase-20): implement granular Foliate CFI sub-offset generation (ING-08)`
2. `c5e4828`: `feat(phase-20): configure Vitest test coverage enforcement (QA-04)`
