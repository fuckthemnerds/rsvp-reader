// @vitest-environment jsdom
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

	it("falls back to per-page entries for single-chapter PDFs", () => {
		const pdfParas: Paragraph[] = [1, 2].map((page) => ({
			text: `Heading for page ${page}`,
			locator: { kind: "pdf", page, charOffset: 0 },
		}));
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
		expect(entries.map((e) => e.title)).toEqual([
			"Heading for page 1",
			"Heading for page 2",
		]);
		expect(entries[0]?.meta).toBe("p. 1");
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

	it("shows empty state and builds a large PDF TOC quickly", () => {
		const panel = createTocPanel(document, { onJump: vi.fn() });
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
		const entries = buildTocEntries([], big, toks);
		expect(performance.now() - start).toBeLessThan(500);
		expect(entries.length).toBe(300);
	});
});
