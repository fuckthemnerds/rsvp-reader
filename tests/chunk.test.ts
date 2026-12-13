// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { describe, expect, it } from "vitest";

import { DEFAULT_CADENCE_PARAMS, frameDurationMs } from "../src/engine/cadence";
import {
	buildChunks,
	findChunkIndexForToken,
	getTokenIndexForChunk,
	MAX_CHUNK_CHARS,
	MAX_CHUNK_WORDS,
	MIN_CHUNK_WORDS,
} from "../src/engine/chunk";
import type { Chunk, PunctuationKind, Token } from "../src/engine/types";

interface TokenSpec {
	readonly text: string;
	readonly index: number;
	readonly punctuation?: PunctuationKind;
	readonly endsLine?: boolean;
	readonly paragraphEnd?: boolean;
}

/**
 * Build a `Token` literal locally. The chunker only consumes `Token[]`, so the
 * tokenizer module is deliberately not imported here.
 */
function token(spec: TokenSpec): Token {
	const { text, index } = spec;
	const punctuation = spec.punctuation ?? "none";
	const endsLine = spec.endsLine ?? false;
	const paragraphEnd = spec.paragraphEnd ?? false;
	const charLength = [...text].length;
	return {
		text,
		charLength,
		syllableCount: Math.max(1, Math.ceil(charLength / 3)),
		punctuation,
		endsLine,
		paragraphEnd,
		index,
		locator: { kind: "cfi", cfi: `/6/${index * 4}!` },
	};
}

/** A punctuation-free, line-break-free run of words. */
function plainRun(texts: readonly string[], startIndex = 0): Token[] {
	return texts.map((text, offset) =>
		token({ text, index: startIndex + offset }),
	);
}

/** Token indices of every chunk, flattened — used for losslessness checks. */
function flattened(chunks: readonly Chunk[]): number[] {
	return chunks.flatMap((chunk) => chunk.tokens.map((entry) => entry.index));
}

const LONG_RUN = [
	"alpha",
	"bravo",
	"charlie",
	"delta",
	"echo",
	"foxtrot",
	"golf",
	"hotel",
	"india",
	"juliet",
	"kilo",
	"lima",
	"mike",
	"november",
	"oscar",
	"papa",
];

/** Two-character words, so the width cap can never fire and size is the only rule. */
const SHORT_RUN = [
	"aa",
	"bb",
	"cc",
	"dd",
	"ee",
	"ff",
	"gg",
	"hh",
	"ii",
	"jj",
	"kk",
	"ll",
	"mm",
	"nn",
	"oo",
	"pp",
	"qq",
	"rr",
];

describe("buildChunks — chunk size validation", () => {
	const tokens = plainRun(["one", "two"]);

	it("exposes the locked size bounds and width cap", () => {
		expect(MIN_CHUNK_WORDS).toBe(1);
		expect(MAX_CHUNK_WORDS).toBe(7);
		expect(MAX_CHUNK_CHARS).toBe(28);
	});

	it.each([0, 8, 2.5, -1, Number.NaN])(
		"throws RangeError naming %p",
		(value) => {
			let thrown: unknown;
			try {
				buildChunks(tokens, value);
			} catch (error: unknown) {
				thrown = error;
			}
			expect(thrown).toBeInstanceOf(RangeError);
			const message = thrown instanceof Error ? thrown.message : "";
			expect(message).toContain("wordsPerChunk");
			expect(message).toContain(String(value));
		},
	);

	it("accepts every size in 1..7", () => {
		for (let size = MIN_CHUNK_WORDS; size <= MAX_CHUNK_WORDS; size += 1) {
			expect(buildChunks(tokens, size).length).toBeGreaterThan(0);
		}
	});
});

describe("buildChunks — size rule (a)", () => {
	for (let size = MIN_CHUNK_WORDS; size <= MAX_CHUNK_WORDS; size += 1) {
		it(`never exceeds ${size} words per chunk on a punctuation-free run`, () => {
			for (const run of [LONG_RUN, SHORT_RUN]) {
				const chunks = buildChunks(plainRun(run), size);
				for (const chunk of chunks) {
					expect(chunk.wordCount).toBeLessThanOrEqual(size);
					if (chunk.wordCount > 1) {
						expect(chunk.charLength).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
					}
				}
			}
		});
	}

	it("fills chunks to exactly C words when nothing interrupts", () => {
		const chunks = buildChunks(plainRun(LONG_RUN), 4);
		expect(chunks.map((chunk) => chunk.wordCount)).toEqual([4, 4, 4, 4]);
		expect(chunks.map((chunk) => chunk.text)).toEqual([
			"alpha bravo charlie delta",
			"echo foxtrot golf hotel",
			"india juliet kilo lima",
			"mike november oscar papa",
		]);
	});

	it("splits a cap-free run into exactly ceil(n / C) chunks", () => {
		for (let size = MIN_CHUNK_WORDS; size <= MAX_CHUNK_WORDS; size += 1) {
			const chunks = buildChunks(plainRun(SHORT_RUN), size);
			expect(chunks).toHaveLength(Math.ceil(SHORT_RUN.length / size));
			const full = chunks.filter((chunk) => chunk.wordCount === size);
			expect(full).toHaveLength(Math.floor(SHORT_RUN.length / size));
		}
	});

	it("flushes a short final chunk when the run ends early", () => {
		const chunks = buildChunks(plainRun(SHORT_RUN.slice(0, 7)), 4);
		expect(chunks.map((chunk) => chunk.wordCount)).toEqual([4, 3]);
	});
});

describe("buildChunks — punctuation stop (b)", () => {
	it("closes the chunk right after a clause comma with fewer than C words", () => {
		const tokens = plainRun([
			"one",
			"two",
			"three",
			"four",
			"five",
			"six",
			"seven",
		]);
		tokens[3] = token({ text: "four,", index: 3, punctuation: "clause" });

		const chunks = buildChunks(tokens, 5);
		expect(chunks.map((chunk) => chunk.text)).toEqual([
			"one two three four,",
			"five six seven",
		]);
		const first = chunks[0];
		if (first === undefined) throw new Error("expected at least one chunk");
		expect(first.wordCount).toBe(4);
		expect(first.wordCount).toBeLessThan(5);
		expect(first.truncated).toBe(true);
	});

	it.each([
		[".", "sentence"],
		["!", "sentence"],
		["?", "sentence"],
		[":", "sentence"],
	] as const)("closes right after the sentence terminator %s", (mark, kind) => {
		const tokens = plainRun(["one", "two", "three", "four", "five", "six"]);
		tokens[2] = token({ text: `three${mark}`, index: 2, punctuation: kind });

		const chunks = buildChunks(tokens, 5);
		expect(chunks.map((chunk) => chunk.text)).toEqual([
			`one two three${mark}`,
			"four five six",
		]);
		const first = chunks[0];
		if (first === undefined) throw new Error("expected at least one chunk");
		expect(first.wordCount).toBe(3);
		expect(first.truncated).toBe(true);
	});

	it("closes right after an em dash", () => {
		const tokens = plainRun(["one", "two", "three", "four", "five"]);
		tokens[1] = token({ text: "two—", index: 1, punctuation: "clause" });

		const chunks = buildChunks(tokens, 5);
		expect(chunks.map((chunk) => chunk.text)).toEqual([
			"one two—",
			"three four five",
		]);
		const first = chunks[0];
		if (first === undefined) throw new Error("expected at least one chunk");
		expect(first.wordCount).toBe(2);
		expect(first.truncated).toBe(true);
	});

	it("keeps the punctuation on the closing token, not the next chunk", () => {
		const tokens = [
			token({ text: "stop.", index: 0, punctuation: "sentence" }),
			token({ text: "now", index: 1 }),
			token({ text: "again.", index: 2, punctuation: "sentence" }),
		];
		const chunks = buildChunks(tokens, 7);
		expect(chunks.map((chunk) => chunk.text)).toEqual(["stop.", "now again."]);
		expect(chunks[1]?.tokens[0]?.text).toBe("now");
	});

	it("closes a one-word chunk at C = 1 and reports it as not truncated", () => {
		const tokens = plainRun(["end.", "next", "last."]);
		const chunks = buildChunks(tokens, 1);
		expect(chunks.map((chunk) => chunk.text)).toEqual([
			"end.",
			"next",
			"last.",
		]);
		expect(chunks.every((chunk) => chunk.truncated === false)).toBe(true);
	});

	it("prefers the size rule when punctuation lands on the C-th word", () => {
		const tokens = plainRun(["aa", "bb", "cc.", "dd"]);
		const chunks = buildChunks(tokens, 3);
		expect(chunks.map((chunk) => chunk.text)).toEqual(["aa bb cc.", "dd"]);
		const first = chunks[0];
		if (first === undefined) throw new Error("expected at least one chunk");
		expect(first.wordCount).toBe(3);
		expect(first.truncated).toBe(false);
	});
});

describe("buildChunks — line break stop (c)", () => {
	it("closes the chunk after a token whose endsLine is true", () => {
		const tokens = plainRun(["one", "two", "three", "four"]);
		tokens[1] = token({ text: "two", index: 1, endsLine: true });

		const chunks = buildChunks(tokens, 7);
		expect(chunks.map((chunk) => chunk.text)).toEqual([
			"one two",
			"three four",
		]);
		const first = chunks[0];
		if (first === undefined) throw new Error("expected at least one chunk");
		expect(first.wordCount).toBe(2);
		expect(first.truncated).toBe(true);
	});

	it("closes on the last token without creating an empty trailing chunk", () => {
		const tokens = [
			token({ text: "solo", index: 0, endsLine: true }),
			token({ text: "next", index: 1, paragraphEnd: true }),
		];
		const chunks = buildChunks(tokens, 7);
		expect(chunks.map((chunk) => chunk.text)).toEqual(["solo", "next"]);
		expect(chunks.every((chunk) => chunk.wordCount > 0)).toBe(true);
	});
});

describe("buildChunks — width cap (d)", () => {
	it("never exceeds 28 characters for a run of long words", () => {
		const long = "x".repeat(10);
		const tokens = plainRun(Array.from({ length: 9 }, () => long));
		const chunks = buildChunks(tokens, 7);

		expect(chunks.length).toBeGreaterThan(1);
		for (const chunk of chunks) {
			expect(chunk.charLength).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
			expect(chunk.wordCount).toBeLessThanOrEqual(2);
		}
		const last = chunks[chunks.length - 1];
		if (last === undefined) throw new Error("expected a chunk");
		expect(last.wordCount).toBe(1);
		expect(chunks.every((chunk) => chunk.truncated)).toBe(true);
	});

	it("measures the rendered text including the single joining spaces", () => {
		const tokens = plainRun(["aaaaaaaaaa", "bbbbbbbbbb"]);
		const chunks = buildChunks(tokens, 7);
		const only = chunks[0];
		if (only === undefined) throw new Error("expected a chunk");
		expect(only.text).toBe("aaaaaaaaaa bbbbbbbbbb");
		expect(only.charLength).toBe(21);
	});

	it("isolates a single token longer than 28 characters", () => {
		const huge = "z".repeat(40);
		const chunks = buildChunks(plainRun(["aa", huge, "cc"]), 7);

		expect(chunks.map((chunk) => chunk.text)).toEqual(["aa", huge, "cc"]);
		for (const chunk of chunks) {
			if (chunk.wordCount === 1 && chunk.charLength > MAX_CHUNK_CHARS) {
				expect(chunk.text).toBe(huge);
			} else {
				expect(chunk.charLength).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
			}
		}
		expect(flattened(chunks)).toEqual([0, 1, 2]);
	});

	it("counts code points, not UTF-16 units", () => {
		const chunks = buildChunks(plainRun(["🙂🙂", "🙂🙂"]), 7);
		const only = chunks[0];
		if (only === undefined) throw new Error("expected a chunk");
		expect(only.text).toBe("🙂🙂 🙂🙂");
		expect(only.charLength).toBe(5);
		expect(only.charLength).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
	});
});

describe("buildChunks — truncated flag semantics", () => {
	it("is false for chunks closed by the size rule", () => {
		const chunks = buildChunks(plainRun(LONG_RUN), 4);
		expect(chunks.every((chunk) => chunk.truncated === false)).toBe(true);
		expect(chunks.every((chunk) => chunk.wordCount === 4)).toBe(true);
	});

	it("is true for a short final chunk flush", () => {
		const chunks = buildChunks(plainRun(["a", "b", "c", "d", "e"]), 4);
		const last = chunks[chunks.length - 1];
		if (last === undefined) throw new Error("expected a chunk");
		expect(last.wordCount).toBe(1);
		expect(last.truncated).toBe(true);
	});

	it.each([
		["punctuation", "clause", false],
		["punctuation", "sentence", false],
		["line", "none", true],
		["width", "none", false],
	] as const)(
		"is true when closed early by %s while holding fewer than C words",
		(reason, punctuation, endsLine) => {
			const tokens = plainRun(["one", "two", "three", "four", "five", "six"]);
			if (reason === "punctuation") {
				tokens[1] = token({
					text: `two${punctuation === "clause" ? "," : "."}`,
					index: 1,
					punctuation,
				});
			} else if (reason === "line") {
				tokens[1] = token({ text: "two", index: 1, endsLine: true });
			} else {
				// 'width': three 10-char words overflow 28 characters.
				for (let i = 0; i < 3; i += 1) {
					const replacement = token({
						text: "y".repeat(10),
						index: i,
						endsLine,
					});
					tokens[i] = replacement;
				}
			}
			const chunks = buildChunks(tokens, 5);
			const first = chunks[0];
			if (first === undefined) throw new Error("expected a chunk");
			if (reason === "width")
				expect(first.charLength).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
			expect(first.wordCount).toBeLessThan(5);
			expect(first.truncated).toBe(true);
		},
	);
});

describe("buildChunks — startIndex", () => {
	it("mirrors the first token index with contiguous indices", () => {
		const chunks = buildChunks(plainRun(SHORT_RUN), 5);
		expect(chunks.map((chunk) => chunk.startIndex)).toEqual([0, 5, 10, 15]);
	});

	it("works with non-contiguous book-wide indices", () => {
		const indices = [10, 25, 41, 42, 900];
		const tokens = indices.map((index, offset) =>
			token({ text: `w${String(offset)}`, index }),
		);

		const chunks = buildChunks(tokens, 3);
		expect(chunks.map((chunk) => chunk.startIndex)).toEqual([10, 42]);
		expect(chunks[0]?.tokens[0]?.index).toBe(10);
		expect(chunks[1]?.tokens[0]?.index).toBe(42);
		expect(chunks[1]?.tokens[1]?.index).toBe(900);
	});

	it("does not assume contiguous indices after a punctuation stop", () => {
		const tokens = [
			token({ text: "one,", index: 4, punctuation: "clause" }),
			token({ text: "two", index: 77 }),
			token({ text: "three", index: 512 }),
		];
		const chunks = buildChunks(tokens, 5);
		expect(chunks.map((chunk) => chunk.startIndex)).toEqual([4, 77]);
	});
});

describe("buildChunks — losslessness", () => {
	it("returns [] for empty input", () => {
		expect(buildChunks([], 3)).toEqual([]);
	});

	it("puts a single token in a single chunk", () => {
		const chunks = buildChunks(plainRun(["solo"]), 7);
		expect(chunks).toHaveLength(1);
		const only = chunks[0];
		if (only === undefined) throw new Error("expected a chunk");
		expect(only.text).toBe("solo");
		expect(only.charLength).toBe(4);
		expect(only.wordCount).toBe(1);
		expect(only.startIndex).toBe(0);
		expect(only.truncated).toBe(true);
	});

	const MIXED: readonly TokenSpec[] = [
		{ text: "The", index: 0 },
		{ text: "quick,", index: 1, punctuation: "clause" },
		{ text: "brown", index: 2 },
		{ text: "fox", index: 3 },
		{ text: "jumps", index: 4, endsLine: true },
		{ text: "over", index: 5 },
		{ text: "the", index: 6 },
		{ text: "very", index: 7 },
		{ text: "lazy", index: 8 },
		{ text: "dog!", index: 9, punctuation: "sentence", paragraphEnd: true },
		{ text: "Supercalifragilistic", index: 10 },
		{ text: "expialidocious", index: 11 },
		{ text: "не", index: 12 },
		{ text: "прыгает", index: 13 },
		{ text: "—", index: 14, punctuation: "clause" },
		{ text: "всё", index: 15 },
		{ text: "remaining", index: 16, endsLine: true },
	];

	it("places every token in exactly one chunk, in order", () => {
		const tokens = MIXED.map((spec) => token(spec));
		for (let size = MIN_CHUNK_WORDS; size <= MAX_CHUNK_WORDS; size += 1) {
			const chunks = buildChunks(tokens, size);
			expect(flattened(chunks)).toEqual(tokens.map((entry) => entry.index));

			const joined = chunks
				.flatMap((chunk) => [...chunk.tokens])
				.map((entry) => entry.text)
				.join(" ");
			expect(joined).toBe(tokens.map((entry) => entry.text).join(" "));
		}
	});

	it("preserves token object identity across the split", () => {
		const tokens = MIXED.map((spec) => token(spec));
		const chunks = buildChunks(tokens, 3);
		const rebuilt = chunks.flatMap((chunk) => [...chunk.tokens]);
		expect(rebuilt).toHaveLength(tokens.length);
		rebuilt.forEach((entry, position) => {
			expect(entry).toBe(tokens[position]);
		});
	});

	it("never emits an empty chunk and never duplicates a token", () => {
		const tokens = MIXED.map((spec) => token(spec));
		for (let size = MIN_CHUNK_WORDS; size <= MAX_CHUNK_WORDS; size += 1) {
			const chunks = buildChunks(tokens, size);
			expect(chunks.length).toBeGreaterThan(0);
			for (const chunk of chunks) {
				expect(chunk.wordCount).toBeGreaterThan(0);
				expect(chunk.tokens.length).toBe(chunk.wordCount);
				expect(chunk.text).toBe(
					chunk.tokens.map((entry) => entry.text).join(" "),
				);
			}
			const seen = new Set<number>();
			for (const index of flattened(chunks)) {
				expect(seen.has(index)).toBe(false);
				seen.add(index);
			}
			expect(seen.size).toBe(tokens.length);
		}
	});
});

describe("chunk index <-> token index mapping and stability", () => {
	it("returns 0 for empty chunks or non-positive token index", () => {
		expect(findChunkIndexForToken([], 5)).toBe(0);
		expect(getTokenIndexForChunk([], 0)).toBe(0);

		const tokens = plainRun(["one", "two", "three"]);
		const chunks = buildChunks(tokens, 1);
		expect(findChunkIndexForToken(chunks, -10)).toBe(0);
		expect(findChunkIndexForToken(chunks, 0)).toBe(0);
	});

	it("correctly maps token index to chunk index for multi-word chunks", () => {
		const tokens = plainRun([
			"one",
			"two",
			"three",
			"four",
			"five",
			"six",
			"seven",
		]);
		const chunks3w = buildChunks(tokens, 3);
		// chunks3w: [one two three (0,1,2)], [four five six (3,4,5)], [seven (6)]
		expect(findChunkIndexForToken(chunks3w, 0)).toBe(0);
		expect(findChunkIndexForToken(chunks3w, 1)).toBe(0);
		expect(findChunkIndexForToken(chunks3w, 2)).toBe(0);
		expect(findChunkIndexForToken(chunks3w, 3)).toBe(1);
		expect(findChunkIndexForToken(chunks3w, 4)).toBe(1);
		expect(findChunkIndexForToken(chunks3w, 5)).toBe(1);
		expect(findChunkIndexForToken(chunks3w, 6)).toBe(2);
		expect(findChunkIndexForToken(chunks3w, 100)).toBe(2);

		expect(getTokenIndexForChunk(chunks3w, 0)).toBe(0);
		expect(getTokenIndexForChunk(chunks3w, 1)).toBe(3);
		expect(getTokenIndexForChunk(chunks3w, 2)).toBe(6);
		expect(getTokenIndexForChunk(chunks3w, 99)).toBe(6);
	});

	it("preserves exact reading word across chunk size transitions (1w <-> 2w <-> 3w <-> 4w)", () => {
		const specs: readonly TokenSpec[] = [
			{ text: "The", index: 0 },
			{ text: "quick,", index: 1, punctuation: "clause" },
			{ text: "brown", index: 2 },
			{ text: "fox", index: 3 },
			{ text: "jumps", index: 4, endsLine: true },
			{ text: "over", index: 5 },
			{ text: "the", index: 6 },
			{ text: "very", index: 7 },
			{ text: "lazy", index: 8 },
			{ text: "dog!", index: 9, punctuation: "sentence", paragraphEnd: true },
		];
		const tokens = specs.map((spec) => token(spec));
		// For every token in the text
		for (let targetToken = 0; targetToken < tokens.length; targetToken += 1) {
			for (let sizeA = 1; sizeA <= 4; sizeA += 1) {
				const chunksA = buildChunks(tokens, sizeA);
				const chunkIndexA = findChunkIndexForToken(chunksA, targetToken);
				const activeToken = getTokenIndexForChunk(chunksA, chunkIndexA);

				for (let sizeB = 1; sizeB <= 4; sizeB += 1) {
					const chunksB = buildChunks(tokens, sizeB);
					const chunkIndexB = findChunkIndexForToken(chunksB, activeToken);
					const targetChunk = chunksB[chunkIndexB];
					expect(targetChunk).toBeDefined();
					// The target chunk in B must contain the activeToken or the nearest preceding token
					const tokensInB = targetChunk?.tokens.map((t) => t.index);
					expect(tokensInB).toContain(activeToken);
				}
			}
		}
	});
});

describe("buildChunks — paragraphEnd boundary", () => {
	it("closes unpunctuated headings immediately at paragraphEnd and triggers gammaParagraph cadence", () => {
		const tokens: Token[] = [
			token({ text: "Chapter", index: 0 }),
			token({
				text: "One",
				index: 1,
				punctuation: "none",
				endsLine: false,
				paragraphEnd: true,
			}),
			token({ text: "Body", index: 2 }),
			token({ text: "text", index: 3 }),
		];

		const chunks = buildChunks(tokens, 4);
		expect(chunks.map((c) => c.text)).toEqual(["Chapter One", "Body text"]);
		expect(chunks[0]?.truncated).toBe(true);

		const headingChunk = chunks[0];
		const bodyChunk = chunks[1];
		if (!headingChunk || !bodyChunk) {
			throw new Error("expected two chunks");
		}
		// At k=10 (steady state, R(10)=1.0), short words (<=6 chars) with no punctuation:
		// headingChunk gets gammaParagraph = 1.50 -> 2.5x base duration
		const headingMs = frameDurationMs(headingChunk, 300, 10);
		const baseMs = (60_000 / 300) * headingChunk.wordCount;
		expect(headingMs).toBeCloseTo(
			baseMs * (1 + DEFAULT_CADENCE_PARAMS.gammaParagraph),
			5,
		);
	});
});
