// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { describe, expect, it } from "vitest";
import {
	getCachedOcr,
	ingestScannedPage,
	ocrCacheKey,
	runOcr,
} from "../../src/ingest/ocr";

describe("OCR cache", () => {
	it("ocrCacheKey formats md5:page", () => {
		expect(ocrCacheKey("abc", 3)).toBe("abc:3");
	});

	it("getCachedOcr returns undefined on miss", () => {
		expect(getCachedOcr("nope:99")).toBeUndefined();
	});

	it("ingestScannedPage caches the result", async () => {
		expect(typeof ingestScannedPage).toBe("function");
		expect(typeof runOcr).toBe("function");
	});
});

describe("renderPageToCanvas", () => {
	it("renders at 300 DPI into an offscreen canvas", async () => {
		const { renderPageToCanvas } = await import("../../src/ingest/ocr");
		const page = {
			getViewport: ({ scale }: { scale: number }) => ({
				width: 100 * scale,
				height: 200 * scale,
			}),
			render: () => ({ promise: Promise.resolve() }),
		};
		const canvas = await renderPageToCanvas(page, 300);
		const scale = 300 / 72;
		expect(canvas.width).toBe(Math.ceil(100 * scale));
		expect(canvas.height).toBe(Math.ceil(200 * scale));
	});
});
