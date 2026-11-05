import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  deleteBook,
  exportBackup,
  getBook,
  importBackup,
  listBooks,
  saveBook,
  saveProgress,
  getProgress,
  saveAnnotation,
  getAnnotationsForBook,
  getAllAnnotationsForBookIncludingDeleted,
  deleteAnnotation,
  resetDbForTesting,
  type Annotation,
  type StoredBookRecord,
} from '../src/storage/db';
import type { DocumentBook } from '../src/ingest/types';

describe('SQLite Library Storage', () => {
  beforeEach(() => {
    resetDbForTesting();
  });

  afterEach(() => {
    resetDbForTesting();
  });

  const sampleBook: DocumentBook = {
    id: 'foliate:1234567890abcdef1234567890abcdef',
    title: 'The Art of Speed Reading',
    author: 'Author Name',
    format: 'epub',
    byteSize: 150000,
    virtualLocations: 100,
    chapters: [
      {
        id: 'c1',
        title: 'Chapter 1',
        paragraphs: [{ text: 'Sample paragraph text.', locator: { kind: 'cfi', cfi: '/6/2' } }],
        locator: { kind: 'cfi', cfi: '/6/2' },
      },
    ],
    paragraphs: [{ text: 'Sample paragraph text.', locator: { kind: 'cfi', cfi: '/6/2' } }],
  };

  it('saves and retrieves a book', async () => {
    await saveBook(sampleBook);
    const retrieved = await getBook(sampleBook.id);
    expect(retrieved).not.toBeNull();
    expect(retrieved?.id).toBe(sampleBook.id);
    expect(retrieved?.title).toBe(sampleBook.title);
    expect(retrieved?.paragraphs).toHaveLength(1);
    expect(typeof (retrieved as StoredBookRecord).addedAt).toBe('number');
  });

  it('lists book summaries sorted by lastReadAt', async () => {
    await saveBook(sampleBook);
    const summaries = await listBooks();
    expect(summaries.length).toBeGreaterThan(0);
    expect(summaries[0]?.id).toBe(sampleBook.id);
    expect(summaries[0]?.title).toBe(sampleBook.title);
  });

  it('saves and retrieves reading progress', async () => {
    await saveBook(sampleBook);
    await saveProgress({
      bookId: sampleBook.id,
      chunkIndex: 5,
      tokenIndex: 15,
      locator: { kind: 'cfi', cfi: '/6/2!/4/2' },
      wpm: 350,
      lastReadAt: Date.now(),
    });

    const prog = await getProgress(sampleBook.id);
    expect(prog).not.toBeNull();
    expect(prog?.chunkIndex).toBe(5);
    expect(prog?.tokenIndex).toBe(15);
    expect(prog?.wpm).toBe(350);
  });

  it('exports and imports a full backup', async () => {
    await saveBook(sampleBook);
    await saveProgress({
      bookId: sampleBook.id,
      chunkIndex: 2,
      tokenIndex: 6,
      locator: { kind: 'cfi', cfi: '/6/2' },
      wpm: 320,
      lastReadAt: Date.now(),
    });

    const backupJson = await exportBackup();
    expect(backupJson).toContain('The Art of Speed Reading');

    const result = await importBackup(backupJson);
    expect(result.importedBooks).toBe(1);
    expect(result.importedProgress).toBe(1);
  });

  it('rejects malformed backup entries', async () => {
    await expect(importBackup('{not json')).rejects.toThrow();
    await expect(
      importBackup(JSON.stringify({ books: [{ id: 123 }], progress: [] })),
    ).rejects.toThrow();
    await expect(
      importBackup(JSON.stringify({ books: [], progress: [{ bookId: 'x', chunkIndex: 'bad' }] })),
    ).rejects.toThrow();
  });

  it('deletes a book and its progress', async () => {
    await saveBook(sampleBook);
    await saveProgress({
      bookId: sampleBook.id,
      chunkIndex: 1,
      tokenIndex: 2,
      locator: { kind: 'cfi', cfi: '/6/2' },
      wpm: 300,
      lastReadAt: Date.now(),
    });
    await deleteBook(sampleBook.id);
    const retrieved = await getBook(sampleBook.id);
    expect(retrieved).toBeNull();
    const prog = await getProgress(sampleBook.id);
    expect(prog).toBeNull();
  });

  it('saves, retrieves, updates, and soft-deletes annotations', async () => {
    await saveBook(sampleBook);

    const anno1: Annotation = {
      id: 'anno-1',
      bookId: sampleBook.id,
      startToken: 2,
      endToken: 4,
      locator: { kind: 'cfi', cfi: '/6/2' },
      color: 'yellow',
      note: 'Key insight',
      selectedText: 'paragraph text',
      createdAt: 1000,
      updatedAt: 1000,
    };

    const anno2: Annotation = {
      id: 'anno-2',
      bookId: sampleBook.id,
      startToken: 0,
      endToken: 1,
      locator: { kind: 'cfi', cfi: '/6/2' },
      color: 'green',
      selectedText: 'Sample',
      createdAt: 1001,
      updatedAt: 1001,
    };

    await saveAnnotation(anno1);
    await saveAnnotation(anno2);

    // Active annotations sorted by startToken (anno2 start 0 before anno1 start 2)
    const active = await getAnnotationsForBook(sampleBook.id);
    expect(active).toHaveLength(2);
    expect(active[0]?.id).toBe('anno-2');
    expect(active[1]?.id).toBe('anno-1');
    expect(active[1]?.note).toBe('Key insight');

    // Soft delete anno1
    await deleteAnnotation('anno-1');
    const remainingActive = await getAnnotationsForBook(sampleBook.id);
    expect(remainingActive).toHaveLength(1);
    expect(remainingActive[0]?.id).toBe('anno-2');

    // Including deleted
    const all = await getAllAnnotationsForBookIncludingDeleted(sampleBook.id);
    expect(all).toHaveLength(2);
    const deletedAnno = all.find((a) => a.id === 'anno-1');
    expect(deletedAnno?.deletedAt).toBeDefined();

    // Export includes annotations
    const backupJson = await exportBackup();
    expect(backupJson).toContain('anno-2');
  });

  it('saves annotations on SAMPLE_BOOK after saving SAMPLE_BOOK', async () => {
    const { SAMPLE_BOOK } = await import('../src/data/sample-book');
    await saveBook(SAMPLE_BOOK);
    const anno: Annotation = {
      id: 'anno-sample',
      bookId: SAMPLE_BOOK.id,
      startToken: 0,
      endToken: 1,
      locator: { kind: 'cfi', cfi: '/1/1' },
      color: 'yellow',
      selectedText: 'The Project Gutenberg',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await expect(saveAnnotation(anno)).resolves.not.toThrow();
    const active = await getAnnotationsForBook(SAMPLE_BOOK.id);
    expect(active).toHaveLength(1);
    expect(active[0]?.id).toBe('anno-sample');
  });

  it('rejects annotation on non-existent book due to foreign key constraint', async () => {
    const anno: Annotation = {
      id: 'anno-orphan',
      bookId: 'non-existent-book-id',
      startToken: 0,
      endToken: 1,
      locator: { kind: 'cfi', cfi: '/1/1' },
      color: 'yellow',
      selectedText: 'orphan',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await expect(saveAnnotation(anno)).rejects.toThrow();
  });
});
