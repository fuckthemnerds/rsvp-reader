# Phase 24: Performance, Settings Persistence & Security Hardening - Pattern Map

**Mapped:** 2026-11-22
**Files analyzed:** 18 (14 modified TS, 3 new test files, 1 Rust, 1 config)
**Analogs found:** 12 / 18

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `src/app/book-loader.ts` | controller/loader | request-response + file I/O | itself (modify) + `src/ingest/worker-client.ts` | role-match |
| `src/ingest/worker-client.ts` | service/utility | event-driven (worker) | itself + `src/ingest/worker.ts` | role-match |
| `src/ingest/epub.ts` | service (ingest) | transform | itself (sanitizeHtml) | exact |
| `src/ui/viewport.ts` | component | request-response (render) | itself | exact |
| `src/ui/pause-view.ts` | component | CRUD/render | itself | exact |
| `src/storage/db.ts` | service/model | CRUD + transaction | itself | exact |
| `src/storage/migrations.ts` | migration | batch (schema) | itself | exact |
| `src/storage/dashboard.ts` | service | aggregation | itself | exact |
| `src/main.ts` | controller/entry | request-response | itself | exact |
| `src/storage/export-notes.ts` | utility | file I/O | `src/ui/sidebar.ts` (pickSyncDirectory) | role-match |
| `src-tauri/src/lib.rs` | controller (Rust) | request-response | itself | exact |
| `src-tauri/tauri.conf.json` | config | — | itself | exact |
| `tests/settings-persistence.test.ts` | test | — | `tests/db.test.ts` (if exists) | partial |
| `tests/export-native.test.ts` | test | — | `tests/pause-view.test.ts` style | partial |
| `tests/epub-sanitization.test.ts` | test | — | `tests/epub.test.ts` (if exists) | partial |
| `src/ui/sync-folder.ts` (new shared) | component | request-response | `src/ui/sidebar.ts` + `src/ui/hub-view.ts` | role-match |

## Pattern Assignments

### `src/app/book-loader.ts` (controller/loader, request-response + file I/O)

**Analog:** `src/ingest/worker-client.ts` (direct import), `src/utils/md5.ts` (hash)

**Direct import pattern** (target line 6):
```ts
// Before
import { ingestInWorker } from "../ingest/index";
// After
import { ingestInWorker } from "../ingest/worker-client";
// Keep ingest index import only for types
import type { IngestResult } from "../ingest/index";
```

**Transfer buffer pattern** (lines 205-216):
```ts
async function handleFileImport(file: File): Promise<void> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  // Hash in worker (do not hash on main thread)
  const md5Hex = await hashDocumentInWorker(bytes);
  const res = await ingestInWorker({
    bytes,
    md5Hex,
    mime: file.type || "application/octet-stream",
    filename: file.name,
    // transfer: [bytes.buffer]
  });
  // After postMessage with transfer, `bytes` is detached — do not reuse.
  ...
}
```

**Existing hash call** (line 209) `const md5Hex = hashDocument(bytes);` → replace with worker call.

### `src/ingest/worker-client.ts` (service/utility, event-driven)

**Analog:** itself; worker postMessage at line 78

**Transfer list pattern** (line 78):
```ts
getWorker().postMessage({ id, type: "ingest", input }, [input.bytes.buffer]);
```
Only when `input.bytes.buffer` is a standalone `ArrayBuffer` (it is from `file.arrayBuffer()`).

**New helper to add:**
```ts
export async function hashDocumentInWorker(bytes: Uint8Array): Promise<string> {
  if (typeof Worker === "undefined") {
    const { hashDocument } = await import("../utils/md5");
    return hashDocument(bytes);
  }
  return new Promise<string>((resolve) => {
    const id = nextId;
    nextId += 1;
    pending.set(id, { ..., resolve });
    getWorker().postMessage({ id, type: "md5", input: { bytes } }, [bytes.buffer]);
  });
}
```
Worker (`src/ingest/worker.ts`) must handle `{type:"md5"}` and reply `{type:"md5-result", hex}`.

### `src/ingest/epub.ts` (service, transform) — sanitization

**Analog:** `sanitizeHtml` (lines 90-130) — hand-rolled DOMParser sanitizer to replace.

**Current pattern (lines 76-130):**
```ts
const PURIFY_CONFIG = {
  FORBID_TAGS: ["script", "iframe", "object", "embed", "form", "input", "button"],
  FORBID_ATTR: ["onload", "onerror", "onclick", "onmouseover"],
};
function sanitizeHtml(html: string): string { ... DOMParser + XMLSerializer ... }
```

**Replacement with DOMPurify** (research §14):
```ts
import DOMPurify from "dompurify";
// In worker, DOMPurify needs a window. Use jsdom dynamically:
const { JSDOM } = await import("jsdom");
const window = new JSDOM("").window;
const purify = DOMPurify(window as any);
const clean = purify.sanitize(html, {
  FORBID_TAGS: ["script","iframe","object","embed","form","input","button"],
  FORBID_ATTR: ["onload","onerror","onclick","onmouseover"],
  WHOLE_DOCUMENT: false,
});
```
Call site line 548: `const clean = sanitizeHtml(raw);` stays; only `sanitizeHtml` body changes. Keep `PURIFY_CONFIG` constants.

### `src/ui/viewport.ts` (component, render) — reflow

**Analog:** itself. No existing ResizeObserver usage in repo (grep returned none). Pattern to add internally:

```ts
// Inside createViewport, after creating root:
let cachedWidth = 0;
const ro = new ResizeObserver((entries) => {
  for (const e of entries) {
    const w = e.contentRect.width;
    if (Math.abs(w - cachedWidth) > 0.5) {
      cachedWidth = w;
      // apply reticle offset / typography context only on threshold change
    }
  }
});
ro.observe(root);
// destroy() must disconnect ro
```
No per-frame `getBoundingClientRect`/`offsetWidth` in `render`. Keep anti-jitter contract (3-col grid) untouched.

### `src/ui/pause-view.ts` (component, render) — O(1)/windowed

**Analog:** itself. Bottlenecks lines 346-355 (`chunksForParagraph`), 383 (`chunks.indexOf`), 395-430 (per-token listeners).

**Indexing pattern to add in `setChunksImpl`/`setParagraphsImpl`:**
```ts
const chunkIndexByChunk = new Map<Chunk, number>();
const chunksByParagraph = new Map<string, number[]>(); // locatorKey -> chunk indices
function locatorKey(loc: unknown): string { try { return JSON.stringify(loc); } catch { return String(loc); } }
```
Build on `setChunks`:
```ts
chunks = [...value];
chunkIndexByChunk.clear();
chunksByParagraph.clear();
value.forEach((c, i) => {
  chunkIndexByChunk.set(c, i);
  for (const t of c.tokens) {
    const k = locatorKey(t.locator);
    const arr = chunksByParagraph.get(k) ?? [];
    if (!arr.includes(i)) arr.push(i);
    chunksByParagraph.set(k, arr);
  }
});
```
`chunksForParagraph` becomes `chunksByParagraph.get(locatorKey(paragraph.locator))?.map(i=>chunks[i]) ?? []`.

**Delegation pattern:** attach one click handler on `content` using `data-token-index`/`data-chunk-index` instead of per-span listeners. Keep virtualization simple: render all paragraphs but use index maps; only defer PDF page duplication.

### `src/storage/migrations.ts` (migration, batch)

**Analog:** itself. Add migration version 3:
```ts
{
  version: 3,
  name: "add_book_counts_and_wal",
  statements: [
    "ALTER TABLE books ADD COLUMN paragraph_count INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE books ADD COLUMN token_count INTEGER NOT NULL DEFAULT 0;",
  ],
}
```
Also WAL: in `runMigrations` after creating `_migrations`:
```ts
try { await driver.execute("PRAGMA journal_mode = WAL;"); } catch { /* in-memory/test */ }
```

### `src/storage/db.ts` (service/model, CRUD)

**Analog:** itself.

**saveBook** (lines 96-132): populate `paragraph_count` = `book.paragraphs.length`, `token_count` = sum of token counts? Research says token-based progress uses `book.token_count`. Set `paragraph_count` and `token_count` in INSERT/UPDATE. Token count = total tokens across paragraphs. Need compute; analog tokenizeParagraphs. Simpler: `book.paragraphs.reduce((n,p)=> n + p.text.split(/\s+/).filter(Boolean).length, 0)` or store count. Use paragraphs length for paragraph_count.

**getBook/listBooks**: include new columns in SELECT and map.

**importBackup** (lines 520-594): wrap writes in transaction:
```ts
const driver = await getDbDriver();
await driver.execute("BEGIN;");
try {
  for (...) await saveBook(b);
  for (...) await saveProgress(p);
  for (...) await saveAnnotation(a);
  await driver.execute("COMMIT;");
} catch (e) {
  await driver.execute("ROLLBACK;");
  throw e;
}
```
Requires driver supports BEGIN/COMMIT/ROLLBACK via execute (it does—execute runs arbitrary SQL). Research A3.

**getAppSetting/setAppSetting** (lines 597-621): keep. Add typed helpers? Research §9 recommends individual keys. Could add `getNumberSetting` etc. in main or db. Prefer helper in db:
```ts
export async function getAppSettingNumber(key: string, fallback: number): Promise<number> {
  const v = await getAppSetting(key);
  const n = v === null ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
}
```

### `src/storage/dashboard.ts` (service, aggregation)

**Analog:** itself. Replace N+1 block (lines 226-312) with:
```ts
const totalParagraphs = book.paragraph_count ?? 0; // from listBooks (need column)
const tokenCount = book.token_count ?? 0;
...
// progress percent uses progress.tokenIndex / book.token_count
if (progress && tokenCount > 0) {
  percentComplete = Math.min(100, Math.max(0, Math.round((progress.tokenIndex / tokenCount) * 100)));
}
```
Requires `listBooks` returns paragraph_count/token_count (db change). Remove `getBook` full fetch.

### `src/main.ts` (controller/entry)

**Analog:** itself.

**Token caching** (line 207): cache in module-level Map:
```ts
const tokenCache = new Map<string, ReturnType<typeof tokenizeParagraphs>>();
function getCachedTokens(paragraphs, bookId) {
  let t = tokenCache.get(bookId);
  if (!t) { t = tokenizeParagraphs(paragraphs); tokenCache.set(bookId, t); }
  return t;
}
```
Use in `rebuild`: `chunks = buildChunks(getCachedTokens(paragraphs, currentBookId), wordsPerChunk);`

**Debounced progress write** (render lines 180-195): track `lastProgressWriteAt`, `pendingProgress`; only write if token changed and >=250ms since last write, or on pause/close. Move notes sync out of every render; keep on pause toggle/close.

**Settings persistence** (research §9): load on startup before rebuild:
```ts
const defaultWpm = Number(await getAppSetting("default_starting_wpm")) || 300;
currentWpm = defaultWpm;
```
Save on change (debounced) for WPM/chunk/highlight/typography. Keys: `default_starting_wpm`, `words_per_chunk`, `highlight_mode`, `show_on_pause`, `font_family`, `font_weight`, `font_size`, `letter_spacing`, `reticle_offset`, `context_lines`, `irlen_tint`.

**Exit flush** (line 414):
```ts
import { getCurrentWindow } from "@tauri-apps/api/window";
try {
  getCurrentWindow().onCloseRequested(async (event) => {
    event.preventDefault();
    await syncEngine.flush();
    await getCurrentWindow().close();
  });
} catch {
  window.addEventListener("beforeunload", () => void syncEngine.flush());
}
```
Keep beforeunload fallback.

### `src/storage/export-notes.ts` (utility, file I/O)

**Analog:** `src/ui/sidebar.ts` `pickSyncDirectory` (lines 105-180) for Tauri dialog dynamic import + fallback.

**Pattern:**
```ts
export async function saveTextFile(filename: string, content: string): Promise<void> {
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    try {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const { writeTextFile } = await import("@tauri-apps/plugin-fs");
      const path = await save({ defaultPath: filename, filters: [{ name: "Markdown", extensions: ["md"] }] });
      if (path) await writeTextFile(path, content);
      return;
    } catch { /* fall through */ }
  }
  // browser/test fallback
  downloadMarkdownFile(filename, content);
}
```
Update `exportNotesAsMarkdown`/callers to use `saveTextFile` for md and JSON backup.

### `src/ui/sync-folder.ts` (new shared component)

**Analog:** `src/ui/sidebar.ts` lines 870-950 and `src/ui/hub-view.ts` lines 660-740 (duplicate sync folder UI). Extract one shared component backed by `setTransport` + `setAppSetting("sync_folder")`.

### `src-tauri/src/lib.rs` (Rust)

**Analog:** itself.

**Path scoping** (sync_read/write/delete/list/list_all lines 231-293): add static SYNC_ROOT + canonicalize helper:
```rust
use std::sync::Mutex;
static SYNC_ROOT: Mutex<Option<PathBuf>> = Mutex::new(None);

#[tauri::command]
fn set_sync_root(path: Option<String>) { *SYNC_ROOT.lock().unwrap() = path.map(PathBuf::from); }

fn canonical_sync_path(path: &str) -> Result<PathBuf, String> {
  let p = Path::new(path).canonicalize().map_err(|e| e.to_string())?;
  if let Some(root) = SYNC_ROOT.lock().unwrap().as_ref() {
    let r = root.canonicalize().map_err(|e| e.to_string())?;
    if !p.starts_with(&r) { return Err("path outside sync root".into()); }
  }
  Ok(p)
}
```
Apply in each sync_* command. Register `set_sync_root` in invoke_handler.

**discover_gsettings short-circuit** (lines 383-433): before scanning /nix/store, check GSETTINGS_SCHEMA_DIR/XDG_DATA_DIRS; if configured and valid, return early. Limit scan depth and prefixes.

**get_platform_diagnostics cache** (lines 364-381): cache in `OnceLock<PlatformDiagnostics>` or `Mutex<Option<...>>` for process lifetime.

### `src-tauri/tauri.conf.json` (config)

**Analog:** itself line 26. Release CSP drops `http://localhost:5173`:
```json
"csp": "default-src 'self' ipc:; script-src 'self' ipc:; style-src 'self' 'unsafe-inline' ipc:; img-src 'self' data: blob: ipc:; font-src 'self' data: ipc:; connect-src 'self' ipc: ws:;"
```
(Note: keep dev working by devUrl; release CSP no localhost per requirement.)

## Shared Patterns

### Authentication / Tauri detection
**Source:** `src/ui/sidebar.ts` lines 110-130 (`"__TAURI_INTERNALS__" in window`)
**Apply to:** `export-notes.ts` native save, any new Tauri calls.

### Error handling / try-catch fallback
**Source:** `src/storage/db.ts` `getAppSetting` (lines 597-608) try/catch returning null.
**Apply to:** settings load, diagnostics.

### Dialog dynamic import
**Source:** `src/ui/sidebar.ts` lines 117-140.
**Apply to:** native export save.

### Validation
**Source:** `src/storage/db.ts` `isValidBook/isValidProgress/isValidAnnotation` (lines 484-517).
**Apply to:** importBackup transaction (rollback on invalid).

## No Analog Found

| File | Role | Data Flow | Reason |
|---|---|---|---|
| `src/ingest/epub.ts` DOMPurify usage | service | transform | No DOMPurify usage in codebase yet; use research §14 + DOMPurify docs |
| `src/ui/viewport.ts` ResizeObserver | component | render | No ResizeObserver usage yet; browser API |
| `tests/settings-persistence.test.ts` | test | — | Wave 0 gap; follow existing Vitest test style |
| `tests/export-native.test.ts` | test | — | Wave 0 gap; mock dialog pattern from sidebar tests |
| `tests/epub-sanitization.test.ts` | test | — | Wave 0 gap |
| Rust path scoping tests | test | — | New Rust tests |

## Metadata

**Analog search scope:** src/, src-tauri/, tests/
**Files scanned:** ~40
**Pattern extraction date:** 2026-11-22