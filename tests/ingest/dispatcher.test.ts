import { describe, expect, it } from 'vitest';
import { ingest } from '../../src/ingest/index';

describe('ingest dispatcher', () => {
  it('returns unsupported-format for unknown mime/ext', async () => {
    const res = await ingest({
      bytes: new Uint8Array([1, 2, 3]),
      md5Hex: 'x',
      mime: 'text/plain',
      filename: 'foo.txt',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.kind).toBe('unsupported-format');
  });

  it('returns io-error when epub loader missing', async () => {
    const res = await ingest({
      bytes: new Uint8Array([]),
      md5Hex: 'x',
      mime: 'application/epub+zip',
      filename: 'book.epub',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.kind).toBe('io-error');
  });

  it('routes pdf by extension', async () => {
    const res = await ingest({
      bytes: new Uint8Array([1, 2, 3]),
      md5Hex: 'x',
      mime: 'application/octet-stream',
      filename: 'doc.pdf',
    });
    // PDF.js will fail on garbage bytes → parse-failed, not unsupported-format
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.kind).not.toBe('unsupported-format');
  });
});
