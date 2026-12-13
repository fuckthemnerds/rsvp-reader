// @vitest-environment jsdom
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

import { describe, expect, it, vi } from "vitest";
import { tokenizeParagraphs } from "../../src/engine/tokenize";
import type { SourceLocator } from "../../src/engine/types";
import type { Chapter, Paragraph } from "../../src/ingest/types";
import { buildTocEntries, createTocPanel } from "../../src/ui/toc-panel";

const cfi = (n: number): SourceLocator => ({ kind: "cfi", cfi: `c${n}` });

describe("toc panel", () => {
	const paragraphs: Paragraph[] = [
		{ text: "one two three", locator: cfi(1) },
		{ text: "four five six", locator: cfi(2) },
		{ text: "seven eight nine", locator: cfi(3) },
	];
	const chapters: Chapter[] = paragraphs.map((p, i) => ({
		id: `ch${i}`,
		title: `Chapter ${i + 1}`,
		paragraphs: [p],
		locator: p.locator,
	}));
	const tokens = tokenizeParagraphs(paragraphs);

	it("maps EPUB chapters, highlights active and jumps", () => {
		const onJump = vi.fn();
		const panel = createTocPanel(document, { onJump });
		panel.update({ chapters, paragraphs, tokens, currentTokenIndex: 4 });
		const items =
			panel.element.querySelectorAll<HTMLButtonElement>(".rsvp-toc-item");
		expect(items.length).toBe(3);
		expect(items[1]?.classList.contains("is-active")).toBe(true);
		expect(items[0]?.classList.contains("is-active")).toBe(false);
		items[2]?.click();
		expect(onJump).toHaveBeenCalledWith(6);
		panel.setCurrentTokenIndex(7);
		expect(items[2]?.classList.contains("is-active")).toBe(true);
	});

	it("shows PDF outline levels and page labels", () => {
		const pdfParas: Paragraph[] = [1, 2, 3].map((page) => ({
			text: `text on page ${page}`,
			locator: { kind: "pdf", page, charOffset: 0 },
		}));
		const toks = tokenizeParagraphs(pdfParas);
		const entries = buildTocEntries(
			[
				{
					id: "a",
					title: "Intro",
					paragraphs: [],
					locator: { kind: "pdf", page: 1, charOffset: 0 },
				},
				{
					id: "b",
					title: "Nested",
					paragraphs: [],
					locator: { kind: "pdf", page: 3, charOffset: 0 },
					level: 1,
				},
			],
			pdfParas,
			toks,
		);
		expect(entries.map((e) => [e.title, e.meta, e.level])).toEqual([
			["Intro", "p. 1", 0],
			["Nested", "p. 3", 1],
		]);
		expect(entries[1]?.tokenIndex).toBe(8);
	});

	it("omits per-page fallback rows for bookmark-less PDFs and provides go-to-page jump", () => {
		const pdfParas: Paragraph[] = [1, 2, 3].map((page) => ({
			text: `Body text on page ${page}`,
			locator: { kind: "pdf", page, charOffset: 0 },
		}));
		const toks = tokenizeParagraphs(pdfParas);
		const singleChapter: Chapter[] = [
			{
				id: "pdf",
				title: "Doc",
				paragraphs: pdfParas,
				locator: { kind: "pdf", page: 1, charOffset: 0 },
			},
		];

		expect(buildTocEntries(singleChapter, pdfParas, toks)).toEqual([]);

		const onJump = vi.fn();
		const panel = createTocPanel(document, { onJump });
		panel.update({
			chapters: singleChapter,
			paragraphs: pdfParas,
			tokens: toks,
			currentTokenIndex: 0,
		});

		expect(panel.element.querySelectorAll(".rsvp-toc-item").length).toBe(0);
		const jumpBar = panel.element.querySelector<HTMLElement>(
			".rsvp-toc-page-jump",
		);
		expect(jumpBar?.style.display).toBe("");
		expect(
			panel.element.querySelector(".rsvp-toc-page-total")?.textContent,
		).toBe("/ 3");

		const input = panel.element.querySelector<HTMLInputElement>(
			".rsvp-toc-page-input",
		);
		const goBtn =
			panel.element.querySelector<HTMLButtonElement>(".rsvp-toc-page-go");
		if (input) input.value = "2";
		goBtn?.click();
		expect(onJump).toHaveBeenLastCalledWith(5);

		if (input) {
			input.value = "3";
			input.dispatchEvent(
				new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
			);
		}
		expect(onJump).toHaveBeenLastCalledWith(10);
	});

	it("detects chapter headings in bookmark-less PDFs while skipping printed TOC pages and headers", () => {
		const pdfParas: Paragraph[] = [
			{ text: "Spis treści", locator: { kind: "pdf", page: 5, charOffset: 0 } },
			{
				text: "ROZDZIAŁ I. Zagadnienia wstępne",
				locator: { kind: "pdf", page: 5, charOffset: 20 },
			},
			{
				text: "ROZDZIAŁ II. Znak i język",
				locator: { kind: "pdf", page: 5, charOffset: 60 },
			},
			{
				text: "Rozdział I Zagadnienia wstępne",
				locator: { kind: "pdf", page: 9, charOffset: 0 },
			},
			{
				text: "Body text of chapter one.",
				locator: { kind: "pdf", page: 9, charOffset: 40 },
			},
			{
				text: "Rozdział II",
				locator: { kind: "pdf", page: 22, charOffset: 0 },
			},
			{
				text: "Znak i język",
				locator: { kind: "pdf", page: 22, charOffset: 12 },
			},
			{
				text: "Rozdział II 23",
				locator: { kind: "pdf", page: 23, charOffset: 0 },
			},
		];
		const entries = buildTocEntries(
			[
				{
					id: "pdf",
					title: "Doc",
					paragraphs: pdfParas,
					locator: { kind: "pdf", page: 1, charOffset: 0 },
				},
			],
			pdfParas,
			tokenizeParagraphs(pdfParas),
		);
		expect(entries.map((e) => [e.title, e.meta])).toEqual([
			["Rozdział I Zagadnienia wstępne", "p. 9"],
			["Rozdział II — Znak i język", "p. 22"],
		]);
	});

	it("preserves bare Arabic-numbered chapters while skipping trailing page-number headers", () => {
		const pdfParas: Paragraph[] = [
			{ text: "Rozdział 1", locator: { kind: "pdf", page: 49, charOffset: 0 } },
			{
				text: "Historia i tradycja",
				locator: { kind: "pdf", page: 49, charOffset: 11 },
			},
			{
				text: "Rozdział 1 50",
				locator: { kind: "pdf", page: 50, charOffset: 0 },
			},
			{
				text: "Rozdział 2",
				locator: { kind: "pdf", page: 203, charOffset: 0 },
			},
			{
				text: "Kształtowanie praw",
				locator: { kind: "pdf", page: 203, charOffset: 11 },
			},
		];
		const entries = buildTocEntries(
			[
				{
					id: "pdf",
					title: "Doc",
					paragraphs: pdfParas,
					locator: { kind: "pdf", page: 1, charOffset: 0 },
				},
			],
			pdfParas,
			tokenizeParagraphs(pdfParas),
		);
		expect(entries.map((e) => [e.title, e.meta])).toEqual([
			["Rozdział 1 — Historia i tradycja", "p. 49"],
			["Rozdział 2 — Kształtowanie praw", "p. 203"],
		]);
	});

	it("detects numbered sub-chapters and provides a Sioyek-style collapsible tree with search", () => {
		const pdfParas: Paragraph[] = [
			{ text: "Spis treści", locator: { kind: "pdf", page: 5, charOffset: 0 } },
			{
				text: "1.1. Wiadomości wstępne 49 1.1.1. Unikalność 49 1.2. Republika 59",
				locator: { kind: "pdf", page: 6, charOffset: 0 },
			},
			{ text: "Rozdział 1", locator: { kind: "pdf", page: 49, charOffset: 0 } },
			{ text: "Historia", locator: { kind: "pdf", page: 49, charOffset: 11 } },
			{
				text: "1.1. Wiadomości wstępne",
				locator: { kind: "pdf", page: 49, charOffset: 20 },
			},
			{
				text: "1.1.1. Unikalność prawa",
				locator: { kind: "pdf", page: 49, charOffset: 45 },
			},
			{
				text: "1.2.1.1. Magistratura",
				locator: { kind: "pdf", page: 62, charOffset: 0 },
			},
			{
				text: "Rozdział 2",
				locator: { kind: "pdf", page: 203, charOffset: 0 },
			},
			{
				text: "Kształtowanie praw",
				locator: { kind: "pdf", page: 203, charOffset: 11 },
			},
		];
		const toks = tokenizeParagraphs(pdfParas);
		const onJump = vi.fn();
		const panel = createTocPanel(document, { onJump });
		// Current token inside 1.1.1. (collapsed under Rozdział 1)
		const subTok = toks.find((t) => t.text === "prawa")?.index ?? 0;
		panel.update({
			chapters: [],
			paragraphs: pdfParas,
			tokens: toks,
			currentTokenIndex: subTok,
		});

		expect(panel.getEntries().map((e) => [e.title, e.level])).toEqual([
			["Rozdział 1 — Historia", 0],
			["1.1. Wiadomości wstępne", 1],
			["1.1.1. Unikalność prawa", 2],
			["1.2.1.1. Magistratura", 3],
			["Rozdział 2 — Kształtowanie praw", 0],
		]);

		// Starts collapsed: only level-0 chapters visible, active highlights Rozdział 1
		let visibleItems =
			panel.element.querySelectorAll<HTMLButtonElement>(".rsvp-toc-item");
		expect(visibleItems.length).toBe(2);
		expect(visibleItems[0]?.classList.contains("is-active")).toBe(true);

		// Expand Rozdział 1 -> direct child (1.1.) appears
		panel.element.querySelector<HTMLButtonElement>(".rsvp-toc-toggle")?.click();
		visibleItems =
			panel.element.querySelectorAll<HTMLButtonElement>(".rsvp-toc-item");
		expect(visibleItems.length).toBe(3);

		// Collapse again -> back to 2 top-level chapters
		panel.element.querySelector<HTMLButtonElement>(".rsvp-toc-toggle")?.click();
		expect(panel.element.querySelectorAll(".rsvp-toc-item").length).toBe(2);

		// Filtering searches across collapsed sub-chapters
		const filter =
			panel.element.querySelector<HTMLInputElement>(".rsvp-toc-filter");
		expect(filter).not.toBeNull();
		if (filter) {
			filter.value = "magistratura";
			filter.dispatchEvent(new Event("input"));
		}
		const filtered =
			panel.element.querySelectorAll<HTMLButtonElement>(".rsvp-toc-item");
		expect(filtered.length).toBe(1);
		filtered[0]?.click();
		expect(onJump).toHaveBeenCalledTimes(1);
	});

	it("filters long lists", () => {
		const many: Paragraph[] = Array.from({ length: 12 }, (_, i) => ({
			text: `w${i} x`,
			locator: cfi(i),
		}));
		const chs: Chapter[] = many.map((p, i) => ({
			id: `c${i}`,
			title: i === 5 ? "Special" : `Part ${i}`,
			paragraphs: [p],
			locator: p.locator,
		}));
		const panel = createTocPanel(document, { onJump: vi.fn() });
		panel.update({
			chapters: chs,
			paragraphs: many,
			tokens: tokenizeParagraphs(many),
			currentTokenIndex: 0,
		});
		const filter =
			panel.element.querySelector<HTMLInputElement>(".rsvp-toc-filter");
		expect(filter?.style.display).toBe("");
		if (filter) {
			filter.value = "special";
			filter.dispatchEvent(new Event("input"));
		}
		expect(panel.element.querySelectorAll(".rsvp-toc-item").length).toBe(1);
	});

	it("shows empty state and handles a large 300-page PDF quickly", () => {
		const onJump = vi.fn();
		const panel = createTocPanel(document, { onJump });
		expect(
			(panel.element.querySelector(".rsvp-toc-empty") as HTMLElement).style
				.display,
		).toBe("");
		const big: Paragraph[] = Array.from({ length: 3000 }, (_, i) => ({
			text: `paragraph ${i} words here`,
			locator: { kind: "pdf", page: Math.floor(i / 10) + 1, charOffset: i },
		}));
		const toks = tokenizeParagraphs(big);
		const start = performance.now();
		panel.update({
			chapters: [],
			paragraphs: big,
			tokens: toks,
			currentTokenIndex: 0,
		});
		expect(performance.now() - start).toBeLessThan(500);
		expect(panel.getEntries().length).toBe(0);
		expect(
			panel.element.querySelector(".rsvp-toc-page-total")?.textContent,
		).toBe("/ 300");

		const input = panel.element.querySelector<HTMLInputElement>(
			".rsvp-toc-page-input",
		);
		if (input) input.value = "150";
		panel.element
			.querySelector<HTMLButtonElement>(".rsvp-toc-page-go")
			?.click();
		expect(onJump).toHaveBeenCalledTimes(1);
	});
});
