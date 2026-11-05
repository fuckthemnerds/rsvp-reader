# Phase 1: Worker-thread ingest + performance gate — Research

**Researched:** 2026-10-25
**Domain:** Web Worker offloading of EPUB/PDF/OCR ingest in a Vite + TypeScript PWA
**Confidence:** HIGH (codebase fully mapped; CONCERNS.md + source read)

## Summary

Ingest (`ingest`, `ingestPdfSelectable`, OCR) currently runs on the main thread
(`src/ingest/index.ts`, `src/ingest/pdf.ts`, `src/ingest/ocr.ts`). The spec
requires a Web Worker so 500-page imports stay under 1.5 s without UI jank. The
pure parsing functions (`ingestEpub`, `ingestPdfSelectable`, `dropHeadersFooters`,
`assignColumns`, `groupLines`, `linesToParagraphs`) are already side-effect-free
and take bytes/arrays as input, so they can move into a worker with a thin
message boundary. The only DOM-touching piece is `renderPageToCanvas`, which
already prefers `OffscreenCanvas` and is intended to live in the worker.

## Standard Stack

- Vite `?worker` / `new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })`
  is the supported way to bundle a worker in this Vite 8 setup. No new deps.
- `comlink` is NOT in dependencies; use raw `postMessage` with a typed
  request/response envelope to avoid adding a dependency (MIT/Apache rule).
- PDF.js (`pdfjs-dist`) and `fflate`/`DOMPurify`/`foliate-js` are already
  worker-safe (no DOM globals beyond OffscreenCanvas, which is available in
  workers).

## Architecture Patterns

### Pattern 1: Worker entry module
Create `src/ingest/worker.ts` that:
- imports `ingest`, `ingestPdfSelectable`, `ingestEpub`, `createFflateEpubLoader`,
  `ingestScannedPage`, `renderPageToCanvas`.
- listens for `{ type: 'ingest', payload: { bytes, md5Hex, mime, filename, epubBytes? } }`.
- runs `ingest(...)` and posts `{ type: 'result', ok, book }` (transferring the
  `ArrayBuffer` of `bytes` back is not needed; book contains only text).
- reports errors as `{ type: 'error', reason }`.

### Pattern 2: Main-thread client
Create `src/ingest/worker-client.ts` (or inline in `index.ts`) exposing
`ingestInWorker(input)` returning `Promise<IngestResult>`, spawning/reusing a
single worker instance and correlating requests by id.

### Pattern 3: Keep pure functions exported & tested
The normalizer exports (`dropHeadersFooters`, `assignColumns`, `groupLines`,
`linesToParagraphs`, `rejoinHyphens`) must remain importable from `pdf.ts` so
the existing Vitest suites (node + jsdom) keep passing. The worker imports the
same module; no duplication.

## Critical Pitfalls

- **Transferring bytes**: `Uint8Array` buffers can be transferred; but the
  main thread still needs them for `hashDocument` (already done before ingest)
  and `saveBook`. Pass a copy or transfer and re-read from the returned book.
  Simplest: post `bytes` (structured clone) — acceptable for <10 MB; benchmark
  gate is 1.5 s and clone of 750 KB is cheap.
- **PDF.js worker**: `pdfjs-dist` ships its own worker (`pdf.worker.mjs`). In
  Vite, set `pdfjsLib.GlobalWorkerOptions.workerSrc` to the bundled worker URL
  inside the ingest worker too, or disable via `disableWorker: true` for the
  test environment. The existing code does not set workerSrc; verify in worker
  context. In jsdom tests, PDF.js runs in fake-worker mode.
- **Tesseract lazy-load**: `tesseract.js` creates its own worker; calling it
  from inside our ingest worker nests workers, which is supported in modern
  browsers but must be lazy to avoid startup cost. Keep `runOcr` as-is.
- **DOMPurify in worker**: jsdom-free; DOMPurify needs a DOM. In a worker
  there is no `document`. Options: (a) run DOMPurify with a jsdom shim — too
  heavy; (b) use DOMPurify's `isSupported` false path? Actually DOMPurify
  requires a window. Alternative: keep EPUB sanitization on main thread? No —
  must move off main thread.

  Resolution: use a minimal DOM implementation. Vite's worker environment is
  browser-like (has `document`? No). Better: parse EPUB HTML with
  `DOMParser`? `DOMParser` is available in workers (it's a Web API). DOMPurify
  itself needs `window`. We can pass a window via `dompurify`'s `createDOMPurify(window)`
  using a jsdom-like. But jsdom isn't browser-bundlable cheaply.

  Alternative: Keep DOMPurify sanitization but provide a `window` using the
  worker's global? Workers have no `document` but `DOMParser` exists. DOMPurify
  can be initialized with a fake window: `DOMPurify(window)` where window is
  `self`. Actually DOMPurify, when imported in a worker, looks for `window`/
  `document` globals and fails.

  Practical approach: Move only the heavy parts (PDF.js text extraction, OCR)
  to the worker; keep EPUB parsing where DOMPurify runs. But EPUB parsing is
  also heavy (25 chapters). Hmm.

  Better: Use a lightweight sanitizer that doesn't need a full DOM — regex-based
  tag/attr stripping for the dangerous subset, then parse with `DOMParser` (available
  in workers) for structure. This matches the existing threat model (forbid
  script/iframe/form + on* attrs). This is the recommended approach for the worker.

  Actually, simplest robust approach: keep `sanitizeHtml` using DOMPurify but
  run it in the worker by importing `jsdom`? Not browser-bundlable.

  Decision: In the worker, replace DOMPurify with a small sanitizer using
  `DOMParser` + allowlist removal of forbidden tags/attrs. This preserves the
  security contract (no script execution) while being worker-native. Document
  this in the plan; add a test that sanitized output contains no `<script>`.

- **main.ts integration**: `handleFileImport` and `onClipUrl` call `ingest(...)`.
  Replace with `await ingestInWorker(...)`. Keep the fallback to direct `ingest`
  for the test environment? Tests import `ingest` directly from `index.ts`; keep
  `ingest` exported for tests, and add `ingestInWorker` for runtime. The
  benchmark tests call `ingestEpub`/`ingestPdfSelectable` directly (pure), so
  they remain valid and unaffected.

## Don't Hand-Roll

- Don't reimplement MD5 or parsing. Reuse existing pure functions.
- Don't add comlink; raw postMessage with typed envelope is enough and avoids
  a new dependency (licensing/audit overhead).

## Common Pitfalls

- Forgetting to terminate the worker on unmount → leak. Reuse a singleton
  worker for the app lifetime; terminate on `beforeunload` (optional).
- Structured clone of `DocumentBook` is fine (plain data).
- Tests must not require a real worker; keep pure functions testable directly.

## Validation Architecture

- Existing tests: `tests/ingest/*.test.ts` (jsdom env) + benchmark gate.
- New tests: worker client round-trip (mock worker), no-long-task assertion
  (manual/perf; not in CI gate but documented).
- Nyquist: `npm test` must still pass; typecheck clean.

## Sources

- Codebase: `src/ingest/*`, `src/main.ts`, `CONCERNS.md`
- Vite worker docs (standard)
