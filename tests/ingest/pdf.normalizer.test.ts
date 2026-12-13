// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { describe, expect, it } from "vitest";
import {
	assignColumns,
	dropHeadersFooters,
	groupLines,
	isScannedPage,
	linesToParagraphs,
} from "../../src/ingest/pdf";

describe("pdf spatial normalizer", () => {
	const H = 1000;

	it("dropHeadersFooters removes top 6% and bottom 6%", () => {
		const items = [
			{ text: "header", x: 10, y: 10, width: 50, height: 12, fontSize: 12 },
			{ text: "body", x: 10, y: 500, width: 50, height: 12, fontSize: 12 },
			{ text: "footer", x: 10, y: 990, width: 50, height: 12, fontSize: 12 },
		];
		const out = dropHeadersFooters(items, H);
		expect(out.map((i) => i.text)).toEqual(["body"]);
	});

	it("dropHeadersFooters keeps items exactly on the 6% boundary", () => {
		const items = [
			{ text: "edge-top", x: 10, y: 60, width: 50, height: 12, fontSize: 12 },
			{ text: "edge-bot", x: 10, y: 940, width: 50, height: 12, fontSize: 12 },
		];
		const out = dropHeadersFooters(items, H);
		expect(out.map((i) => i.text)).toEqual(["edge-top", "edge-bot"]);
	});

	it("assignColumns returns 1 column when no large gutter", () => {
		const items = [
			{ text: "a", x: 10, y: 10, width: 50, height: 12, fontSize: 12 },
			{ text: "b", x: 20, y: 20, width: 50, height: 12, fontSize: 12 },
		];
		const res = assignColumns(items, 500);
		expect(res.columns).toBe(1);
		expect(res.items.map((i) => i.text)).toEqual(["a", "b"]);
	});

	it("assignColumns sorts 3 columns left-to-right, top-to-bottom", () => {
		const items = [
			{ text: "C3R1", x: 400, y: 10, width: 50, height: 12, fontSize: 12 },
			{ text: "C1R1", x: 10, y: 10, width: 50, height: 12, fontSize: 12 },
			{ text: "C2R1", x: 200, y: 10, width: 50, height: 12, fontSize: 12 },
			{ text: "C3R2", x: 410, y: 30, width: 50, height: 12, fontSize: 12 },
			{ text: "C1R2", x: 12, y: 30, width: 50, height: 12, fontSize: 12 },
			{ text: "C2R2", x: 205, y: 30, width: 50, height: 12, fontSize: 12 },
		];
		const res = assignColumns(items, 500);
		expect(res.columns).toBe(3);
		expect(res.items.map((i) => i.text)).toEqual([
			"C1R1",
			"C1R2",
			"C2R1",
			"C2R2",
			"C3R1",
			"C3R2",
		]);
	});

	it("assignColumns sorts left column before right on a 2-col page", () => {
		const items = [
			{ text: "R1", x: 400, y: 10, width: 50, height: 12, fontSize: 12 },
			{ text: "L1", x: 10, y: 10, width: 50, height: 12, fontSize: 12 },
			{ text: "R2", x: 410, y: 30, width: 50, height: 12, fontSize: 12 },
			{ text: "L2", x: 12, y: 30, width: 50, height: 12, fontSize: 12 },
		];
		const res = assignColumns(items, 500);
		expect(res.columns).toBe(2);
		expect(res.items.map((i) => i.text)).toEqual(["L1", "L2", "R1", "R2"]);
	});

	it("groupLines merges items on the same y into one line", () => {
		const items = [
			{ text: "Hello", x: 10, y: 10, width: 50, height: 12, fontSize: 12 },
			{ text: "world", x: 70, y: 12, width: 50, height: 12, fontSize: 12 },
			{ text: "Next", x: 10, y: 40, width: 50, height: 12, fontSize: 12 },
		];
		const lines = groupLines(items, 14);
		expect(lines.map((l) => l.text)).toEqual(["Hello world", "Next"]);
	});

	it("linesToParagraphs breaks on vertical gap > 1.5 line heights", () => {
		const lines = [
			{ text: "Line one", y: 10 },
			{ text: "Line two", y: 24 },
			{ text: "Far away", y: 100 },
		];
		const paras = linesToParagraphs(lines, 14);
		expect(paras).toEqual(["Line one Line two", "Far away"]);
	});

	it("linesToParagraphs rejoins line-end hyphens", () => {
		const lines = [{ text: "hyphen- ated word", y: 10 }];
		const paras = linesToParagraphs(lines, 14);
		expect(paras).toEqual(["hyphenated word"]);
	});

	it("linesToParagraphs rejoins word-\\nword into wordword", () => {
		const lines = [{ text: "word- word", y: 10 }];
		const paras = linesToParagraphs(lines, 14);
		expect(paras).toEqual(["wordword"]);
	});

	it("linesToParagraphs preserves spaced hyphens that are not word-final", () => {
		const lines = [{ text: "foo - bar baz", y: 10 }];
		const paras = linesToParagraphs(lines, 14);
		expect(paras).toEqual(["foo - bar baz"]);
	});

	it("assignColumns keeps single-column indented paragraphs as 1 column", () => {
		const items = [
			{
				text: "Paragraph one body line.",
				x: 50,
				y: 100,
				width: 490,
				height: 12,
				fontSize: 12,
			},
			{
				text: "Indented paragraph two start.",
				x: 86,
				y: 130,
				width: 454,
				height: 12,
				fontSize: 12,
			},
		];
		const res = assignColumns(items, 612);
		expect(res.columns).toBe(1);
	});

	it("preserves 2-column and 3-column order through groupLines and linesToParagraphs", () => {
		const twoCol = [
			{ text: "R1", x: 340, y: 100, width: 120, height: 12, fontSize: 12 },
			{ text: "L1", x: 50, y: 100, width: 120, height: 12, fontSize: 12 },
			{ text: "R2", x: 340, y: 116, width: 120, height: 12, fontSize: 12 },
			{ text: "L2", x: 50, y: 116, width: 120, height: 12, fontSize: 12 },
		];
		const twoColAssigned = assignColumns(twoCol, 612);
		expect(twoColAssigned.columns).toBe(2);
		const twoColLines = groupLines(twoColAssigned.items, 14);
		expect(twoColLines.map((l) => l.text)).toEqual(["L1", "L2", "R1", "R2"]);
		expect(linesToParagraphs(twoColLines, 14)).toEqual(["L1 L2", "R1 R2"]);

		const threeCol = [
			{ text: "C3R1", x: 420, y: 100, width: 100, height: 12, fontSize: 12 },
			{ text: "C1R1", x: 40, y: 100, width: 100, height: 12, fontSize: 12 },
			{ text: "C2R1", x: 230, y: 100, width: 100, height: 12, fontSize: 12 },
			{ text: "C3R2", x: 420, y: 116, width: 100, height: 12, fontSize: 12 },
			{ text: "C1R2", x: 40, y: 116, width: 100, height: 12, fontSize: 12 },
			{ text: "C2R2", x: 230, y: 116, width: 100, height: 12, fontSize: 12 },
		];
		const threeColAssigned = assignColumns(threeCol, 612);
		expect(threeColAssigned.columns).toBe(3);
		const threeColLines = groupLines(threeColAssigned.items, 14);
		expect(threeColLines.map((l) => l.text)).toEqual([
			"C1R1",
			"C1R2",
			"C2R1",
			"C2R2",
			"C3R1",
			"C3R2",
		]);
		expect(linesToParagraphs(threeColLines, 14)).toEqual([
			"C1R1 C1R2",
			"C2R1 C2R2",
			"C3R1 C3R2",
		]);
	});

	it("detects narrow ~18pt gutter on a 612pt 2-column page", () => {
		const narrowGutter = [
			{ text: "R1", x: 318, y: 100, width: 240, height: 12, fontSize: 12 },
			{ text: "L1", x: 50, y: 100, width: 250, height: 12, fontSize: 12 },
			{ text: "R2", x: 318, y: 116, width: 240, height: 12, fontSize: 12 },
			{ text: "L2", x: 50, y: 116, width: 250, height: 12, fontSize: 12 },
		];
		const assigned = assignColumns(narrowGutter, 612);
		expect(assigned.columns).toBe(2);
		const lines = groupLines(assigned.items, 14);
		expect(lines.map((l) => l.text)).toEqual(["L1", "L2", "R1", "R2"]);
	});
});

describe("scanned page detector", () => {
	it("flags scanned when raster present and <15 selectable chars", () => {
		expect(isScannedPage(0, true)).toBe(true);
		expect(isScannedPage(14, true)).toBe(true);
		expect(isScannedPage(15, true)).toBe(false);
		expect(isScannedPage(0, false)).toBe(false);
		expect(isScannedPage(100, true)).toBe(false);
	});
});
