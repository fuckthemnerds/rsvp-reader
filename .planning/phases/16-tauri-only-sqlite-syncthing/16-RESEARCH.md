# Phase 16 Research: Tauri-Only, SQLite Storage & Syncthing Sync Hardening

## Overview

Phase 16 executes a locked architectural transition:
1. **Drop browser / PWA target**: The app targets only Tauri (Linux Wayland + Android). PWA service worker, web manifest, WebDAV, Google Drive, and localStorage fallbacks are removed.
2. **SQLite storage**: Replace IndexedDB (`rsvp-reader-db`) and localStorage analytics with SQLite (`tauri-plugin-sql`), using versioned SQL migrations and a typed repository interface. Includes a one-time migration from IndexedDB for existing webview data.
3. **Syncthing sync hardening**: Make Syncthing the sole sync transport. Fix the IPC parameter bug (`contents` vs `content`), add atomic file writes in Rust, add a user-configured sync folder setting, implement pull-on-open for reading state and notes, and merge Syncthing conflict files (`*.sync-conflict-*`).
4. **Housekeeping**: Fix the CSS duplicate `font-weight` lint error and wire `verify-rsvp.cjs` into an automated npm script.

---

## 1. Tauri SQL Plugin & SQLite Architecture

### Plugin Selection
- **Cargo**: `tauri-plugin-sql = { version = "2", features = ["sqlite"] }`
- **NPM**: `@tauri-apps/plugin-sql` (MIT/Apache)
- **Permissions** (`src-tauri/capabilities/default.json`):
  - `"sql:default"`
  - `"sql:allow-execute"`
  - `"sql:allow-select"`
- **Path convention**: `sqlite:rsvp.db` resolves inside the app data directory (`~/.local/share/com.rsvp.reader/` on Linux; private app data on Android).

### Dual-Driver Pattern for Toolchain Independence
Because this host lacks `cargo`/`rustc`/`tauri`, we need a zero-dependency way to run SQLite queries and migrations in Vitest.
Node.js 24 has native `node:sqlite` (`import { DatabaseSync } from 'node:sqlite'`).
We define a shared `SqlDriver` interface:
```ts
export interface SqlDriver {
  execute(query: string, bindValues?: unknown[]): Promise<{ rowsAffected: number; lastInsertId: number }>;
  select<T>(query: string, bindValues?: unknown[]): Promise<T>;
  close(): Promise<void>;
}
```
- **Runtime**: `TauriSqlDriver` wraps `@tauri-apps/plugin-sql` `Database`.
- **Testing**: `NodeSqliteDriver` wraps `node:sqlite.DatabaseSync` (in-memory or file).
Both use the identical migration SQL scripts and standard `?` parameter placeholders.

### Schema & Tables
1. `books`:
   - `id TEXT PRIMARY KEY` (`foliate:<md5>`)
   - `title TEXT NOT NULL`
   - `author TEXT NOT NULL`
   - `format TEXT NOT NULL`
   - `byte_size INTEGER NOT NULL`
   - `virtual_locations INTEGER NOT NULL`
   - `paragraphs TEXT NOT NULL` (JSON array of `{ text, locator }`)
   - `added_at INTEGER NOT NULL`
   - `last_read_at INTEGER NOT NULL`
   - Index: `idx_books_last_read_at` on `last_read_at`
2. `progress`:
   - `book_id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE`
   - `chunk_index INTEGER NOT NULL`
   - `token_index INTEGER NOT NULL`
   - `locator TEXT NOT NULL` (JSON)
   - `wpm INTEGER NOT NULL`
   - `last_read_at INTEGER NOT NULL`
3. `annotations`:
   - `id TEXT PRIMARY KEY`
   - `book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE`
   - `start_token INTEGER NOT NULL`
   - `end_token INTEGER NOT NULL`
   - `locator TEXT NOT NULL` (JSON)
   - `color TEXT NOT NULL`
   - `note TEXT`
   - `selected_text TEXT NOT NULL`
   - `created_at INTEGER NOT NULL`
   - `updated_at INTEGER NOT NULL`
   - `deleted_at INTEGER`
   - Index: `idx_annotations_book_id` on `book_id`
4. `analytics_sessions`:
   - `id TEXT PRIMARY KEY`
   - `book_id TEXT NOT NULL`
   - `started_at INTEGER NOT NULL`
   - `duration_seconds INTEGER NOT NULL`
   - `words_read INTEGER NOT NULL`
   - `wpm INTEGER NOT NULL`
   - Capped at 200 rows by triggering `DELETE FROM analytics_sessions WHERE id NOT IN (SELECT id FROM analytics_sessions ORDER BY started_at DESC LIMIT 200)` on insert.
5. `app_settings`:
   - `key TEXT PRIMARY KEY`
   - `value TEXT NOT NULL`
   - Stores `sync_folder`, `idb_migrated`, etc.

---

## 2. Inventory of Browser/PWA Dead Code to Remove

| File | Target Removal |
|---|---|
| `public/manifest.webmanifest` | Delete file |
| `public/sw.js` | Delete file |
| `index.html` | Remove `<link rel="manifest">` and service worker `<script>` block |
| `src/sync/webdav.ts` | Delete file |
| `src/sync/gdrive.ts` | Delete file |
| `tests/sync/gdrive.test.ts` | Delete file |
| `src/sync/index.ts` | Remove WebDAV and GDrive re-exports |
| `src/sync/types.ts` | Remove `webdav` and `gdrive` from `SyncTransport` union |
| `src/sync/local.ts` | Remove all `localStorage` fallback paths (`rsvp-sync-*`) |
| `src/storage/dashboard.ts` | Remove references to WebDAV/GDrive transport badges |
| `AGENTS.md` | Update "Stack decision", "Phase plan", and target descriptions to reflect Tauri-only |

---

## 3. Syncthing Sync Architecture & Conflict Handling

### Conflict File Pattern
Syncthing names conflicting files as:
`<name>.sync-conflict-<date>-<time>-<device>.<ext>`
Regex:
- Book state conflict: `^([a-f0-9]{32})\.sync-conflict-\d{8}-\d{6}-[A-Za-z0-9]+\.json$`
- Notes conflict: `^([a-f0-9]{32})\.notes\.sync-conflict-\d{8}-\d{6}-[A-Za-z0-9]+\.json$`

### Conflict Merge Logic
1. **Book state**: Compare `lastModified` between local state and conflict file. Keep the newer state. Delete the conflict file.
2. **Notes**: Read notes array from conflict file. Merge into local notes using `mergeAnnotations()` (which resolves per-annotation LWW based on `updatedAt` and respects `deletedAt` tombstones). Write merged state to `<md5>.notes.json`. Delete the conflict file.

### Rust IPC & Atomic Writes
- Current bug: `src/sync/local.ts:183` invokes `sync_write` with `{ path, contents: content }`. `src-tauri/src/lib.rs:117` expects `content: String`. Fixed by using `content: content`.
- Atomic write:
  ```rust
  let tmp_path = format!("{}.tmp.{}", path, uuid::Uuid::new_v4());
  fs::write(&tmp_path, &content)?;
  // sync to disk
  let f = fs::File::open(&tmp_path)?;
  f.sync_all()?;
  drop(f);
  fs::rename(&tmp_path, &path)?;
  ```
- Temp file prefix `.syncthing.*` or `*.tmp.*` is added to `.stignore`.
- `sync_list`: Filter entries so only `^[a-f0-9]{32}\.json$` are returned (excluding `.notes.json`, `.sync-conflict-*`, and `.tmp.*`).

### Pull-on-Open Flow in `src/main.ts`
When `loadDocumentBook(book)` is called:
1. If sync folder is configured:
   - Check and merge any Syncthing conflict files for this book.
   - Read `<md5>.json` via `syncEngine.load(book.id)`.
   - If remote `lastModified > local.lastReadAt`:
     - Adopt remote `tokenIndex` and `wpm`.
     - Update local progress in SQLite.
   - Read `<md5>.notes.json` and sync via `syncNotesWithRemote(book.id, localAnnotations, transport)`.
   - Refresh annotations and seek player to target token.

---

## 4. Housekeeping

1. **CSS Lint Error**:
   - `src/styles/app.css:275-276`: Remove redundant `font-weight: 700 !important;` declaration right above `font-weight: calc(var(--rsvp-weight, 400) + 200) !important;`.
2. **Jitter Gate Automation**:
   - Add a script `scripts/run-jitter-test.mjs` that starts `vite preview` on an ephemeral port, runs `verify-rsvp.cjs`, and terminates the server on completion.
   - Wire into `npm run test:jitter`.
3. **Planning Requirements Traceability**:
   - Reconcile checked items in `.planning/REQUIREMENTS.md`.
