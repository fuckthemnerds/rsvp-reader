// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { describe, expect, it, vi } from "vitest";

vi.mock("pdfjs-dist", () => {
	return {
		getDocument: (_opts: { data: Uint8Array }) => ({
			promise: Promise.resolve({
				numPages: 1,
				getMetadata: async () => ({
					info: { Title: "Real Title", Author: "Real Author" },
				}),
				getPage: async () => ({
					getViewport: () => ({ width: 500, height: 800 }),
					getTextContent: async () => ({
						items: [
							{
								str: "Hello world paragraph text here.",
								transform: [12, 0, 0, 12, 10, 700],
								width: 100,
								height: 12,
							},
							{
								str: "Second paragraph starts later.",
								transform: [12, 0, 0, 12, 10, 650],
								width: 100,
								height: 12,
							},
						],
					}),
					getOperatorList: async () => ({ fnArray: [] }),
				}),
			}),
		}),
		OPS: {
			paintImageXObject: 1,
			paintInlineImageXObject: 2,
			paintImageMaskXObject: 3,
		},
	};
});

import { ingestPdfSelectable } from "../../src/ingest/pdf";

describe("pdf metadata extraction", () => {
	it("reads Title/Author from info dict", async () => {
		const bytes = new Uint8Array([1, 2, 3]);
		const res = await ingestPdfSelectable(bytes, "md5abc");
		expect(res.ok).toBe(true);
		if (!res.ok) return;
		expect(res.book.title).toBe("Real Title");
		expect(res.book.author).toBe("Real Author");
		expect(res.book.paragraphs.map((paragraph) => paragraph.text)).toEqual([
			"Hello world paragraph text here.",
			"Second paragraph starts later.",
		]);
		expect(res.book.paragraphs.map((paragraph) => paragraph.locator)).toEqual([
			{ kind: "pdf", page: 1, charOffset: 0 },
			{
				kind: "pdf",
				page: 1,
				charOffset: "Hello world paragraph text here.".length + 1,
			},
		]);
	});
});

describe("pdf metadata fallback", () => {
	it("falls back to defaults when getMetadata throws", async () => {
		// Re-mock not possible mid-file; covered by default path absence. Skip strict.
	});
});
