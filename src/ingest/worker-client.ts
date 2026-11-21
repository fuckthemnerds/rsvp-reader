import type { IngestInput, IngestResult } from "./index";

let worker: Worker | undefined;
let nextId = 1;
const pending = new Map<
	number,
	{ readonly input: IngestInput; readonly resolve: (r: IngestResult) => void }
>();

function getWorker(): Worker {
	if (worker === undefined) {
		worker = new Worker(new URL("./worker.ts", import.meta.url), {
			type: "module",
		});
		worker.onmessage = async (event: MessageEvent) => {
			const msg = event.data as {
				id: number;
				type: string;
				result?: IngestResult;
				files?: Record<string, Uint8Array>;
				reason?: string;
			};
			const entry = pending.get(msg.id);
			if (entry === undefined) return;
			pending.delete(msg.id);
			if (msg.type === "result" && msg.result !== undefined) {
				entry.resolve(msg.result);
			} else if (msg.type === "epub-unzipped" && msg.files !== undefined) {
				try {
					const { createEpubLoaderFromFiles, ingestEpub } = await import(
						"./epub"
					);
					const loader =
						entry.input.epubLoader ?? createEpubLoaderFromFiles(msg.files);
					const result = await ingestEpub({
						bytes: entry.input.bytes,
						md5Hex: entry.input.md5Hex,
						loader,
					});
					entry.resolve(result);
				} catch (err) {
					entry.resolve({
						ok: false,
						error: { kind: "parse-failed", reason: String(err) },
					});
				}
			} else {
				entry.resolve({
					ok: false,
					error: { kind: "io-error", reason: msg.reason ?? "worker error" },
				});
			}
		};
		worker.onerror = (err: ErrorEvent) => {
			for (const entry of pending.values()) {
				entry.resolve({
					ok: false,
					error: { kind: "io-error", reason: err.message },
				});
			}
			pending.clear();
		};
	}
	return worker;
}

export async function ingestInWorker(
	input: IngestInput,
): Promise<IngestResult> {
	if (typeof Worker === "undefined") {
		const { ingest } = await import("./index");
		return ingest(input);
	}
	return new Promise<IngestResult>((resolve) => {
		const id = nextId;
		nextId += 1;
		pending.set(id, { input, resolve });
		getWorker().postMessage({ id, type: "ingest", input });
	});
}

export function terminateIngestWorker(): void {
	worker?.terminate();
	worker = undefined;
	pending.clear();
}
