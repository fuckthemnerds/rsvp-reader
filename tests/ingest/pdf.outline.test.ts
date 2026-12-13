// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { describe, expect, it, vi } from "vitest";

vi.mock("pdfjs-dist", () => ({
	getDocument: () => ({
		promise: Promise.resolve({
			numPages: 3,
			getMetadata: async () => ({ info: {} }),
			getOutline: async () => [
				{
					title: "Intro",
					dest: "intro-dest",
					items: [{ title: "Nested", dest: [{ num: 7, gen: 0 }] }],
				},
				{ title: "  ", dest: [1] },
				{ title: "Direct", dest: [2] },
				{ title: "Out of range", dest: [99] },
			],
			getDestination: async (name: string) =>
				name === "intro-dest" ? [{ num: 5, gen: 0 }] : null,
			getPageIndex: async (ref: { num: number }) => (ref.num === 5 ? 0 : 1),
			getPage: async () => ({
				getViewport: () => ({ width: 500, height: 800 }),
				getTextContent: async () => ({
					items: [
						{
							str: "Some selectable text on this page.",
							transform: [12, 0, 0, 12, 10, 700],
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
}));

import { ingestPdfSelectable } from "../../src/ingest/pdf";

describe("pdf outline extraction", () => {
	it("maps bookmarks to page-anchored chapters with levels", async () => {
		const res = await ingestPdfSelectable(new Uint8Array([1]), "md5outline");
		expect(res.ok).toBe(true);
		if (!res.ok) return;
		expect(
			res.book.chapters.map((c) => [c.title, c.level ?? 0, c.locator]),
		).toEqual([
			["Intro", 0, { kind: "pdf", page: 1, charOffset: 0 }],
			["Nested", 1, { kind: "pdf", page: 2, charOffset: 0 }],
			["Direct", 0, { kind: "pdf", page: 3, charOffset: 0 }],
		]);
		expect(res.book.chapters.every((c) => c.paragraphs.length === 0)).toBe(
			true,
		);
	});
});
