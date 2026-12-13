// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import type { IngestInput, IngestResult } from "./index";

let worker: Worker | undefined;
let nextId = 1;
const pendingIngest = new Map<
	number,
	{ readonly input: IngestInput; readonly resolve: (r: IngestResult) => void }
>();
const pendingMd5 = new Map<number, (hex: string) => void>();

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
				hex?: string;
			};
			const md5Resolve = pendingMd5.get(msg.id);
			if (md5Resolve !== undefined) {
				pendingMd5.delete(msg.id);
				md5Resolve(
					msg.type === "md5-result" && msg.hex !== undefined ? msg.hex : "",
				);
				return;
			}
			const entry = pendingIngest.get(msg.id);
			if (entry === undefined) return;
			pendingIngest.delete(msg.id);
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
			worker?.terminate();
			worker = undefined;
			for (const entry of pendingIngest.values()) {
				entry.resolve({
					ok: false,
					error: { kind: "io-error", reason: err.message },
				});
			}
			pendingIngest.clear();
			for (const resolve of pendingMd5.values()) {
				resolve("");
			}
			pendingMd5.clear();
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
		pendingIngest.set(id, { input, resolve });
		const workerBytes = input.bytes.slice();
		getWorker().postMessage(
			{ id, type: "ingest", input: { ...input, bytes: workerBytes } },
			[workerBytes.buffer],
		);
	});
}

export async function hashDocumentInWorker(bytes: Uint8Array): Promise<string> {
	if (typeof Worker === "undefined") {
		const { hashDocument } = await import("../utils/md5");
		return hashDocument(bytes);
	}
	return new Promise<string>((resolve) => {
		const id = nextId;
		nextId += 1;
		pendingMd5.set(id, resolve);
		getWorker().postMessage({ id, type: "md5", bytes }, [bytes.buffer]);
	});
}

export function terminateIngestWorker(): void {
	worker?.terminate();
	worker = undefined;
	pendingIngest.clear();
	pendingMd5.clear();
}
