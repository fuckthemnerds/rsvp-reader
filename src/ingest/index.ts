// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Unified ingest dispatcher.
 *
 * Routes a file (by mime/extension) to the EPUB or PDF pipeline and returns a
 * {@link DocumentBook}. Web-clip and direct-text paths plug in here later.
 */

import type { EpubLoader } from "./epub";
import { createFflateEpubLoader, ingestEpub } from "./epub";
import { ingestPdfSelectable } from "./pdf";
import {
	bookIdFromMd5,
	type DocumentBook,
	type IngestError,
	type IngestResult,
	type Paragraph,
	virtualLocationCount,
} from "./types";

export interface IngestInput {
	readonly bytes: Uint8Array;
	readonly md5Hex: string;
	readonly mime: string;
	readonly filename: string;
	readonly epubLoader?: EpubLoader | undefined;
}

export async function ingest(input: IngestInput): Promise<IngestResult> {
	const lower = input.filename.toLowerCase();
	if (lower.endsWith(".epub") || input.mime === "application/epub+zip") {
		if (input.epubLoader === undefined) {
			if (input.bytes.length === 0) {
				return {
					ok: false,
					error: { kind: "io-error", reason: "epub loader not provided" },
				};
			}
			return ingestEpub({
				bytes: input.bytes,
				md5Hex: input.md5Hex,
				loader: createFflateEpubLoader(input.bytes),
			});
		}
		return ingestEpub({
			bytes: input.bytes,
			md5Hex: input.md5Hex,
			loader: input.epubLoader,
		});
	}
	if (lower.endsWith(".pdf") || input.mime === "application/pdf") {
		return ingestPdfSelectable(input.bytes, input.md5Hex);
	}
	if (
		lower.endsWith(".txt") ||
		input.mime === "text/plain" ||
		input.mime.startsWith("text/plain;")
	) {
		const decoded = new TextDecoder("utf-8")
			.decode(input.bytes)
			.replace(/^\uFEFF/, "");
		const segments = decoded
			.split(/\r?\n\s*\r?\n/)
			.map((chunk) => chunk.replace(/\s+/g, " ").trim())
			.filter((text) => text.length > 0);
		const paragraphs: Paragraph[] = segments.map((text, index) => ({
			text,
			locator: {
				kind: "cfi",
				cfi: `epubcfi(/6/2!/4/${(index + 1) * 2}/1:0)`,
			},
		}));
		const firstParagraph = paragraphs[0];
		if (!firstParagraph) {
			return {
				ok: false,
				error: {
					kind: "empty-document",
					reason: "plain text document is empty",
				},
			};
		}
		const title =
			input.filename.replace(/\.txt$/i, "").trim() || "Plain Text Document";
		return {
			ok: true,
			book: {
				id: bookIdFromMd5(input.md5Hex),
				title,
				author: "Unknown",
				chapters: [
					{
						id: "txt-1",
						title,
						paragraphs,
						locator: firstParagraph.locator,
					},
				],
				paragraphs,
				format: "text",
				byteSize: input.bytes.byteLength,
				virtualLocations: virtualLocationCount(input.bytes.byteLength) || 1,
			},
		};
	}
	return { ok: false, error: { kind: "unsupported-format", mime: input.mime } };
}

export { ingestInWorker, terminateIngestWorker } from "./worker-client";
export type { DocumentBook, IngestError, IngestResult };
export { createFflateEpubLoader };
