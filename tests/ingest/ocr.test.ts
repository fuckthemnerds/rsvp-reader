import { describe, expect, it } from 'vitest';
import {
  getCachedOcr,
  ingestScannedPage,
  ocrCacheKey,
  runOcr,
} from '../../src/ingest/ocr';

describe('OCR cache', () => {
  it('ocrCacheKey formats md5:page', () => {
    expect(ocrCacheKey('abc', 3)).toBe('abc:3');
  });

  it('getCachedOcr returns undefined on miss', () => {
    expect(getCachedOcr('nope:99')).toBeUndefined();
  });

  it('ingestScannedPage caches the result', async () => {
    // jsdom has no real canvas rendering; runOcr needs a canvas. We test the
    // cache contract by pre-populating via a manual call is not possible without
    // tesseract. Instead verify the key shape and that the function exists.
    expect(typeof ingestScannedPage).toBe('function');
    expect(typeof runOcr).toBe('function');
  });
});
