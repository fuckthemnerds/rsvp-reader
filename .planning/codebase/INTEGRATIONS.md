# External Integrations

**Analysis Date:** 2026-10-25

## APIs & External Services

**Web scraping (four intake routes, all funnel through Mozilla Readability):**
- Browser extension / bookmarklet clipper (Manifest V3) - reads live `document.body.innerHTML` from the active tab; emits a downloadable JSON clip (`src/scraper/browser-extension.ts`)
- In-app WebView clipper - embedded iframe, "Feed Displayed Page to RSVP" button (`src/scraper/webview-clipper.ts`, `createWebViewClipper`)
- Android `ACTION_SEND` intent for `text/plain` - `checkAndroidShareIntent` → `ingestAndroidShare` (`src/scraper/index.ts`)
- Direct URL paste bar → native Rust HTTP fetch via Tauri `fetch_url` command, fallback to browser `fetch()` (`src/scraper/index.ts` `fetchAndIngestUrl`)

**Cloud sync (optional, user-supplied credentials, no app server):**
- Google Drive API v3 (appDataFolder scope) - `src/sync/gdrive.ts` `GoogleDriveSyncTransport`
- WebDAV endpoints - `src/sync/webdav.ts` `WebDavSyncTransport` (PROPFIND/GET/PUT/DELETE, Basic auth)
- Local synced folder (Syncthing/Nextcloud/Google Drive dir) via Tauri fs commands `sync_read`/`sync_write`/`sync_delete`/`sync_list` (`src/sync/local.ts`)

**Runtime libraries (loaded in-browser, no network except their own assets):**
- PDF.js (`pdfjs-dist`) - PDF text extraction + operator list inspection (`src/ingest/pdf.ts`)
- Tesseract.js - lazy-loaded WASM OCR worker (`src/ingest/ocr.ts`)
- foliate-js - EPUB section/document loading (`src/ingest/epub.ts`)

## Data Storage

**Databases:**
- IndexedDB (`rsvp-reader-db`, v1) - two object stores: `books` (keyPath `id`) and `progress` (keyPath `bookId`); indexes `lastReadAt`, `addedAt` (`src/storage/db.ts`)
  - Stores full `DocumentBook` records plus `ReadingProgressRecord`
  - Web fallback only; no server

**File Storage:**
- Local filesystem via Tauri fs plugin for sync state files (`<md5>.json`)
- `localStorage` fallback for sync state and analytics when running in a plain browser (`src/sync/local.ts`, `src/storage/analytics.ts`)

**Caching:**
- In-memory `Map<string, OcrResult>` per scanned PDF, keyed `${md5}:${pageNumber}` (`src/ingest/ocr.ts`)
- Service Worker cache (`rsvp-reader-v2`) for PWA offline assets (`public/sw.js`)

## Authentication & Identity

**Auth Provider:**
- None for the app itself (server-free). Google Drive uses a user-supplied OAuth access token passed into `GoogleDriveSyncTransport`; WebDAV uses username/password → Basic auth header. No token refresh logic is implemented (`setAccessToken` exists but caller-driven).

## Monitoring & Observability

**Error Tracking:**
- None. Errors surface via `alert()` / thrown `IngestError` / `SyncError` discriminated unions. Tauri `tauri-plugin-log` (Info level) writes to the native log.

**Logs:**
- Console + Tauri plugin-log. No structured logging in the TS layer.

## CI/CD & Deployment

**Hosting:**
- Static PWA (Vite build output) + Tauri native bundles (`.deb`, `.AppImage`, Android APK). No hosting platform configured in-repo.

**CI Pipeline:**
- None configured (no `.github/workflows`). Local enforcement only: commitlint hook + `npm run typecheck`/`npm test`.

## Environment Configuration

**Required env vars:**
- None. The app is fully client-side.

**Secrets location:**
- No committed secrets. `.env`/credential files are forbidden from codebase docs; none present in the repo (`.gitignore` ignores `.omo/`, `node_modules/`, build output).

## Webhooks & Callbacks

**Incoming:**
- Android Share Intent (`ACTION_SEND`, `text/plain`) routed through `check_android_intent` Tauri command
- Tauri invoke handlers: `greet`, `fetch_url`, `hash_file_md5`, `check_android_intent`, `sync_read`, `sync_write`, `sync_delete`, `sync_list`

**Outgoing:**
- HTTP GET to user-supplied URLs (Rust `fetch_url` with `User-Agent: RSVPReader/0.1`, or browser `fetch`)
- WebDAV PUT/PROPFIND/DELETE, Google Drive API calls

---
*Integration audit: 2026-10-25*
