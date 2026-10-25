import type { IngestInput, IngestResult } from './index';

let worker: Worker | undefined;
let nextId = 1;
const pending = new Map<number, (r: IngestResult) => void>();

function getWorker(): Worker {
  if (worker === undefined) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent) => {
      const msg = event.data as {
        id: number;
        type: string;
        result?: IngestResult;
        reason?: string;
      };
      const resolve = pending.get(msg.id);
      if (resolve === undefined) return;
      pending.delete(msg.id);
      if (msg.type === 'result' && msg.result !== undefined) {
        resolve(msg.result);
      } else {
        resolve({ ok: false, error: { kind: 'io-error', reason: msg.reason ?? 'worker error' } });
      }
    };
    worker.onerror = (err: ErrorEvent) => {
      for (const resolve of pending.values()) {
        resolve({ ok: false, error: { kind: 'io-error', reason: err.message } });
      }
      pending.clear();
    };
  }
  return worker;
}

export function ingestInWorker(input: IngestInput): Promise<IngestResult> {
  return new Promise<IngestResult>((resolve) => {
    const id = nextId;
    nextId += 1;
    pending.set(id, resolve);
    getWorker().postMessage({ id, type: 'ingest', input });
  });
}

export function terminateIngestWorker(): void {
  worker?.terminate();
  worker = undefined;
  pending.clear();
}
