// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Scanned-PDF OCR fallback.
 *
 * A page is "scanned" when PDF.js extracts fewer than 15 selectable chars AND
 * the page contains an embedded raster image. Such pages are rendered to an
 * offscreen canvas at 300 DPI and fed to a lazy-loaded Tesseract.js WASM
 * worker. Output is passed through the same spatial normalizer as the
 * selectable path. Results are cached per (md5, page) so OCR runs once per
 * scanned PDF.
 */

import type { IngestResult } from "./types";

let tesseractModulePromise: Promise<typeof import("tesseract.js")> | undefined;

function loadTesseract(): Promise<typeof import("tesseract.js")> {
	if (tesseractModulePromise === undefined) {
		tesseractModulePromise = import("tesseract.js");
	}
	return tesseractModulePromise;
}

export interface OcrPageInput {
	readonly canvas: HTMLCanvasElement | OffscreenCanvas;
	readonly language?: string;
}

export interface OcrLine {
	readonly text: string;
	readonly bbox: { x0: number; y0: number; x1: number; y1: number };
}

export interface OcrResult {
	readonly text: string;
	readonly lines: readonly OcrLine[];
}

const cache = new Map<string, OcrResult>();

export function ocrCacheKey(md5Hex: string, pageNumber: number): string {
	return `${md5Hex}:${pageNumber}`;
}

export function getCachedOcr(key: string): OcrResult | undefined {
	return cache.get(key);
}

export async function runOcr(input: OcrPageInput): Promise<OcrResult> {
	const Tesseract = await loadTesseract();
	const worker = await Tesseract.createWorker(input.language ?? "eng");
	try {
		const { data } = await worker.recognize(input.canvas as never);
		const lines: OcrLine[] = (
			(
				data as {
					lines?: {
						text: string;
						bbox: { x0: number; y0: number; x1: number; y1: number };
					}[];
				}
			).lines ?? []
		).map((l) => ({
			text: l.text,
			bbox: { x0: l.bbox.x0, y0: l.bbox.y0, x1: l.bbox.x1, y1: l.bbox.y1 },
		}));
		return { text: data.text, lines };
	} finally {
		await worker.terminate();
	}
}

export async function ingestScannedPage(
	md5Hex: string,
	pageNumber: number,
	canvas: HTMLCanvasElement | OffscreenCanvas,
): Promise<OcrResult> {
	const key = ocrCacheKey(md5Hex, pageNumber);
	const cached = getCachedOcr(key);
	if (cached !== undefined) return cached;
	const result = await runOcr({ canvas });
	cache.set(key, result);
	return result;
}

export async function renderPageToCanvas(
	page: unknown,
	targetDpi: number = 300,
): Promise<HTMLCanvasElement | OffscreenCanvas> {
	const scale = targetDpi / 72;
	const p = page as {
		getViewport: (opts: { scale: number }) => { width: number; height: number };
		render: (params: {
			canvasContext: unknown;
			viewport: { width: number; height: number };
		}) => {
			promise: Promise<void>;
		};
	};
	const viewport = p.getViewport({ scale });
	let canvas: HTMLCanvasElement | OffscreenCanvas;
	if (typeof OffscreenCanvas !== "undefined") {
		canvas = new OffscreenCanvas(
			Math.ceil(viewport.width),
			Math.ceil(viewport.height),
		);
	} else {
		const c = document.createElement("canvas");
		c.width = Math.ceil(viewport.width);
		c.height = Math.ceil(viewport.height);
		canvas = c;
	}
	const ctx = (canvas as { getContext: (t: string) => unknown }).getContext(
		"2d",
	);
	await p.render({ canvasContext: ctx, viewport }).promise;
	return canvas;
}

export type { IngestResult };
