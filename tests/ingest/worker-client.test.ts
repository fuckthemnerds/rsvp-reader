// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { strToU8, unzipSync, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { terminateIngestWorker } from "../../src/ingest/worker-client";

class MockWorker {
	onmessage: ((e: MessageEvent) => void) | null = null;
	onerror: ((e: ErrorEvent) => void) | null = null;
	postMessage(msg: unknown): void {
		const m = msg as { id: number };
		queueMicrotask(() => {
			const data = {
				id: m.id,
				type: "result",
				result: {
					ok: true,
					book: {
						id: "foliate:x",
						title: "t",
						author: "a",
						chapters: [],
						paragraphs: [{ text: "hi", locator: { kind: "cfi", cfi: "" } }],
						format: "text",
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

function makeTestEpub(): Uint8Array {
	return zipSync(
		{
			mimetype: strToU8("application/epub+zip"),
			"META-INF/container.xml": strToU8(`<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`),
			"content.opf": strToU8(`<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="pub-id">urn:uuid:worker-test</dc:identifier>
    <dc:title>Worker EPUB</dc:title>
    <dc:creator>Test Author</dc:creator>
    <dc:language>en</dc:language>
  </metadata>
  <manifest>
    <item id="c1" href="chapter1.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="c1"/>
  </spine>
</package>`),
			"chapter1.xhtml": strToU8(`<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Ch1</title></head>
<body><p>Hello from worker fallback.</p></body></html>`),
			"padding.bin": new Uint8Array(2000),
		},
		{ level: 0 },
	);
}

describe("worker client", () => {
	beforeEach(() => {
		terminateIngestWorker();
		vi.stubGlobal("Worker", MockWorker);
	});

	afterEach(() => {
		terminateIngestWorker();
		vi.unstubAllGlobals();
	});

	it("resolves with IngestResult from worker message", async () => {
		const { ingestInWorker } = await import("../../src/ingest/worker-client");
		const res = await ingestInWorker({
			bytes: new Uint8Array([]),
			md5Hex: "x",
			mime: "text/plain",
			filename: "x.txt",
		});
		expect(res.ok).toBe(true);
	});

	it("falls back to main-thread EPUB DOM parsing when worker lacks DOMParser", async () => {
		const epubBytes = makeTestEpub();
		const origDOMParser = globalThis.DOMParser;
		const origXMLSerializer = globalThis.XMLSerializer;

		const postMessageSpy = vi.fn();
		vi.stubGlobal("postMessage", postMessageSpy);
		vi.stubGlobal("DOMParser", undefined);
		vi.stubGlobal("XMLSerializer", undefined);

		await import("../../src/ingest/worker");
		const workerOnMessage = globalThis.onmessage as
			| ((e: MessageEvent) => Promise<void>)
			| null;
		expect(workerOnMessage).toBeTypeOf("function");

		await workerOnMessage?.({
			data: {
				id: 42,
				type: "ingest",
				input: {
					bytes: epubBytes,
					md5Hex: "deadbeef",
					mime: "application/epub+zip",
					filename: "book.epub",
				},
			},
		} as MessageEvent);

		expect(postMessageSpy).toHaveBeenCalledTimes(1);
		const posted = postMessageSpy.mock.calls[0]?.[0] as {
			id: number;
			type: string;
			files: Record<string, Uint8Array>;
		};
		expect(posted.id).toBe(42);
		expect(posted.type).toBe("epub-unzipped");
		expect(Object.keys(posted.files)).toContain("content.opf");

		// Restore main-thread DOMParser/XMLSerializer and verify worker-client completes ingestion
		vi.stubGlobal("DOMParser", origDOMParser);
		vi.stubGlobal("XMLSerializer", origXMLSerializer);

		class EpubFallbackMockWorker {
			onmessage: ((e: MessageEvent) => void) | null = null;
			onerror: ((e: ErrorEvent) => void) | null = null;
			postMessage(msg: unknown, transfer?: Transferable[]): void {
				const m = structuredClone(msg, transfer ? { transfer } : {}) as {
					id: number;
					input: { bytes: Uint8Array };
				};
				queueMicrotask(() => {
					this.onmessage?.({
						data: {
							id: m.id,
							type: "epub-unzipped",
							files: unzipSync(m.input.bytes),
						},
					} as MessageEvent);
				});
			}
			terminate(): void {}
		}
		vi.stubGlobal("Worker", EpubFallbackMockWorker);
		terminateIngestWorker();

		const { ingestInWorker } = await import("../../src/ingest/worker-client");
		const res = await ingestInWorker({
			bytes: epubBytes,
			md5Hex: "deadbeef",
			mime: "application/epub+zip",
			filename: "book.epub",
		});
		expect(res.ok).toBe(true);
		if (res.ok) {
			expect(res.book.title).toBe("Worker EPUB");
			expect(res.book.byteSize).toBe(epubBytes.byteLength);
			expect(res.book.virtualLocations).toBe(
				Math.ceil(epubBytes.byteLength / 1500),
			);
			expect(res.book.paragraphs.map((p) => p.text)).toEqual([
				"Hello from worker fallback.",
			]);
		}
	});

	it("resets dead worker on error so subsequent imports spawn a fresh worker", async () => {
		let spawnCount = 0;
		class FlakyOnceWorker {
			onmessage: ((e: MessageEvent) => void) | null = null;
			onerror: ((e: ErrorEvent) => void) | null = null;
			terminated = false;
			constructor() {
				spawnCount += 1;
			}
			postMessage(msg: unknown): void {
				const m = msg as { id: number };
				queueMicrotask(() => {
					if (spawnCount === 1) {
						this.onerror?.({ message: "worker crashed" } as ErrorEvent);
						return;
					}
					this.onmessage?.({
						data: {
							id: m.id,
							type: "result",
							result: {
								ok: true,
								book: {
									id: "foliate:recovered",
									title: "Recovered",
									author: "a",
									chapters: [],
									paragraphs: [
										{ text: "ok", locator: { kind: "cfi", cfi: "" } },
									],
									format: "text",
									byteSize: 2,
									virtualLocations: 1,
								},
							},
						},
					} as MessageEvent);
				});
			}
			terminate(): void {
				this.terminated = true;
			}
		}

		vi.stubGlobal("Worker", FlakyOnceWorker);
		terminateIngestWorker();

		const { ingestInWorker } = await import("../../src/ingest/worker-client");
		const first = await ingestInWorker({
			bytes: new Uint8Array([1, 2]),
			md5Hex: "a",
			mime: "text/plain",
			filename: "a.txt",
		});
		expect(first.ok).toBe(false);

		const second = await ingestInWorker({
			bytes: new Uint8Array([1, 2]),
			md5Hex: "b",
			mime: "text/plain",
			filename: "b.txt",
		});
		expect(second.ok).toBe(true);
		expect(spawnCount).toBe(2);
	});
});
