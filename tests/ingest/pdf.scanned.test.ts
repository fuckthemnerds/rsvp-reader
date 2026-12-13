// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { describe, expect, it, vi } from "vitest";

vi.mock("pdfjs-dist", () => ({
	OPS: {
		paintImageXObject: 85,
		paintInlineImageXObject: 86,
		paintImageMaskXObject: 87,
	},
	getDocument: () => ({
		promise: Promise.resolve({
			numPages: 1,
			getMetadata: async () => ({
				info: { Title: "Scanned Test", Author: "OCR" },
			}),
			getPage: async () => ({
				getViewport: ({ scale }: { scale: number }) => ({
					width: 612 * scale,
					height: 792 * scale,
				}),
				getTextContent: async () => ({ items: [] }),
				getOperatorList: async () => ({ fnArray: [85] }),
				render: () => ({ promise: Promise.resolve() }),
			}),
		}),
	}),
}));

vi.mock("../../src/ingest/ocr", () => ({
	renderPageToCanvas: vi.fn(async () => ({ width: 2550, height: 3300 })),
	ingestScannedPage: vi.fn(async () => ({
		text: "Header Left1 Left2 Right1 Right2 Footer",
		lines: [
			{ text: "Header", bbox: { x0: 200, y0: 80, x1: 600, y1: 120 } },
			{ text: "Left1", bbox: { x0: 200, y0: 500, x1: 1100, y1: 550 } },
			{ text: "Right1", bbox: { x0: 1400, y0: 500, x1: 2300, y1: 550 } },
			{ text: "Left2", bbox: { x0: 200, y0: 2600, x1: 1100, y1: 2650 } },
			{ text: "Right2", bbox: { x0: 1400, y0: 2600, x1: 2300, y1: 2650 } },
			{ text: "Footer", bbox: { x0: 200, y0: 3200, x1: 600, y1: 3250 } },
		],
	})),
}));

import { ingestPdfSelectable } from "../../src/ingest/pdf";

describe("scanned PDF 300-DPI OCR coordinate scaling", () => {
	it("scales 300-DPI OCR bboxes to 72-DPI page coords, dropping headers/footers and keeping 2-col body", async () => {
		const res = await ingestPdfSelectable(new Uint8Array([1, 2, 3]), "ocr123");
		expect(res.ok).toBe(true);
		if (!res.ok) return;

		const allText = res.book.paragraphs.map((p) => p.text);
		expect(allText.join(" ")).not.toContain("Header");
		expect(allText.join(" ")).not.toContain("Footer");
		expect(allText).toEqual(["Left1", "Left2", "Right1", "Right2"]);
	});
});
