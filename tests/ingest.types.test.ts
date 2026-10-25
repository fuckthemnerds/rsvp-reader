import { describe, expect, it } from 'vitest';
import {
  bookIdFromMd5,
  virtualLocationCount,
  VIRTUAL_LOCATION_BYTES,
  type DocumentBook,
  type IngestError,
  type IngestResult,
} from '../src/ingest/types';

describe('ingest types contract', () => {
  it('VIRTUAL_LOCATION_BYTES is 1500', () => {
    expect(VIRTUAL_LOCATION_BYTES).toBe(1500);
  });

  it('virtualLocationCount rounds up', () => {
    expect(virtualLocationCount(0)).toBe(0);
    expect(virtualLocationCount(1)).toBe(1);
    expect(virtualLocationCount(1499)).toBe(1);
    expect(virtualLocationCount(1500)).toBe(1);
    expect(virtualLocationCount(1501)).toBe(2);
    expect(virtualLocationCount(3000)).toBe(2);
  });

  it('bookIdFromMd5 prefixes foliate:', () => {
    expect(bookIdFromMd5('abc123')).toBe('foliate:abc123');
  });

  it('IngestError is a discriminated union over kind', () => {
    const errors: IngestError[] = [
      { kind: 'unsupported-format', mime: 'application/x-foo' },
      { kind: 'parse-failed', reason: 'bad xml' },
      { kind: 'drm-protected', reason: 'encrypted' },
      { kind: 'empty-document', reason: 'no text' },
      { kind: 'io-error', reason: 'network' },
    ];
    const kinds = errors.map((e) => e.kind);
    expect(new Set(kinds).size).toBe(5);
  });

  it('IngestResult ok-branch carries a DocumentBook', () => {
    const book: DocumentBook = {
      id: 'foliate:deadbeef',
      title: 'T',
      author: 'A',
      chapters: [],
      paragraphs: [],
      format: 'epub',
      byteSize: 100,
      virtualLocations: 1,
    };
    const result: IngestResult = { ok: true, book };
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.book.id).toBe('foliate:deadbeef');
  });

  it('DocumentBook is JSON-serializable', () => {
    const book: DocumentBook = {
      id: 'foliate:x',
      title: 'T',
      author: 'A',
      chapters: [
        {
          id: 'c1',
          title: 'C',
          paragraphs: [{ text: 'hi', locator: { kind: 'cfi', cfi: 'x' } }],
          locator: { kind: 'cfi', cfi: 'x' },
        },
      ],
      paragraphs: [{ text: 'hi', locator: { kind: 'cfi', cfi: 'x' } }],
      format: 'text',
      byteSize: 2,
      virtualLocations: 1,
    };
    const round = JSON.parse(JSON.stringify(book)) as DocumentBook;
    expect(round.chapters[0]?.paragraphs[0]?.text).toBe('hi');
  });
});
