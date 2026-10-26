/**
 * IndexedDB storage layer for the RSVP Reader library.
 *
 * Stores full DocumentBooks, reading progress, and catalog metadata.
 * Zero external dependencies: works in any modern browser, PWA,
 * Tauri desktop WebKit, and Android WebView.
 */

import type { DocumentBook } from '../ingest/types';
import type { SourceLocator } from '../engine/types';

export interface BookSummary {
  readonly id: string;
  readonly title: string;
  readonly author: string;
  readonly format: DocumentBook['format'];
  readonly byteSize: number;
  readonly virtualLocations: number;
  readonly addedAt: number;
  readonly lastReadAt: number;
}

export interface ReadingProgressRecord {
  readonly bookId: string;
  readonly chunkIndex: number;
  readonly tokenIndex?: number;
  readonly locator: SourceLocator;
  readonly wpm: number;
  readonly lastReadAt: number;
}

export interface StoredBookRecord extends DocumentBook {
  readonly addedAt: number;
  readonly lastReadAt: number;
}

export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink' | 'purple';

export interface Annotation {
  readonly id: string;
  readonly bookId: string;
  readonly startToken: number;
  readonly endToken: number;
  readonly locator: SourceLocator;
  readonly color: HighlightColor;
  readonly note?: string;
  readonly selectedText: string;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly deletedAt?: number;
}

const DB_NAME = 'rsvp-reader-db';
const DB_VERSION = 2;
const BOOKS_STORE = 'books';
const PROGRESS_STORE = 'progress';
const ANNOTATIONS_STORE = 'annotations';

let dbInstance: IDBDatabase | null = null;

export function resetDbForTesting(): void {
  dbInstance = null;
}

export async function getDb(): Promise<IDBDatabase> {
  if (dbInstance !== null) return dbInstance;

  return new Promise((resolve, reject) => {
    // In Node test environments where indexedDB is not polyfilled, handle gracefully
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this environment'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(BOOKS_STORE)) {
        const bookStore = db.createObjectStore(BOOKS_STORE, { keyPath: 'id' });
        bookStore.createIndex('lastReadAt', 'lastReadAt', { unique: false });
        bookStore.createIndex('addedAt', 'addedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(PROGRESS_STORE)) {
        db.createObjectStore(PROGRESS_STORE, { keyPath: 'bookId' });
      }
      if (!db.objectStoreNames.contains(ANNOTATIONS_STORE)) {
        const annoStore = db.createObjectStore(ANNOTATIONS_STORE, { keyPath: 'id' });
        annoStore.createIndex('bookId', 'bookId', { unique: false });
      }
    };

    request.onsuccess = () => {
      dbInstance = request.result;
      resolve(dbInstance);
    };

    request.onerror = () => {
      reject(request.error);
    };
  });
}

/** Save or update a book in IndexedDB. */
export async function saveBook(book: DocumentBook): Promise<void> {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([BOOKS_STORE], 'readwrite');
    const store = tx.objectStore(BOOKS_STORE);

    const now = Date.now();
    const getReq = store.get(book.id);

    getReq.onsuccess = () => {
      const existing = getReq.result as StoredBookRecord | undefined;
      const record: StoredBookRecord = {
        ...book,
        addedAt: existing?.addedAt ?? now,
        lastReadAt: now,
      };
      const putReq = store.put(record);
      putReq.onsuccess = () => resolve();
      putReq.onerror = () => reject(putReq.error);
    };

    getReq.onerror = () => reject(getReq.error);
  });
}

/** Retrieve a book by its foliate:<md5> ID. */
export async function getBook(id: string): Promise<StoredBookRecord | null> {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([BOOKS_STORE], 'readonly');
    const store = tx.objectStore(BOOKS_STORE);
    const req = store.get(id);
    req.onsuccess = () => resolve((req.result as StoredBookRecord) ?? null);
    req.onerror = () => reject(req.error);
  });
}

/** List all books in the library ordered by last read (most recent first). */
export async function listBooks(): Promise<BookSummary[]> {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([BOOKS_STORE], 'readonly');
    const store = tx.objectStore(BOOKS_STORE);
    const req = store.getAll();

    req.onsuccess = () => {
      const records = (req.result as StoredBookRecord[]) ?? [];
      const summaries: BookSummary[] = records
        .map((r) => ({
          id: r.id,
          title: r.title,
          author: r.author,
          format: r.format,
          byteSize: r.byteSize,
          virtualLocations: r.virtualLocations,
          addedAt: r.addedAt,
          lastReadAt: r.lastReadAt,
        }))
        .sort((a, b) => b.lastReadAt - a.lastReadAt);
      resolve(summaries);
    };

    req.onerror = () => reject(req.error);
  });
}

/** Delete a book, its progress, and its annotations from IndexedDB. */
export async function deleteBook(id: string): Promise<void> {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([BOOKS_STORE, PROGRESS_STORE, ANNOTATIONS_STORE], 'readwrite');
    tx.objectStore(BOOKS_STORE).delete(id);
    tx.objectStore(PROGRESS_STORE).delete(id);
    const annoStore = tx.objectStore(ANNOTATIONS_STORE);
    const req = annoStore.getAll();
    req.onsuccess = () => {
      const items = (req.result as Annotation[]) ?? [];
      for (const item of items) {
        if (item.bookId === id) {
          annoStore.delete(item.id);
        }
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Save reading progress for a book. */
export async function saveProgress(progress: ReadingProgressRecord): Promise<void> {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([PROGRESS_STORE, BOOKS_STORE], 'readwrite');
    const progStore = tx.objectStore(PROGRESS_STORE);
    const bookStore = tx.objectStore(BOOKS_STORE);

    progStore.put(progress);

    // Update lastReadAt on the book record as well
    const bookReq = bookStore.get(progress.bookId);
    bookReq.onsuccess = () => {
      const book = bookReq.result as StoredBookRecord | undefined;
      if (book) {
        bookStore.put({ ...book, lastReadAt: progress.lastReadAt });
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Get reading progress for a book. */
export async function getProgress(bookId: string): Promise<ReadingProgressRecord | null> {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([PROGRESS_STORE], 'readonly');
    const req = tx.objectStore(PROGRESS_STORE).get(bookId);
    req.onsuccess = () => resolve((req.result as ReadingProgressRecord) ?? null);
    req.onerror = () => reject(req.error);
  });
}

/** Save or update an annotation. */
export async function saveAnnotation(annotation: Annotation): Promise<void> {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([ANNOTATIONS_STORE], 'readwrite');
    tx.objectStore(ANNOTATIONS_STORE).put(annotation);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Get active annotations for a book (excluding soft-deleted ones). */
export async function getAnnotationsForBook(bookId: string): Promise<Annotation[]> {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([ANNOTATIONS_STORE], 'readonly');
    const store = tx.objectStore(ANNOTATIONS_STORE);
    const req = store.getAll();
    req.onsuccess = () => {
      const all = (req.result as Annotation[]) ?? [];
      const filtered = all.filter((a) => a.bookId === bookId && a.deletedAt === undefined);
      resolve(filtered.sort((a, b) => a.startToken - b.startToken));
    };
    req.onerror = () => reject(req.error);
  });
}

/** Get all annotations for a book including soft-deleted ones (for sync tombstones). */
export async function getAllAnnotationsForBookIncludingDeleted(
  bookId: string,
): Promise<Annotation[]> {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([ANNOTATIONS_STORE], 'readonly');
    const store = tx.objectStore(ANNOTATIONS_STORE);
    const req = store.getAll();
    req.onsuccess = () => {
      const all = (req.result as Annotation[]) ?? [];
      const filtered = all.filter((a) => a.bookId === bookId);
      resolve(filtered.sort((a, b) => a.startToken - b.startToken));
    };
    req.onerror = () => reject(req.error);
  });
}

/** Soft-delete or remove an annotation. Soft-deletion preserves tombstone for sync. */
export async function deleteAnnotation(id: string, hardDelete: boolean = false): Promise<void> {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([ANNOTATIONS_STORE], 'readwrite');
    const store = tx.objectStore(ANNOTATIONS_STORE);
    if (hardDelete) {
      store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    } else {
      const req = store.get(id);
      req.onsuccess = () => {
        const item = req.result as Annotation | undefined;
        if (item) {
          const now = Date.now();
          const updated: Annotation = {
            ...item,
            deletedAt: now,
            updatedAt: now,
          };
          store.put(updated);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    }
  });
}

/** Export entire library, progress, and annotations to a single JSON backup. */
export async function exportBackup(): Promise<string> {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([BOOKS_STORE, PROGRESS_STORE, ANNOTATIONS_STORE], 'readonly');
    const booksReq = tx.objectStore(BOOKS_STORE).getAll();
    const progressReq = tx.objectStore(PROGRESS_STORE).getAll();
    const annotationsReq = tx.objectStore(ANNOTATIONS_STORE).getAll();

    let books: StoredBookRecord[] = [];
    let progress: ReadingProgressRecord[] = [];
    let annotations: Annotation[] = [];
    let remaining = 3;

    const checkDone = () => {
      remaining -= 1;
      if (remaining === 0) {
        const payload = {
          version: 2,
          exportedAt: Date.now(),
          books,
          progress,
          annotations,
        };
        resolve(JSON.stringify(payload, null, 2));
      }
    };

    booksReq.onsuccess = () => {
      books = (booksReq.result as StoredBookRecord[]) ?? [];
      checkDone();
    };

    progressReq.onsuccess = () => {
      progress = (progressReq.result as ReadingProgressRecord[]) ?? [];
      checkDone();
    };

    annotationsReq.onsuccess = () => {
      annotations = (annotationsReq.result as Annotation[]) ?? [];
      checkDone();
    };

    tx.onerror = () => reject(tx.error);
  });
}

function isValidBook(b: unknown): b is StoredBookRecord {
  if (!b || typeof b !== 'object') return false;
  const o = b as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    o.id.length > 0 &&
    typeof o.title === 'string' &&
    Array.isArray(o.paragraphs) &&
    typeof o.format === 'string'
  );
}

function isValidProgress(p: unknown): p is ReadingProgressRecord {
  if (!p || typeof p !== 'object') return false;
  const o = p as Record<string, unknown>;
  return (
    typeof o.bookId === 'string' &&
    o.bookId.length > 0 &&
    typeof o.chunkIndex === 'number' &&
    typeof o.wpm === 'number'
  );
}

function isValidAnnotation(a: unknown): a is Annotation {
  if (!a || typeof a !== 'object') return false;
  const o = a as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    typeof o.bookId === 'string' &&
    typeof o.startToken === 'number' &&
    typeof o.endToken === 'number' &&
    typeof o.color === 'string'
  );
}

/** Import a JSON backup into the library. */
export async function importBackup(
  jsonString: string,
): Promise<{ importedBooks: number; importedProgress: number; importedAnnotations?: number }> {
  let parsed: { books?: unknown; progress?: unknown; annotations?: unknown };
  try {
    parsed = JSON.parse(jsonString) as {
      books?: unknown;
      progress?: unknown;
      annotations?: unknown;
    };
  } catch {
    throw new Error('Invalid backup: malformed JSON');
  }

  const books = Array.isArray(parsed.books) ? parsed.books : parsed.books === undefined ? [] : null;
  const progress = Array.isArray(parsed.progress)
    ? parsed.progress
    : parsed.progress === undefined
      ? []
      : null;
  const annotations = Array.isArray(parsed.annotations)
    ? parsed.annotations
    : parsed.annotations === undefined
      ? []
      : null;
  if (books === null || progress === null || annotations === null) {
    throw new Error('Invalid backup: books/progress/annotations must be arrays');
  }

  for (const b of books) {
    if (!isValidBook(b)) throw new Error('Invalid backup: malformed book record');
  }
  for (const p of progress) {
    if (!isValidProgress(p)) throw new Error('Invalid backup: malformed progress record');
  }
  for (const a of annotations) {
    if (!isValidAnnotation(a)) throw new Error('Invalid backup: malformed annotation record');
  }

  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([BOOKS_STORE, PROGRESS_STORE, ANNOTATIONS_STORE], 'readwrite');
    const bookStore = tx.objectStore(BOOKS_STORE);
    const progStore = tx.objectStore(PROGRESS_STORE);
    const annoStore = tx.objectStore(ANNOTATIONS_STORE);

    let bookCount = 0;
    let progCount = 0;
    let annoCount = 0;

    for (const b of books as StoredBookRecord[]) {
      bookStore.put(b);
      bookCount += 1;
    }

    for (const p of progress as ReadingProgressRecord[]) {
      progStore.put(p);
      progCount += 1;
    }

    for (const a of annotations as Annotation[]) {
      annoStore.put(a);
      annoCount += 1;
    }

    tx.oncomplete = () =>
      resolve({
        importedBooks: bookCount,
        importedProgress: progCount,
        importedAnnotations: annoCount,
      });
    tx.onerror = () => reject(tx.error);
  });
}
