// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { describe, expect, it } from "vitest";
import {
	createBookSearchIndex,
	findInitialMatchIndex,
	stepMatchIndex,
} from "../src/engine/search";
import type { Token } from "../src/engine/types";

function makeTokens(words: readonly string[]): Token[] {
	return words.map((text, index) => ({
		text,
		charLength: [...text].length,
		syllableCount: 1,
		punctuation: "none",
		endsLine: false,
		paragraphEnd: false,
		index,
		locator: { kind: "pdf", page: 1, charOffset: index * 10 },
	}));
}

describe("createBookSearchIndex", () => {
	it("finds case-insensitive and Unicode substring matches", () => {
		const tokens = makeTokens([
			"Prawo",
			"rzymskie",
			"w",
			"Łódź.",
			"łódź",
			"prawa",
		]);
		const index = createBookSearchIndex(tokens);

		const law = index.search("prawo");
		expect(law.truncated).toBe(false);
		expect(law.matches).toEqual([{ startTokenIndex: 0, endTokenIndex: 0 }]);

		const city = index.search("ŁÓDŹ");
		expect(city.matches).toEqual([
			{ startTokenIndex: 3, endTokenIndex: 3 },
			{ startTokenIndex: 4, endTokenIndex: 4 },
		]);

		const stem = index.search("łód");
		expect(stem.matches).toEqual([
			{ startTokenIndex: 3, endTokenIndex: 3 },
			{ startTokenIndex: 4, endTokenIndex: 4 },
		]);
	});

	it("matches multi-word phrases across token boundaries and normalizes whitespace", () => {
		const tokens = makeTokens([
			"U",
			"podstaw",
			"prawa",
			"prywatnego",
			"leży",
			"prawo",
			"rzymskie.",
		]);
		const index = createBookSearchIndex(tokens);

		const res = index.search("  podstaw   prawa  prywatnego ");
		expect(res.truncated).toBe(false);
		expect(res.matches).toEqual([{ startTokenIndex: 1, endTokenIndex: 3 }]);
	});

	it("returns empty results for empty queries or empty token lists", () => {
		const tokens = makeTokens(["Hello", "world"]);
		expect(createBookSearchIndex(tokens).search("   ")).toEqual({
			matches: [],
			truncated: false,
		});
		expect(createBookSearchIndex([]).search("hello")).toEqual({
			matches: [],
			truncated: false,
		});
	});

	it("respects maxMatches and sets truncated when additional matches exist", () => {
		const tokens = makeTokens(["a", "a", "a", "a", "a"]);
		const index = createBookSearchIndex(tokens);

		const truncatedRes = index.search("a", 3);
		expect(truncatedRes.matches).toHaveLength(3);
		expect(truncatedRes.truncated).toBe(true);

		const exactRes = index.search("a", 5);
		expect(exactRes.matches).toHaveLength(5);
		expect(exactRes.truncated).toBe(false);
	});

	it("searches 50,000 tokens in under 200ms", () => {
		const words = Array.from({ length: 50_000 }, (_, i) =>
			i % 500 === 0 ? "stipulatio" : `word${i % 100}`,
		);
		const tokens = makeTokens(words);
		const index = createBookSearchIndex(tokens);

		const start = performance.now();
		const res = index.search("stipulatio");
		const elapsed = performance.now() - start;

		expect(res.matches).toHaveLength(100);
		expect(elapsed).toBeLessThan(200);
	});

	it("supports regex patterns including uppercase metacharacters and multi-word matches", () => {
		const tokens = makeTokens([
			"Rozdział",
			"1.2.",
			"Prawo",
			"rzymskie",
			"alpha",
			"beta",
			"omega",
		]);
		const index = createBookSearchIndex(tokens);

		const section = index.search("\\d+\\.\\d+", { regex: true });
		expect(section.error).toBeUndefined();
		expect(section.matches).toEqual([{ startTokenIndex: 1, endTokenIndex: 1 }]);

		const phrase = index.search("prawo\\s+\\w+", { regex: true });
		expect(phrase.matches).toEqual([{ startTokenIndex: 2, endTokenIndex: 3 }]);

		const alt = index.search("alpha|omega", { regex: true });
		expect(alt.matches).toEqual([
			{ startTokenIndex: 4, endTokenIndex: 4 },
			{ startTokenIndex: 6, endTokenIndex: 6 },
		]);

		// Verify uppercase \D is not lowercased to \d
		const nonDigits = index.search("\\D+", { regex: true });
		expect(nonDigits.matches.length).toBeGreaterThan(0);
		expect(nonDigits.matches[0]?.startTokenIndex).toBe(0);
	});

	it("guards against zero-width regex matches, respects maxMatches, and reports invalid syntax", () => {
		const tokens = makeTokens(["one", "two", "three"]);
		const index = createBookSearchIndex(tokens);

		const zeroWidth = index.search("^|o*", { regex: true });
		expect(zeroWidth.error).toBeUndefined();
		expect(zeroWidth.matches.length).toBeGreaterThan(0);

		const truncatedRes = index.search("\\w+", { regex: true, maxMatches: 2 });
		expect(truncatedRes.matches).toHaveLength(2);
		expect(truncatedRes.truncated).toBe(true);

		const invalid = index.search("(unclosed", { regex: true });
		expect(invalid.matches).toEqual([]);
		expect(invalid.truncated).toBe(false);
		expect(invalid.error).toBeTruthy();

		const nested = index.search("(a+)+b", { regex: true });
		expect(nested.matches).toEqual([]);
		expect(nested.error).toContain("nested quantifiers");

		const tooLong = index.search("a".repeat(201), { regex: true });
		expect(tooLong.matches).toEqual([]);
		expect(tooLong.error).toContain("exceeds");
	});

	it("matches trailing punctuation produced by the real tokenizer", async () => {
		const { tokenizeParagraphs } = await import("../src/engine/tokenize");
		const tokens = tokenizeParagraphs([
			{
				text: "Hello world. Next sentence!",
				locator: { kind: "cfi", cfi: "/6/2" },
			},
		]);
		const index = createBookSearchIndex(tokens);

		const withPeriod = index.search("world.");
		expect(withPeriod.matches).toEqual([
			{ startTokenIndex: 1, endTokenIndex: 1 },
		]);

		const periodOnly = index.search(".");
		expect(periodOnly.matches).toEqual([
			{ startTokenIndex: 1, endTokenIndex: 1 },
		]);
	});
});

describe("findInitialMatchIndex and stepMatchIndex", () => {
	const matches = [
		{ startTokenIndex: 5, endTokenIndex: 5 },
		{ startTokenIndex: 20, endTokenIndex: 21 },
		{ startTokenIndex: 42, endTokenIndex: 42 },
	] as const;

	it("picks the first match at or after currentTokenIndex and wraps to 0 past the end", () => {
		expect(findInitialMatchIndex(matches, 0)).toBe(0);
		expect(findInitialMatchIndex(matches, 5)).toBe(0);
		expect(findInitialMatchIndex(matches, 6)).toBe(1);
		expect(findInitialMatchIndex(matches, 20)).toBe(1);
		expect(findInitialMatchIndex(matches, 43)).toBe(0);
		expect(findInitialMatchIndex([], 10)).toBe(-1);
	});

	it("steps forward and backward with wrap-around", () => {
		expect(stepMatchIndex(0, 3, 1)).toBe(1);
		expect(stepMatchIndex(2, 3, 1)).toBe(0);
		expect(stepMatchIndex(0, 3, -1)).toBe(2);
		expect(stepMatchIndex(-1, 3, 1)).toBe(0);
		expect(stepMatchIndex(-1, 3, -1)).toBe(2);
		expect(stepMatchIndex(0, 0, 1)).toBe(-1);
	});
});
