/// <reference lib="webworker" />
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

import * as pdfjsLib from "pdfjs-dist";
import { hashDocument } from "../utils/md5";
import { unzipEpubSafe } from "./epub";
import type { IngestInput, IngestResult } from "./index";
import { ingest } from "./index";

// Configure PDF.js worker source inside this worker context.
try {
	pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
		"pdfjs-dist/build/pdf.worker.mjs",
		import.meta.url,
	).toString();
} catch {
	// ignore; PDF.js will fall back to fake worker
}

type IngestRequest = {
	readonly id: number;
	readonly type: "ingest";
	readonly input: IngestInput;
};

type Md5Request = {
	readonly id: number;
	readonly type: "md5";
	readonly bytes: Uint8Array;
};

type IngestResponse =
	| {
			readonly id: number;
			readonly type: "result";
			readonly result: IngestResult;
	  }
	| {
			readonly id: number;
			readonly type: "epub-unzipped";
			readonly files: Record<string, Uint8Array>;
	  }
	| { readonly id: number; readonly type: "error"; readonly reason: string };

function isEpubInput(input: IngestInput): boolean {
	const lower = input.filename.toLowerCase();
	return lower.endsWith(".epub") || input.mime === "application/epub+zip";
}

self.onmessage = async (event: MessageEvent<IngestRequest | Md5Request>) => {
	const msg = event.data;
	if (msg?.type === "md5") {
		const hex = hashDocument(msg.bytes);
		self.postMessage({ id: msg.id, type: "md5-result", hex });
		return;
	}
	if (msg?.type !== "ingest") return;
	try {
		if (
			isEpubInput(msg.input) &&
			(typeof DOMParser === "undefined" || typeof XMLSerializer === "undefined")
		) {
			try {
				const files = unzipEpubSafe(msg.input.bytes);
				const response: IngestResponse = {
					id: msg.id,
					type: "epub-unzipped",
					files,
				};
				self.postMessage(response);
			} catch (err) {
				const response: IngestResponse = {
					id: msg.id,
					type: "result",
					result: {
						ok: false,
						error: { kind: "parse-failed", reason: String(err) },
					},
				};
				self.postMessage(response);
			}
			return;
		}
		const result = await ingest(msg.input);
		const response: IngestResponse = { id: msg.id, type: "result", result };
		self.postMessage(response);
	} catch (err) {
		const response: IngestResponse = {
			id: msg.id,
			type: "error",
			reason: String(err),
		};
		self.postMessage(response);
	}
};
