// @vitest-environment jsdom
/**
 * Viewport UI & Bionic Bold Rendering Tests.
 *
 * Verifies that the viewport stylesheet specifies both font-weight overrides
 * and font-variation-settings overrides for bionic mode, and that createViewport
 * applies the bionic class to the leading letters (approx 35%) of words.
 */

import { describe, expect, it } from "vitest";
import type { Chunk, Token } from "../../src/engine/types";
import { createTypographyStudio } from "../../src/ui/typography";
import { createViewport, viewportStylesheet } from "../../src/ui/viewport";

function makeToken(text: string, index: number): Token {
	return {
		text,
		charLength: [...text].length,
		syllableCount: 1,
		punctuation: "none",
		endsLine: false,
		paragraphEnd: false,
		index,
		locator: { kind: "cfi", cfi: `/6/${index * 4}` },
	};
}

function makeChunk(words: readonly string[]): Chunk {
	const tokens = words.map((word, index) => makeToken(word, index));
	const chunkText = words.join(" ");
	return {
		tokens,
		startIndex: 0,
		text: chunkText,
		charLength: [...chunkText].length,
		wordCount: tokens.length,
		truncated: false,
	};
}

describe("viewport bionic bold rendering", () => {
	it("includes explicit font-weight and font-variation-settings in viewportStylesheet", () => {
		const css = viewportStylesheet();

		// Must include both 700 fallback and variable weight calc with !important
		expect(css).toContain("font-weight: 700 !important;");
		expect(css).toContain(
			"font-weight: calc(var(--rsvp-weight, 400) + 200) !important;",
		);

		// Must include font-variation-settings override with !important to prevent container suppression
		expect(css).toContain(
			"font-variation-settings: 'wght' calc(var(--rsvp-weight, 400) + 200) !important;",
		);
	});

	it("applies bionic class to leading letters in bionic highlight mode", () => {
		const handle = createViewport(document);
		const chunk = makeChunk(["reading", "fast"]);

		handle.render(chunk, "bionic");

		const root = handle.element;
		const bionicSpans = root.querySelectorAll(
			".rsvp-viewport__ch--bionic, .rsvp-viewport__char--bionic",
		);
		expect(bionicSpans.length).toBeGreaterThan(0);

		// Extract all text content from bionic spans that have non-empty text
		const bionicChars = Array.from(bionicSpans)
			.map((s) => s.textContent ?? "")
			.filter((t) => t.length > 0)
			.join("");
		// For 'reading' (3 chars: 'r', 'e', 'a') and 'fast' (2 chars: 'f', 'a')
		expect(bionicChars).toBe("reafa");

		handle.destroy();
	});

	it("removes bionic class when rendering in uniform mode", () => {
		const handle = createViewport(document);
		const chunk = makeChunk(["reading"]);

		handle.render(chunk, "bionic");
		expect(
			handle.element.querySelectorAll(
				".rsvp-viewport__ch--bionic, .rsvp-viewport__char--bionic",
			).length,
		).toBeGreaterThan(0);

		handle.render(chunk, "uniform");
		expect(
			handle.element.querySelectorAll(
				".rsvp-viewport__ch--bionic, .rsvp-viewport__char--bionic",
			).length,
		).toBe(0);

		handle.destroy();
	});

	it("renders single-word chunk with pivot on word ORP letter", () => {
		const handle = createViewport(document);
		const chunk = makeChunk(["reading"]);

		handle.render(chunk, "orp");
		const pivotCell = handle.element.querySelector(
			".rsvp-viewport__cell--pivot",
		);
		expect(pivotCell?.textContent).toBe("a");

		handle.destroy();
	});

	it("renders multi-word chunk with pivot balanced on phrase-center in both orp and bionic modes", () => {
		const handle = createViewport(document);
		const chunk = makeChunk(["quick", "brown", "fox"]);

		// In 'orp' mode, phrase-center pivot is 'k' (index 4)
		handle.render(chunk, "orp");
		const pivotCellOrp = handle.element.querySelector(
			".rsvp-viewport__cell--pivot",
		);
		expect(pivotCellOrp?.textContent).toBe("k");

		// In 'bionic' mode, phrase-center pivot is also 'k' (index 4)
		handle.render(chunk, "bionic");
		const pivotCellBionic = handle.element.querySelector(
			".rsvp-viewport__cell--pivot",
		);
		expect(pivotCellBionic?.textContent).toBe("k");

		handle.destroy();
	});

	it("renders active highlight color on the grid without altering pivot coordinates", () => {
		const handle = createViewport(document);
		const chunk = makeChunk(["highlighted", "word"]);

		handle.render(chunk, "orp", "yellow");
		const grid = handle.element.querySelector(
			".rsvp-viewport__grid",
		) as HTMLElement;
		expect(grid.dataset.highlightColor).toBe("yellow");

		handle.render(chunk, "orp");
		expect(grid.dataset.highlightColor).toBeUndefined();

		handle.destroy();
	});
});

describe("typography text clarity & font smoothing", () => {
	it("exposes text clarity dropdown with subpixel default", () => {
		const handle = createViewport(document);
		const studio = createTypographyStudio(handle);

		const claritySelect = studio.element.querySelector<HTMLSelectElement>(
			"#rsvp-typo-clarity-select",
		);
		expect(claritySelect).not.toBeNull();
		expect(claritySelect?.value).toBe("subpixel");
		expect(studio.getTextClarity()).toBe("subpixel");

		// Root element has subpixel font smoothing class
		expect(handle.element.classList.contains("font-smoothing-subpixel")).toBe(
			true,
		);

		studio.destroy();
		handle.destroy();
	});

	it("switches font smoothing modes and applies root classes and CSS variables", () => {
		const handle = createViewport(document);
		const studio = createTypographyStudio(handle);

		studio.setTextClarity("antialiased");
		expect(studio.getTextClarity()).toBe("antialiased");
		expect(
			handle.element.classList.contains("font-smoothing-antialiased"),
		).toBe(true);
		expect(handle.element.classList.contains("font-smoothing-subpixel")).toBe(
			false,
		);
		expect(handle.element.style.getPropertyValue("--rsvp-font-smoothing")).toBe(
			"antialiased",
		);

		studio.setTextClarity("auto");
		expect(studio.getTextClarity()).toBe("auto");
		expect(handle.element.classList.contains("font-smoothing-auto")).toBe(true);
		expect(
			handle.element.classList.contains("font-smoothing-antialiased"),
		).toBe(false);
		expect(handle.element.style.getPropertyValue("--rsvp-font-smoothing")).toBe(
			"auto",
		);

		studio.setTextClarity("subpixel");
		expect(studio.getTextClarity()).toBe("subpixel");
		expect(handle.element.classList.contains("font-smoothing-subpixel")).toBe(
			true,
		);
		expect(handle.element.style.getPropertyValue("--rsvp-font-smoothing")).toBe(
			"subpixel-antialiased",
		);

		studio.destroy();
		handle.destroy();
	});
});

describe("dynamic fit auto-scaling & typography custom properties", () => {
	it("sets typography font size via CSS custom properties without inline root.style.fontSize lock", () => {
		const handle = createViewport(document);
		const studio = createTypographyStudio(handle);

		studio.setFontSize(36);
		expect(handle.element.style.fontSize).toBe("");
		expect(handle.element.style.getPropertyValue("--rsvp-user-font-size")).toBe(
			"36px",
		);
		expect(handle.element.style.getPropertyValue("--rsvp-font-size")).toBe(
			"36px",
		);
		expect(
			document.documentElement.style.getPropertyValue("--rsvp-font-size"),
		).toBe("36px");

		studio.destroy();
		handle.destroy();
	});

	it("handles layout checks and dynamic font auto-scaling cleanly", () => {
		const handle = createViewport(document);
		const chunk = makeChunk(["extremelylongwordthatneedsfitting", "extra"]);

		// In default jsdom environment clientWidth is 0, so render() runs cleanly with no scaling
		handle.render(chunk, "orp");
		const grid = handle.element.querySelector(
			".rsvp-viewport__grid",
		) as HTMLElement;
		expect(grid.style.fontSize).toBe("");

		const preCell = handle.element.querySelector(
			".rsvp-viewport__cell--pre",
		) as HTMLElement;
		const postCell = handle.element.querySelector(
			".rsvp-viewport__cell--post",
		) as HTMLElement;

		// Mock clientWidth and scrollWidth where preCell overflows by 1.5x
		Object.defineProperty(preCell, "clientWidth", {
			configurable: true,
			value: 100,
		});
		Object.defineProperty(preCell, "scrollWidth", {
			configurable: true,
			value: 150,
		});
		Object.defineProperty(postCell, "clientWidth", {
			configurable: true,
			value: 100,
		});
		Object.defineProperty(postCell, "scrollWidth", {
			configurable: true,
			value: 80,
		});

		// Mock computed font size on root
		const win = document.defaultView ?? window;
		const origGetComputedStyle = win.getComputedStyle;
		win.getComputedStyle = (el: Element) => {
			const style = origGetComputedStyle.call(win, el);
			return new Proxy(style, {
				get(target, prop: string) {
					if (prop === "fontSize") return "48px";
					return Reflect.get(target, prop);
				},
			});
		};

		try {
			handle.render(chunk, "orp");
			// maxRatio = 150 / 100 = 1.5
			// basePx = 48
			// scaled = Math.max(12, Math.floor((48 / 1.5) * 0.96 * 10) / 10) = 30.7px
			expect(grid.style.fontSize).toBe("30.7px");

			// Now mock fitting content
			Object.defineProperty(preCell, "scrollWidth", {
				configurable: true,
				value: 90,
			});
			handle.render(chunk, "orp");
			expect(grid.style.fontSize).toBe("");
		} finally {
			win.getComputedStyle = origGetComputedStyle;
			handle.destroy();
		}
	});
});
