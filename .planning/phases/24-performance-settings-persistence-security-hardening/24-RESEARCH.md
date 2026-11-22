# Phase 24: Performance, Settings Persistence & Security Hardening - Research

**Researched:** 2026-11-22
**Domain:** Tauri v2 + TypeScript + Vite brownfield performance, persistence, security
**Confidence:** HIGH (codebase inspected; libraries already in dependency set)

## Summary

Phase 24 closes performance and hardening gaps identified in `.planning/codebase/CONCERNS.md` and the Phase 24 roadmap entry. The codebase already has the primitives needed (`worker-client`, DOMPurify dependency, `@tauri-apps/plugin-dialog`, SQLite `app_settings`, Rust sync commands). Work is mostly wiring, caching, transactionalizing, and scoping existing paths.

Primary recommendation: implement in four slices: (1) bundle/worker transfer and caching; (2) reflow/pause-view/Dashboard hot-path fixes; (3) settings persistence + dedup + time-remaining math; (4) native exports, SQLite WAL/transactions, DOMPurify, Rust path scoping, diagnostics cache, CSP. Keep each change independently testable.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|---|---|---|---|
| MD5 hashing | Web Worker | Rust fallback | Hash 10 MB off main thread; Rust `hash_file_md5` already streams |
| EPUB/PDF ingest | Web Worker | Main thread UI | `ingestInWorker` already used; make import direct and transfer buffers |
| RSVP render reflow | Browser renderer | — | CSS grid contract in `viewport.ts`; avoid measurement in frame loop |
| Pause-view rendering | Browser renderer | — | O(n²) `chunksForParagraph` + per-token listeners must become indexed/delegated |
| Dashboard aggregation | Browser + SQLite | — | Store counts in DB; avoid full-book JSON parse |
| Settings persistence | SQLite (`app_settings`) | Tauri app | `getAppSetting`/`setAppSetting` already exist |
| File export | Rust/Tauri dialog | Browser fallback only in tests | Native `save()` + Rust write |
| EPUB sanitization | Ingest worker (TS) | — | Replace hand-rolled sanitizer with DOMPurify |
| Sync path scoping | Rust | — | Canonicalize roots before `sync_*` |
| Diagnostics | Rust | Cached in TS | Static probes should not scan `/nix/store` each call |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---|---|---|---|
| `dompurify` | `^3.4.17` (package.json) | Real EPUB HTML sanitization | Already dependency; AGENTS.md allows MIT/Apache |
| `@tauri-apps/plugin-dialog` | `^2.8.4` | Native save dialogs | Already dependency and capability |
| `tauri-plugin-sql` | Rust crate | SQLite WAL + transactions | Already registered |
| `sql.js` | `^1.15.2` | Test DB driver | Existing test harness |
| `fflate` | `^0.8.3` | EPUB zip in worker | Existing |

### Supporting
| Library | Version | Purpose | When to Use |
|---|---|---|---|
| `@tauri-apps/api/core` | `^2.12.4` | `invoke` | Native save/dialog commands |
| `ResizeObserver` | Browser API | Viewport reflow threshold | Replace per-frame measurement |
| `crypto.subtle` | Browser API | Not used for MD5 (MD5 absent) | Keep pure TS MD5 in worker |

No new dependencies are required. [VERIFIED: package.json]

## Architecture Patterns

### 1. Direct worker-client import
Current `book-loader.ts` imports `ingestInWorker` from `"../ingest/index"` (re-export). The requirement says import directly from `"../ingest/worker-client"`. Change:
```ts
import { ingestInWorker } from "../ingest/worker-client";
```
Keep `ingest` index import only for types. This lets Vite split worker and parsers from main bundle. [VERIFIED: src/app/book-loader.ts:6, src/ingest/index.ts:108]

In `handleFileImport`, transfer the buffer instead of copying:
```ts
const res = await ingestInWorker({
  bytes,
  md5Hex,
  mime: ...,
  filename: ...,
  transfer: [bytes.buffer], // or postMessage transfer list in worker-client
});
```
`worker-client` should post with transfer list:
```ts
getWorker().postMessage({ id, type: "ingest", input }, [input.bytes.buffer]);
```
Only do this when `input.bytes.buffer` is a standalone `ArrayBuffer` (it is from `file.arrayBuffer()`). [VERIFIED: src/app/book-loader.ts:205-216, src/ingest/worker-client.ts:78]

### 2. MD5 hashing off main thread
`hashDocument` currently runs synchronously in `handleFileImport` before worker call. Move hashing into worker or call a worker message first. Simpler: send bytes to worker and have worker compute `md5Hex`; but `IngestInput` currently requires `md5Hex`. Options:
- Add `computeMd5InWorker(bytes)` helper in `worker-client.ts` that posts `{type:"md5"}` and returns hex.
- Or compute in ingest worker and allow `md5Hex` optional, defaulting to worker-computed.

Recommended: add `hashDocumentInWorker(bytes)` to `worker-client.ts`, awaiting before `ingestInWorker`, so main thread never hashes. [VERIFIED: src/utils/md5.ts, src/app/book-loader.ts:209]

### 3. tesseract.js lazy load
Ensure `ocr.ts` uses dynamic import:
```ts
const { createWorker } = await import("tesseract.js");
```
Do not statically import tesseract at module top. Check existing. [ASSUMED: needs grep; likely already dynamic? verify during planning]

### 4. viewport.ts reflow reduction
Current `render` does not call `getBoundingClientRect`/`offsetWidth`, so forced reflow may come from CSS or caller. Requirement: use `ResizeObserver` + threshold check before updating layout. Add an internal `ResizeObserver` on root/grid to cache width and only apply reticle offset/typography context when width changes beyond threshold (e.g. 0.5px). Avoid per-frame synchronous layout reads. [VERIFIED: src/ui/viewport.ts render path]

### 5. pause-view.ts O(1)/windowed rendering
Bottlenecks:
- `chunksForParagraph` filters all chunks every paragraph: O(paragraphs × chunks).
- `chunks.indexOf(chunk)` inside loop: O(chunks²).
- Per-word and per-chunk click listeners: O(tokens).
- Full chapter rendering for large PDFs duplicates pages.

Fix:
- Build `chunkIndexByChunk` Map and `chunksByParagraph` Map (`Map<locatorKey, number[]>`) when `setChunks`/`setParagraphs`.
- Delegate click handling on `content` with `data-token-index`/`data-chunk-index`.
- Window render: only render paragraphs/chunks in viewport ± buffer; use `IntersectionObserver` or chunk index range around active chunk. For PDF, group by page and render current chapter/page window, not all pages.
- Keep anti-jitter contract untouched.

### 6. Dashboard N+1 and token-based progress
Add migration v3:
```sql
ALTER TABLE books ADD COLUMN paragraph_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE books ADD COLUMN token_count INTEGER NOT NULL DEFAULT 0;
```
Populate on save/import. `fetchDashboardData` uses `book.paragraph_count`/`token_count` instead of `getBook`. Progress percent uses `progress.tokenIndex / book.token_count`, not chunkIndex/paragraph heuristic. [VERIFIED: src/storage/migrations.ts, src/storage/dashboard.ts, src/storage/db.ts]

### 7. Paused write storm
In `render()`, `persistReadingProgress` fires on every paused frame? Actually condition `!state.playing && !isRebuilding`. During pause, player frames may still fire? Need debounce. Add a progress write scheduler in main.ts:
- Track `lastProgressWriteAt` and `pendingProgress`.
- Only write if token changed and at least 250ms since last write, or on pause/close.
- Notes sync on pause should be debounced and not run on every keypress. Keep explicit sync on pause toggle/close, not every render.

### 8. Token caching per book
Cache `tokenizeParagraphs(paragraphs)` result in a `Map<bookId, Token[]>` or store on `StoredBookRecord`? Simpler module-level cache in `main.ts`/`book-loader`. `rebuild` uses cached tokens. Invalidate on book load. [VERIFIED: src/main.ts:207 tokenizeParagraphs(paragraphs)]

### 9. Settings persistence
Add typed helpers for WPM and reader/typography settings:
- Keys: `default_starting_wpm`, `words_per_chunk`, `highlight_mode`, `show_on_pause`, `font_family`, `font_weight`, `font_size`, `letter_spacing`, `reticle_offset`, `context_lines`, `irlen_tint`, `chunk_size` etc.
- Load on startup; apply to controls/typography; save on change (debounced).
- Sync Folder UI dedup: extract one shared component used by sidebar and hub, backed by same `setTransport` + `setAppSetting("sync_folder")`.

### 10. Native Tauri exports
Replace `downloadMarkdownFile` browser download with Tauri dialog:
```ts
const savePath = await save({ defaultPath: filename, filters: [{ name: "Markdown", extensions: ["md"] }] });
if (savePath) await writeFile(savePath, content, { encoding: "utf8" }? or invoke("sync_write",...));
```
Use `@tauri-apps/plugin-fs` `writeTextFile` or Rust `sync_write`. For JSON backup, same pattern. In browser/test fallback, keep Blob download behind `isTauri()`.

### 11. importBackup transactional
Wrap all writes in a SQLite transaction. `SqlDriver` needs `begin/commit/rollback` or execute `BEGIN`/`COMMIT`. Add helper `runInTransaction(driver, fn)`. If any invalid record, rollback. [VERIFIED: src/storage/db.ts importBackup]

### 12. SQLite WAL
In `runMigrations` or driver init, execute `PRAGMA journal_mode = WAL;`. Ensure idempotent. [VERIFIED: src/storage/migrations.ts runMigrations]

### 13. App exit flush
Replace `window.addEventListener("beforeunload", ...)` with Tauri `onCloseRequested`:
```ts
import { getCurrentWindow } from "@tauri-apps/api/window";
getCurrentWindow().onCloseRequested(async (event) => {
  event.preventDefault();
  await syncEngine.flush();
  await getCurrentWindow().close();
});
```
Keep beforeunload fallback for tests. [VERIFIED: src/main.ts:414]

### 14. EPUB DOMPurify
Replace hand-rolled `sanitizeHtml` with:
```ts
import DOMPurify from "dompurify";
const clean = DOMPurify.sanitize(html, {
  FORBID_TAGS: [...],
  FORBID_ATTR: [...],
  WHOLE_DOCUMENT: false,
});
```
DOMPurify requires a window. In worker, use `jsdom`? Or DOMPurify supports `DOMPurify(window)` factory. Worker has no DOM. Options:
- Run sanitization on main thread before worker? But requirement says worker-client direct import; can sanitize in worker if worker imports `jsdom` (heavy).
- Use DOMPurify's `isSupported` + `createDOMPurify` with a minimal DOM. `jsdom` dependency maybe not desired.
Alternative: keep sanitization in `ingestEpub` on main? But ingest runs in worker.
Recommended: use `dompurify` with `jsdom` only in worker, dynamically imported. Or expose a Rust sanitization command? Simpler and aligned: sanitize in worker using `DOMPurify` initialized with a `jsdom` `window`; lazy-load `jsdom` only when needed. This adds bundle but worker-only. [ASSUMED: DOMPurify worker usage pattern; verify docs]

### 15. Rust sync_* path scoping
Add canonicalization:
```rust
fn canonical_sync_path(path: &str, root: Option<&str>) -> Result<PathBuf, String> {
  let p = Path::new(path).canonicalize()?;
  if let Some(root) = root { let r = Path::new(root).canonicalize()?; if !p.starts_with(r) { return Err("path outside sync root".into()); } }
  Ok(p)
}
```
Commands need sync root. Could store a global/static `SYNC_ROOT` set by a `set_sync_root` command, or pass root arg. Better: add `sync_root: Option<String>` param to each command? JS calls would need update. Alternatively maintain `static SYNC_ROOT: Mutex<Option<PathBuf>>` and `set_sync_root` command called from TS when Sync Folder changes. Then `sync_read/write/delete/list` enforce. For list, canonicalize dir and ensure within root.

### 16. discover_gsettings short-circuit
Before scanning `/nix/store`, check `GSETTINGS_SCHEMA_DIR`/`XDG_DATA_DIRS` or a marker env. If already configured and valid, return early. Also limit scan depth and only entries matching prefixes. [VERIFIED: src-tauri/src/lib.rs discover_gsettings_schema_paths]

### 17. get_platform_diagnostics cache
Cache result in a `OnceLock<PlatformDiagnostics>` or `static Mutex<Option<...>>` with TTL. Static probes (OS, env vars) rarely change; cache for process lifetime. [VERIFIED: src-tauri/src/lib.rs get_platform_diagnostics]

### 18. CSP release
Remove `http://localhost:5173` from release CSP. Keep dev-only relaxation maybe via tauri conf build profiles? Tauri supports `app.security.csp` only one. Could set CSP to `'self' ipc: ...` without localhost. Dev server origin can be added via env? Simpler: remove localhost from CSP; dev may still work because Vite HMR uses localhost? Actually devUrl localhost. Removing might break dev HMR. Alternative: keep devUrl but use `connect-src 'self' ipc: http://localhost:5173 ws://localhost:5173` only in dev by configuring CSP in code? Tauri v2 supports `csp` string. Could use env var at build? Better: remove localhost from release CSP and document dev requires `TAURI_DEV`? The requirement explicitly says release CSP drops `localhost:5173`. Do that. [VERIFIED: tauri.conf.json]

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---|---|---|---|
| HTML sanitization | Custom DOMParser sanitizer | DOMPurify | XSS bypass risk |
| File save | Blob download | Tauri dialog + fs | Native permissions, Android SAF |
| MD5 in main thread | sync hash | Worker hash | UI jank |
| Reflow measurement | per-frame getBoundingClientRect | ResizeObserver + threshold | Forced sync layout |
| Settings storage | localStorage | SQLite app_settings | Tauri-only, syncable? |

## Runtime State Inventory

Not a rename/refactor phase. N/A.

## Common Pitfalls

### Pitfall 1: Transfer buffer invalidates input
After `postMessage(..., [buffer])`, `bytes` becomes detached in sender. Don't reuse `bytes` after import. In `handleFileImport`, hash before transfer or in worker. Recommended worker-side hash.

### Pitfall 2: DOMPurify in worker
DOMPurify expects `window`. Worker lacks it. Use jsdom or move sanitization to main thread before worker. If keeping worker, dynamically import jsdom; adds ~? MB to worker. Alternative: sanitize in `ingestEpub` on main thread is not possible because ingest runs in worker. Could send raw HTML? No. Use `dompurify` with `jsdom` in worker.

### Pitfall 3: SQLite migration adding columns
`ALTER TABLE ... ADD COLUMN` cannot run twice. Migration runner checks version. Add migration version 3. Existing tests with in-memory DB run all migrations. Fine.

### Pitfall 4: WAL mode and test DB
`PRAGMA journal_mode = WAL` may create sidecar files in test temp dirs. In-memory DB (`:memory:`) supports WAL? SQLite in-memory journal mode can be WAL but no files. Should be okay. Test driver may not support PRAGMA; wrap in try/catch.

### Pitfall 5: Pause-view windowing breaks selection
Delegated listeners must map `data-token-index` correctly. Don't remove spans needed for selection. Keep virtualization simple: render all paragraphs but index maps; only defer PDF page duplication.

### Pitfall 6: Settings restore timing
Load settings before `rebuild()` and controls creation. `DEFAULT_WPM` from db. Ensure fallback 300.

### Pitfall 7: Sync folder dedup
Avoid two independent inputs writing conflicting values. One shared component updates both setting and transport.

### Pitfall 8: Tauri dialog API
`save()` returns string | null. Use `writeTextFile` from `@tauri-apps/plugin-fs` or Rust `sync_write`. Capability `fs:allow-write-text-file` already listed. [VERIFIED: capabilities]

## Code Examples

### worker-client transfer
```ts
getWorker().postMessage({ id, type: "ingest", input }, [input.bytes.buffer]);
```

### settings load
```ts
const defaultWpm = Number(await getAppSetting("default_starting_wpm")) || 300;
```

### Tauri save
```ts
import { save } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
const path = await save({ defaultPath: filename });
if (path) await writeTextFile(path, content);
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|---|---|---|---|
| IndexedDB | SQLite | Phase 16 | All persistence in SQLite |
| WebDAV/GDrive | Syncthing folder | Phase 16 | Single transport |
| Custom sanitizer | DOMPurify | Phase 24 | Security |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|---|---|---|
| A1 | DOMPurify can be initialized in worker with jsdom | EPUB sanitization | High; may need main-thread sanitization |
| A2 | `ResizeObserver` available in Tauri webview | viewport reflow | Low; modern WebKit supports |
| A3 | SqlDriver supports `BEGIN`/`COMMIT` | transactions | Medium; may need driver method |
| A4 | `writeTextFile` capability sufficient | exports | Low; capability exists |

## Open Questions (RESOLVED)

1. Should MD5 hashing be a separate worker message or part of ingest input? RESOLVED: separate `hashDocumentInWorker` (plan 24-01).
2. Should settings include all typography values or a JSON blob? RESOLVED: individual keys (plan 24-06).
3. Should pause-view windowing be chunk-index based or IntersectionObserver? RESOLVED: chunk-index range around active chunk (plan 24-04).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|---|---|---|---|---|
| Node | build/test | ✓ | v24.21.0 | — |
| npm | package manager | ✓ | 11.19.0 | — |
| Rust toolchain | Rust tests | via nix-shell | — | `npm run test:rust` |
| Tauri CLI | build | via nix-shell | — | documented |
| Playwright | jitter/mobile | ✓ | installed | — |

## Validation Architecture

### Test Framework
| Property | Value |
|---|---|
| Framework | Vitest 5.0.5 |
| Config file | `vitest.config.ts` (if present) / package scripts |
| Quick run command | `npm test` |
| Full suite command | `npm run test:coverage` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|---|---|---|---|---|
| PERF-01 | worker transfer + bundle split | unit/build | `npm run build` | partial |
| PERF-02 | viewport/pause/dashboard perf | unit | `npm test -- pause-view viewport dashboard` | partial |
| PERF-03 | settings persistence | unit | `npm test -- db settings` | ❌ Wave 0 |
| PERF-04 | native exports/transaction/WAL/exit flush | unit/Rust | `npm test && npm run test:rust` | partial |
| PERF-05 | DOMPurify/path scope/diagnostics/CSP | unit/Rust | `npm test && npm run test:rust` | partial |

### Sampling Rate
- Per task commit: `npm test`
- Per wave merge: `npm run typecheck && npm run build && npm test`
- Phase gate: full suite + `npm run test:rust` (pending toolchain)

### Wave 0 Gaps
- [ ] `tests/settings-persistence.test.ts` — covers PERF-03
- [ ] `tests/export-native.test.ts` — covers PERF-04 (mock dialog)
- [ ] `tests/epub-sanitization.test.ts` — DOMPurify XSS cases
- [ ] Rust tests for path scoping + diagnostics cache

## Security Domain

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---|---|---|
| V2 Authentication | no | N/A |
| V3 Session Management | no | N/A |
| V4 Access Control | yes | Rust sync root scoping |
| V5 Input Validation | yes | DOMPurify + backup validation |
| V6 Cryptography | no | MD5 is identity hash, not security |

### Known Threat Patterns for stack
| Pattern | STRIDE | Standard Mitigation |
|---|---|---|
| XSS via EPUB HTML | Tampering | DOMPurify |
| Path traversal via sync path | Elevation of privilege | Canonicalized root scoping |
| SQL injection | Tampering | Parameterized queries (existing) |
| Unbounded writes | DoS | WAL + transactional import |

## Sources

### Primary (HIGH confidence)
- Codebase inspection: `src/app/book-loader.ts`, `src/ui/viewport.ts`, `src/ui/pause-view.ts`, `src/main.ts`, `src/storage/db.ts`, `src/storage/dashboard.ts`, `src/storage/migrations.ts`, `src/ingest/epub.ts`, `src-tauri/src/lib.rs`, `src-tauri/src/main.rs`, `src-tauri/tauri.conf.json`, `package.json`
- `.planning/ROADMAP.md` Phase 24
- `.planning/REQUIREMENTS.md` PERF-01..PERF-05

### Secondary (MEDIUM confidence)
- Tauri v2 dialog/fs plugin APIs (existing dependency)

### Tertiary (LOW confidence)
- DOMPurify in Web Worker with jsdom (A1)

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - all deps already present
- Architecture: HIGH - code paths inspected
- Pitfalls: MEDIUM - worker DOMPurify uncertain

**Research date:** 2026-11-22
**Valid until:** 2026-12-22