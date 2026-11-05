# Phase 12 Plan 02: Structured Sample Text & Integrated Reader Chapter Context Summary

**Phase:** 12-dedicated-hub-integrated-reader  
**Plan:** 02  
**Status:** Complete  
**Date:** 2026-10-26  

## Objective

Provide rich structured sample text with headings and formatting for visual RSVP testing, and incorporate the chapter context view directly into the reader stage container (eliminating the awkward detached modal).

## Key Deliverables

1. **`src/data/sample-book.ts`**:
   - Exported `StructuredParagraph` interface supporting semantic heading levels (`isHeading?: boolean`, `headingLevel?: 1 | 2 | 3`).
   - Exported `SAMPLE_BOOK: DocumentBook`:
     - Metadata: `id: 'sample-primer'`, `title: 'The Visual Flow: Principles of Rapid Reading'`, `author: 'Cognitive Reading Institute'`.
     - Multi-chapter structure with Chapter 1 ("The Mechanics of Modern Speed Reading") and Chapter 2 ("Training the High-Speed Mind").
     - H1 and H2 headings, saccade & fixation explanations, Optimal Recognition Point descriptions, formatted dialogue with quotes, em-dashes, and semicolons, clause pause breakdowns, and closing primer text.
     - Accurate `byteSize` and `virtualLocations`.

2. **`src/ui/pause-view.ts`**:
   - Refactored `createPauseView` from a detached full-screen overlay into an integrated reader stage component (`.rsvp-reader-context`).
   - Clean header with title "Chapter Context", "Show on Pause" auto-toggle checkbox, and close button.
   - Body scroll container (`.rsvp-context-scroll`) rendering formatted headings (`<h2>`, `<h3>` with `.rsvp-context-h1`, `.rsvp-context-h2`) and body paragraphs (`<p>` with `.rsvp-context-paragraph`).
   - Chunk-level (`.rsvp-context-chunk`) and word-level (`.rsvp-context-word`) click targets.
   - Highlights active reading chunk with `.is-active` and `.is-active-chunk`, with smooth scrolling into center view.
   - Click-to-seek: clicking any word or chunk calls `player.seek(chunkIndex)`, closes the context view, and resumes reading via `player.play()`.
   - Coordinated toggle: when open, viewport receives `.rsvp-context-hidden` to avoid visual clutter and duplicate rendering.

3. **`src/styles/app.css`**:
   - Replaced `.rsvp-pause-view` modal styles with `.rsvp-reader-context` stage panel styling.
   - Max width 760px centered in `.stage`, inheriting active typography variables (`--rsvp-font-family`, `--rsvp-font-size`, `--rsvp-line-height`, `--rsvp-color-text`).
   - Heading styling for `.rsvp-context-h1` and `.rsvp-context-h2`.
   - Active chunk indicator styling (`.rsvp-context-chunk.is-active`).
   - Responsive adaptations for mobile viewports (`max-width: 640px`).

4. **`src/main.ts`**:
   - Replaced raw 5-sentence array with `SAMPLE_BOOK` for initial state and empty DB fallback.
   - Mounted `pauseView.element` directly inside `stage` alongside `viewport.element`.
   - Enhanced `Escape` handler to cleanly close context view first when active.

5. **Test Suites**:
   - `tests/data/sample-book.test.ts`: 3 unit tests verifying metadata, chapter hierarchy, headings (H1/H2), and tokenization/chunking (sizes 1–7) across all sample paragraphs.
   - `tests/ui/pause-view.test.ts`: 7 unit/component tests in JSDOM verifying stage container structure, open/close/toggle coordination with viewport, heading differentiation, markdown `#` parsing, active chunk highlight, click-to-seek execution, and auto-mode on pause.

## Verification

- `npm test -- tests/data/sample-book.test.ts`: 3/3 passed.
- `npm test -- tests/ui/pause-view.test.ts`: 7/7 passed.
- `npm test`: All 29 test files passed (456/456 tests passing).
- `npx tsc --noEmit`: Strict TypeScript clean (0 errors).
- `npm run build`: Production bundle built cleanly.

## Commits

- `f00954b`: `feat(phase-12): create structured sample text with headings and formatting`
- `a657a9c`: `feat(phase-12): incorporate chapter context view directly into the reader stage`
