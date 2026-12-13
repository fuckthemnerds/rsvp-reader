// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * PDF ingestion — selectable text path (default) + scanned-page OCR fallback.
 *
 * Selectable path: PDF.js extracts text items with 2D coords + font size. A
 * spatial normalizer then:
 *   - drops repeating headers/footers/page numbers in the top 6% or bottom 6%
 *     of the page box;
 *   - detects vertical whitespace gutters on 2/3-column pages and sorts
 *     top-to-bottom down the left column before the right;
 *   - rejoins line-end hyphen splits;
 *   - inserts paragraph breaks on vertical line spacing.
 *
 * Scanned fallback: if a page has a raster image and < 15 selectable chars,
 * render to an offscreen canvas at 300 DPI, feed a lazy Tesseract.js WASM
 * worker, run the output through the SAME normalizer, cache so OCR runs once
 * per scanned PDF.
 */

import * as pdfjsLib from "pdfjs-dist";
import type { SourceLocator } from "../engine/types";
import { ingestScannedPage, renderPageToCanvas } from "./ocr";
import type { Chapter, DocumentBook, IngestResult, Paragraph } from "./types";

interface PdfOutlineNode {
	readonly title?: unknown;
	readonly dest?: unknown;
	readonly items?: unknown;
}

/** Best-effort PDF bookmarks -> chapters (page-anchored, no paragraph copies). */
export async function extractPdfOutlineChapters(
	doc: pdfjsLib.PDFDocumentProxy,
): Promise<Chapter[]> {
	const out: Chapter[] = [];
	try {
		if (typeof doc.getOutline !== "function") return [];
		const outline: unknown = await doc.getOutline();
		if (!Array.isArray(outline) || outline.length === 0) return [];

		const walk = async (nodes: readonly PdfOutlineNode[], level: number) => {
			for (const item of nodes) {
				const title = typeof item.title === "string" ? item.title.trim() : "";
				if (title.length > 0) {
					let dest: unknown = item.dest;
					if (
						typeof dest === "string" &&
						typeof doc.getDestination === "function"
					) {
						dest = await doc.getDestination(dest);
					}
					let pageNum: number | undefined;
					if (Array.isArray(dest) && dest.length > 0) {
						const head: unknown = dest[0];
						if (typeof head === "number") pageNum = head + 1;
						else if (
							head !== null &&
							typeof head === "object" &&
							typeof doc.getPageIndex === "function"
						) {
							pageNum = (await doc.getPageIndex(head as never)) + 1;
						}
					}
					if (
						pageNum !== undefined &&
						Number.isInteger(pageNum) &&
						pageNum >= 1 &&
						pageNum <= doc.numPages
					) {
						out.push({
							id: `pdf-toc-${out.length}`,
							title,
							paragraphs: [],
							locator: { kind: "pdf", page: pageNum, charOffset: 0 },
							...(level > 0 ? { level } : {}),
						});
					}
				}
				if (Array.isArray(item.items)) {
					await walk(item.items as PdfOutlineNode[], level + 1);
				}
			}
		};
		await walk(outline as PdfOutlineNode[], 0);
	} catch {
		return out;
	}
	return out;
}

export interface PdfTextItem {
	readonly text: string;
	/** Character offset in the page's extracted text content. */
	readonly charOffset?: number;
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
	readonly fontSize: number;
	readonly column?: number;
}

export interface PdfPageGeometry {
	readonly width: number;
	readonly height: number;
}

export interface NormalizedLine {
	readonly text: string;
	readonly charOffset?: number;
	readonly y: number;
	readonly column: number;
}

/** Drop items in the top 6% or bottom 6% of the page box. */
export function dropHeadersFooters(
	items: readonly PdfTextItem[],
	pageHeight: number,
): PdfTextItem[] {
	const topCut = pageHeight * 0.06;
	const bottomCut = pageHeight * 0.94;
	return items.filter((it) => it.y >= topCut && it.y <= bottomCut);
}

/** Detect column gutters using merged horizontal spans and assign each item a column index (up to 3 columns). */
export function assignColumns(
	items: readonly PdfTextItem[],
	pageWidth: number,
): { items: PdfTextItem[]; columns: number; columnGroups: PdfTextItem[][] } {
	if (items.length === 0) return { items: [], columns: 1, columnGroups: [] };
	const threshold = pageWidth * 0.01;

	const intervals = items
		.map((it) => {
			const spanWidth =
				it.width > 0 ? it.width : Math.max(it.fontSize * 0.5, 1);
			return { x0: it.x, x1: it.x + spanWidth };
		})
		.sort((a, b) => a.x0 - b.x0);

	const merged: { x0: number; x1: number }[] = [];
	for (const iv of intervals) {
		const last = merged[merged.length - 1];
		if (last === undefined || iv.x0 - last.x1 > threshold) {
			merged.push({ x0: iv.x0, x1: iv.x1 });
		} else if (iv.x1 > last.x1) {
			last.x1 = iv.x1;
		}
	}

	if (merged.length <= 1) {
		const singleGroup = items.map((it) => ({ ...it, column: 0 }));
		return { items: singleGroup, columns: 1, columnGroups: [singleGroup] };
	}

	const candidateGaps: { mid: number; gap: number }[] = [];
	for (let i = 1; i < merged.length; i += 1) {
		const prev = merged[i - 1];
		const curr = merged[i];
		if (prev === undefined || curr === undefined) continue;
		candidateGaps.push({
			mid: (prev.x1 + curr.x0) / 2,
			gap: curr.x0 - prev.x1,
		});
	}

	const boundaries = (
		candidateGaps.length > 2
			? candidateGaps.toSorted((a, b) => b.gap - a.gap).slice(0, 2)
			: candidateGaps
	)
		.map((g) => g.mid)
		.sort((a, b) => a - b);

	const columns = boundaries.length + 1;
	const groups: PdfTextItem[][] = Array.from({ length: columns }, () => []);
	for (const it of items) {
		let col = 0;
		for (const b of boundaries) {
			if (it.x >= b) col += 1;
			else break;
		}
		groups[col]?.push({ ...it, column: col });
	}
	const sortedGroups = groups.map((g) =>
		g.toSorted((a, b) => a.y - b.y || a.x - b.x),
	);
	return {
		items: sortedGroups.flat(),
		columns,
		columnGroups: sortedGroups,
	};
}

/** Rejoin line-end hyphen splits within a list of text fragments. */
export function rejoinHyphens(fragments: readonly string[]): string[] {
	const out: string[] = [];
	let pending = "";
	for (const frag of fragments) {
		if (pending.length > 0) {
			if (frag.startsWith("-") === false && pending.endsWith("-")) {
				out.push(pending.slice(0, -1) + frag);
				pending = "";
				continue;
			}
			out.push(pending);
			pending = "";
		}
		pending = frag;
	}
	if (pending.length > 0) out.push(pending);
	return out;
}

export function isScannedPage(
	selectableCharCount: number,
	hasRasterImage: boolean,
): boolean {
	return hasRasterImage && selectableCharCount < 15;
}

export async function ingestPdfSelectable(
	data: Uint8Array,
	md5Hex: string,
): Promise<IngestResult> {
	let doc: pdfjsLib.PDFDocumentProxy;
	try {
		const loadingTask = pdfjsLib.getDocument({ data });
		doc = await loadingTask.promise;
	} catch (err) {
		return { ok: false, error: { kind: "parse-failed", reason: String(err) } };
	}

	// Extract real metadata from the PDF info dict (best-effort).
	let title = "PDF Document";
	let author = "Unknown";
	try {
		const meta = await doc.getMetadata();
		const info = (
			meta as { info?: { Title?: string; Author?: string } } | undefined
		)?.info;
		if (info?.Title && String(info.Title).trim().length > 0)
			title = String(info.Title).trim();
		if (info?.Author && String(info.Author).trim().length > 0)
			author = String(info.Author).trim();
	} catch {
		// keep defaults
	}

	const paragraphs: Paragraph[] = [];
	try {
		for (let pageNum = 1; pageNum <= doc.numPages; pageNum += 1) {
			const page = await doc.getPage(pageNum);
			const viewport = page.getViewport({ scale: 1 });
			const content = await page.getTextContent();
			let sourceCharOffset = 0;
			const items: PdfTextItem[] = content.items.flatMap((item) => {
				if (!("str" in item) || typeof item.str !== "string") return [];
				const charOffset = sourceCharOffset;
				sourceCharOffset += item.str.length + 1;
				return [
					{
						text: item.str,
						charOffset,
						x: item.transform[4] ?? 0,
						y: viewport.height - (item.transform[5] ?? 0),
						width: item.width ?? 0,
						height: item.height ?? item.transform[0] ?? 12,
						fontSize: Math.abs(item.transform[0] ?? 12),
					},
				];
			});

			const totalChars = items.reduce(
				(acc, it) => acc + it.text.trim().length,
				0,
			);
			let pageParagraphs: LocatedParagraph[] = [];

			if (totalChars < 15) {
				let hasImage = false;
				try {
					const ops = await page.getOperatorList();
					hasImage = ops.fnArray.some(
						(fn) =>
							fn === pdfjsLib.OPS.paintImageXObject ||
							fn === pdfjsLib.OPS.paintInlineImageXObject ||
							fn === pdfjsLib.OPS.paintImageMaskXObject,
					);
				} catch {
					// ignore operator list errors in test stubs
				}

				if (isScannedPage(totalChars, hasImage)) {
					try {
						const OCR_DPI = 300;
						const PDF_BASE_DPI = 72;
						const ocrToPageScale = PDF_BASE_DPI / OCR_DPI;
						const canvas = await renderPageToCanvas(page, OCR_DPI);
						const ocrResult = await ingestScannedPage(md5Hex, pageNum, canvas);
						if (ocrResult.text.trim().length > 0) {
							let ocrCharOffset = 0;
							const ocrItems: PdfTextItem[] = ocrResult.lines.map((l) => {
								const boxW = Math.max(0, l.bbox.x1 - l.bbox.x0);
								const boxH = Math.max(0, l.bbox.y1 - l.bbox.y0);
								const charOffset = ocrCharOffset;
								ocrCharOffset += l.text.length + 1;
								return {
									text: l.text,
									charOffset,
									x: l.bbox.x0 * ocrToPageScale,
									y: l.bbox.y0 * ocrToPageScale,
									width: boxW * ocrToPageScale,
									height: boxH * ocrToPageScale,
									fontSize: Math.max(6, boxH * ocrToPageScale),
								};
							});
							const ocrFiltered = dropHeadersFooters(ocrItems, viewport.height);
							const { items: ocrOrdered } = assignColumns(
								ocrFiltered,
								viewport.width,
							);
							const lineHeight = medianFontSize(ocrOrdered) * 1.2 || 14;
							const lines = groupLines(ocrOrdered, lineHeight);
							pageParagraphs = linesToLocatedParagraphs(lines, lineHeight);
						}
					} catch {
						// fallback to selectable text
					}
				}
			}

			if (pageParagraphs.length === 0) {
				const filtered = dropHeadersFooters(items, viewport.height);
				const { items: ordered } = assignColumns(filtered, viewport.width);
				const lineHeight = medianFontSize(ordered) * 1.2 || 14;
				const lines = groupLines(ordered, lineHeight);
				pageParagraphs = linesToLocatedParagraphs(lines, lineHeight);
			}

			for (const paragraph of pageParagraphs) {
				if (paragraph.text.trim().length === 0) continue;
				const locator: SourceLocator = {
					kind: "pdf",
					page: pageNum,
					charOffset: paragraph.charOffset,
				};
				paragraphs.push({ text: paragraph.text, locator });
			}
		}
	} catch (err) {
		return { ok: false, error: { kind: "io-error", reason: String(err) } };
	}

	if (paragraphs.length === 0) {
		return {
			ok: false,
			error: { kind: "empty-document", reason: "no selectable text" },
		};
	}

	const byteSize = data.byteLength;
	const outlineChapters = await extractPdfOutlineChapters(doc);
	const book: DocumentBook = {
		id: `foliate:${md5Hex}`,
		title,
		author,
		chapters:
			outlineChapters.length > 0
				? outlineChapters
				: [
						{
							id: "pdf",
							title,
							paragraphs,
							locator: { kind: "pdf", page: 1, charOffset: 0 },
						},
					],
		paragraphs,
		format: "pdf",
		byteSize,
		virtualLocations: Math.ceil(byteSize / 1500) || 1,
	};
	return { ok: true, book };
}

function medianFontSize(items: readonly PdfTextItem[]): number {
	if (items.length === 0) return 12;
	const sizes = [...items].map((i) => i.fontSize).sort((a, b) => a - b);
	return sizes[Math.floor(sizes.length / 2)] ?? 12;
}

interface Line {
	text: string;
	y: number;
	readonly charOffset?: number;
	readonly column?: number;
}

interface LocatedParagraph {
	readonly text: string;
	readonly charOffset: number;
}

function mergeBucketLines(
	sorted: readonly PdfTextItem[],
	lineHeight: number,
	column?: number,
): Line[] {
	const lines: Line[] = [];
	let current = "";
	let currentY = 0;
	let currentCharOffset: number | undefined;
	let haveLine = false;
	for (const it of sorted) {
		if (!haveLine) {
			current = it.text;
			currentY = it.y;
			currentCharOffset = it.charOffset;
			haveLine = true;
			continue;
		}
		if (Math.abs(it.y - currentY) > lineHeight * 0.5) {
			lines.push(makeLine(current.trim(), currentY, currentCharOffset, column));
			current = it.text;
			currentY = it.y;
			currentCharOffset = it.charOffset;
		} else {
			current += (current.endsWith(" ") ? "" : " ") + it.text;
			if (it.charOffset !== undefined) {
				currentCharOffset =
					currentCharOffset === undefined
						? it.charOffset
						: Math.min(currentCharOffset, it.charOffset);
			}
		}
	}
	if (haveLine && current.trim().length > 0) {
		lines.push(makeLine(current.trim(), currentY, currentCharOffset, column));
	}
	return lines;
}

function makeLine(
	text: string,
	y: number,
	charOffset: number | undefined,
	column: number | undefined,
): Line {
	return {
		text,
		y,
		...(charOffset !== undefined ? { charOffset } : {}),
		...(column !== undefined ? { column } : {}),
	};
}

export function groupLines(
	items: readonly PdfTextItem[],
	lineHeight: number,
): Line[] {
	const hasColumns = items.some((it) => it.column !== undefined);
	if (!hasColumns) {
		const sorted = items.toSorted((a, b) => a.y - b.y || a.x - b.x);
		return mergeBucketLines(sorted, lineHeight);
	}
	const buckets = new Map<number, PdfTextItem[]>();
	for (const it of items) {
		const col = it.column ?? 0;
		const bucket = buckets.get(col);
		if (bucket) bucket.push(it);
		else buckets.set(col, [it]);
	}
	const cols = [...buckets.keys()].sort((a, b) => a - b);
	const lines: Line[] = [];
	for (const col of cols) {
		const bucket = buckets.get(col);
		if (!bucket) continue;
		const sorted = bucket.toSorted((a, b) => a.y - b.y || a.x - b.x);
		lines.push(...mergeBucketLines(sorted, lineHeight, col));
	}
	return lines;
}

export function linesToParagraphs(
	lines: readonly Line[],
	lineHeight: number,
): string[] {
	return linesToLocatedParagraphs(lines, lineHeight).map(
		(paragraph) => paragraph.text,
	);
}

function linesToLocatedParagraphs(
	lines: readonly Line[],
	lineHeight: number,
): LocatedParagraph[] {
	const paragraphs: string[] = [];
	const offsets: number[] = [];
	let current = "";
	let currentCharOffset: number | undefined;
	let fallbackOffset = 0;
	let prevY = lines[0]?.y ?? 0;
	let prevCol = lines[0]?.column;
	for (let i = 0; i < lines.length; i += 1) {
		const line = lines[i];
		if (line === undefined) continue;
		const lineOffset = line.charOffset ?? fallbackOffset;
		fallbackOffset = Math.max(
			fallbackOffset,
			lineOffset + line.text.length + 1,
		);
		const colChanged =
			line.column !== undefined &&
			prevCol !== undefined &&
			line.column !== prevCol;
		if (
			i > 0 &&
			(line.y - prevY > lineHeight * 1.5 || colChanged) &&
			current.length > 0
		) {
			paragraphs.push(current.trim());
			offsets.push(currentCharOffset ?? 0);
			current = line.text;
			currentCharOffset = lineOffset;
		} else {
			current += (current.length > 0 ? " " : "") + line.text;
			if (currentCharOffset === undefined) currentCharOffset = lineOffset;
		}
		prevY = line.y;
		prevCol = line.column;
	}
	if (current.trim().length > 0) {
		paragraphs.push(current.trim());
		offsets.push(currentCharOffset ?? 0);
	}
	// Rejoin hyphenated line breaks: drop the hyphen + following whitespace only
	// when the hyphen terminates a word (word boundary), so spaced hyphens
	// (e.g. "foo - bar") are preserved.
	return paragraphs.map((text, index) => ({
		text: text.replace(/(\w)-\s+/g, "$1"),
		charOffset: offsets[index] ?? 0,
	}));
}
