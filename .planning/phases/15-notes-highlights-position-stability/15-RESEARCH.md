# Phase 15 Research: Notes & Highlights + Position-Stable Chunk Resizing

## Core Architecture & Findings

### 1. Position Stability Across Chunk Size Changes (POS-01, POS-02)
- **Current Behavior**:
  In `src/main.ts`, `onChunkSizeChange` and `[` / `]` handlers do:
  ```ts
  rebuild(player?.getState().chunkIndex ?? 0);
  ```
  `rebuild(initialChunkIndex)` passes this index straight to `player.seek(initialChunkIndex)`.
  Because `chunks = buildChunks(tokens, wordsPerChunk)`, `chunkIndex` in a 1-word chunk array is token index $N$, but in a 3-word chunk array it is token index $\approx 3N$. Changing chunk size therefore jumps the reader forward or backward dramatically.
  Similarly, `ReadingProgressRecord` stores `chunkIndex: number`.
- **Solution**:
  - `Chunk` in `src/engine/types.ts` already has:
    - `tokens: readonly Token[]`
    - `startIndex: number` (`tokens[0].index`)
    - `endIndex` or range can be inferred from `tokens[tokens.length - 1].index`.
  - Add helper `findChunkIndexForToken(chunks: readonly Chunk[], tokenIndex: number): number`:
    Using binary search or search over `chunks`, find the chunk where `chunk.startIndex <= tokenIndex` and `tokenIndex <= chunk.tokens[chunk.tokens.length - 1].index` (or closest previous chunk).
  - Add helper `getTokenIndexForChunk(chunks: readonly Chunk[], chunkIndex: number): number`:
    Returns `chunks[chunkIndex]?.startIndex ?? 0`.
  - Update `rebuild`:
    Change `rebuild(anchorTokenIndex: number = 0): void` or allow anchoring by token index.
    When changing chunk size, grab the current chunk's `startIndex` (or first token index), rebuild chunks with the new `wordsPerChunk`, and seek to `findChunkIndexForToken(chunks, currentTokenIndex)`.
  - Update `ReadingProgressRecord` in `src/storage/db.ts`:
    Ensure `tokenIndex` is primary. When restoring progress:
    `const targetChunkIndex = saved.tokenIndex !== undefined ? findChunkIndexForToken(chunks, saved.tokenIndex) : saved.chunkIndex;`

---

### 2. Annotation & Highlight Data Model & Storage (ANNO-01)
- **Data Model**:
  ```ts
  export interface Annotation {
    readonly id: string; // uuid or crypto.randomUUID()
    readonly bookId: string; // 'foliate:<md5>' or doc id
    readonly startToken: number; // token index start (inclusive)
    readonly endToken: number; // token index end (inclusive)
    readonly locator: SourceLocator;
    readonly color: HighlightColor; // 'yellow' | 'green' | 'blue' | 'pink' | 'purple'
    readonly note?: string; // optional markdown / text note
    readonly selectedText: string;
    readonly createdAt: number; // epoch ms
    readonly updatedAt: number; // epoch ms
    readonly deletedAt?: number; // tombstone for sync merge
  }
  ```
- **Storage Layer (`src/storage/db.ts`)**:
  - Bump `DB_VERSION` from `1` to `2`.
  - Add `ANNOTATIONS_STORE = 'annotations'` with keyPath `'id'`, and index `'bookId'` (non-unique).
  - Add CRUD functions:
    - `saveAnnotation(annotation: Annotation): Promise<void>`
    - `getAnnotationsForBook(bookId: string): Promise<Annotation[]>`
    - `deleteAnnotation(id: string): Promise<void>` (or mark with `deletedAt` for sync tombstones)

---

### 3. Server-Free Sync for Annotations (`<md5>.notes.json`) (ANNO-06)
- **Constraint**: `<md5>.json` state file must stay under 15 KB. Notes & highlights can easily grow past 15 KB.
- **Sync Transport**:
  - Transports (`LocalSyncTransport`, `WebDavSyncTransport`, `GoogleDriveSyncTransport`) write files by name.
  - Create `<md5>.notes.json` alongside `<md5>.json`.
  - Payload format:
    ```ts
    export interface BookNotesSyncState {
      readonly bookId: string;
      readonly version: number;
      readonly lastModified: number;
      readonly annotations: readonly Annotation[];
    }
    ```
  - Merge algorithm: Last-write-wins (LWW) per annotation ID using `updatedAt`. If `deletedAt` is present and newer than remote `updatedAt`, the annotation is deleted (tombstone).

---

### 4. Annotation Creation & Interaction (ANNO-02, ANNO-03)
- **In Full-Page Pause View (`src/ui/pause-view.ts`)**:
  - Words in `pause-view.ts` are rendered as spans. Tag them with `data-token-index="${token.index}"`.
  - Text selection: listen for `selectionchange` or `mouseup`/`touchend` inside content.
  - When a selection spans one or more tokens, display a floating action pill:
    - Color picker buttons (Yellow, Green, Blue, Pink, Purple).
    - "Add Note" button opening an inline input or popover.
    - Save creates an `Annotation` record and re-renders highlights.
  - Rendered highlights in pause view: apply `.rsvp-highlight[data-color="..."]` to corresponding word spans.
- **During RSVP Reading**:
  - Hotkey `B` (Bookmark/Highlight): highlights the active chunk's tokens with the default/last-used color.
  - Hotkey `N` (Note): pauses reading and prompts for a note on the active chunk (or opens note editor).
- **RSVP Viewport Rendering (`src/ui/viewport.ts`)**:
  - In `render(chunk, mode)`:
    - If any token in `chunk` is highlighted, apply background color styling to the token spans or columns.
    - Critical: Do NOT change letter-spacing, padding, font-weight, or margins of the center cell or columns, ensuring the anti-jitter flex grid coordinates remain identical. Use background-color or CSS box-shadow / outline.

---

### 5. Sidebar Notes Drawer & Markdown Export (ANNO-04, ANNO-05)
- **Sidebar Integration (`src/ui/sidebar.ts`)**:
  - Add "Notes & Highlights" item in main sidebar menu with note icon.
  - Clicking opens a subpanel (using `< Back to Menu` pattern).
  - Subpanel lists annotations in reading order (sorted by `startToken`):
    - Shows color indicator, excerpt text, note (if any), and timestamp.
    - Clicking an entry seeks player to `startToken` (closing sidebar).
    - Edit button to edit note text.
    - Delete button to delete annotation.
  - "Export Notes" button:
    - Generates clean Markdown:
      ```markdown
      # Notes for {Book Title}
      
      > "{selectedText}"
      — Note: {note}
      *Location: {locator info}*
      ```
    - Triggers browser blob download (or native save if Tauri).

---

## Plan Decomposition

- **Plan 15.1: Position Stability & Token-Anchored Chunk Resizing**
  - Task 1: Add chunk-to-token / token-to-chunk index mapping functions and tests.
  - Task 2: Refactor `rebuild` in `src/main.ts` and progress persistence in `src/storage/db.ts` to be token-anchored.
- **Plan 15.2: Annotation Data Model, Storage & Sync**
  - Task 1: Define `Annotation` and `BookNotesSyncState` types in `src/types` and implement IndexedDB `annotations` store in `src/storage/db.ts`.
  - Task 2: Implement `<md5>.notes.json` sync transport and LWW tombstone merge logic in `src/sync/notes.ts`.
- **Plan 15.3: Highlight & Note Creation (Pause View + RSVP Viewport)**
  - Task 1: Add token indexing and selection/highlighting toolbar to `pause-view.ts`.
  - Task 2: Add keyboard shortcuts (`B`, `N`) in `main.ts` and viewport highlight styling in `viewport.ts`.
- **Plan 15.4: Sidebar Notes Panel & Markdown Export**
  - Task 1: Build hierarchical Notes subpanel in `sidebar.ts` with jump-to, edit, and delete.
  - Task 2: Implement Markdown export utility and download trigger; end-to-end integration tests.
