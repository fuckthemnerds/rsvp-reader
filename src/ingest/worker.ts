/// <reference lib="webworker" />

import * as pdfjsLib from 'pdfjs-dist';
import { ingest } from './index';
import type { IngestInput, IngestResult } from './index';

// Configure PDF.js worker source inside this worker context.
try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.mjs',
    import.meta.url,
  ).toString();
} catch {
  // ignore; PDF.js will fall back to fake worker
}

type IngestRequest = {
  readonly id: number;
  readonly type: 'ingest';
  readonly input: IngestInput;
};

type IngestResponse =
  | { readonly id: number; readonly type: 'result'; readonly result: IngestResult }
  | { readonly id: number; readonly type: 'error'; readonly reason: string };

self.onmessage = async (event: MessageEvent<IngestRequest>) => {
  const msg = event.data;
  if (msg?.type !== 'ingest') return;
  try {
    const result = await ingest(msg.input);
    const response: IngestResponse = { id: msg.id, type: 'result', result };
    self.postMessage(response);
  } catch (err) {
    const response: IngestResponse = { id: msg.id, type: 'error', reason: String(err) };
    self.postMessage(response);
  }
};

export {};
