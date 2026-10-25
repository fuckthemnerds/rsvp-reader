/**
 * Unified ingest dispatcher.
 *
 * Routes a file (by mime/extension) to the EPUB or PDF pipeline and returns a
 * {@link DocumentBook}. Web-clip and direct-text paths plug in here later.
 */

import { ingestEpub, createFflateEpubLoader } from './epub';
import { ingestPdfSelectable } from './pdf';
import type { EpubLoader } from './epub';
import { bookIdFromMd5 } from './types';
import type { DocumentBook, IngestError, IngestResult } from './types';
import type { SourceLocator } from '../engine/types';

export interface IngestInput {
  readonly bytes: Uint8Array;
  readonly md5Hex: string;
  readonly mime: string;
  readonly filename: string;
  readonly epubLoader?: EpubLoader | undefined;
}

export async function ingest(input: IngestInput): Promise<IngestResult> {
  const lower = input.filename.toLowerCase();
  if (lower.endsWith('.epub') || input.mime === 'application/epub+zip') {
    if (input.epubLoader === undefined) {
      if (input.bytes.length === 0) {
        return { ok: false, error: { kind: 'io-error', reason: 'epub loader not provided' } };
      }
      return ingestEpub({
        bytes: input.bytes,
        md5Hex: input.md5Hex,
        loader: createFflateEpubLoader(input.bytes),
      });
    }
    return ingestEpub({ bytes: input.bytes, md5Hex: input.md5Hex, loader: input.epubLoader });
  }
  if (lower.endsWith('.pdf') || input.mime === 'application/pdf') {
    return ingestPdfSelectable(input.bytes, input.md5Hex);
  }
  return { ok: false, error: { kind: 'unsupported-format', mime: input.mime } };
}

export { createFflateEpubLoader };
export { ingestInWorker, terminateIngestWorker } from './worker-client';
export type { DocumentBook, IngestError, IngestResult };
