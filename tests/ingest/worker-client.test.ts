import { describe, expect, it, vi, beforeEach } from 'vitest';

class MockWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  postMessage(msg: unknown): void {
    const m = msg as { id: number };
    queueMicrotask(() => {
      const data = {
        id: m.id,
        type: 'result',
        result: {
          ok: true,
          book: {
            id: 'foliate:x',
            title: 't',
            author: 'a',
            chapters: [],
            paragraphs: [{ text: 'hi', locator: { kind: 'cfi', cfi: '' } }],
            format: 'text',
            byteSize: 0,
            virtualLocations: 1,
          },
        },
      };
      this.onmessage?.({ data } as MessageEvent);
    });
  }
  terminate(): void {}
}

describe('worker client', () => {
  beforeEach(() => {
    vi.stubGlobal('Worker', MockWorker);
  });

  it('resolves with IngestResult from worker message', async () => {
    const { ingestInWorker } = await import('../../src/ingest/worker-client');
    const res = await ingestInWorker({
      bytes: new Uint8Array([]),
      md5Hex: 'x',
      mime: 'text/plain',
      filename: 'x.txt',
    });
    expect(res.ok).toBe(true);
  });
});
