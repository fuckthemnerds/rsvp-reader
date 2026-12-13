// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Shared contracts for the RSVP engine.
 *
 * Every value here is `readonly`. The engine is pure: tokens and chunks are
 * data, all behaviour lives in the sibling modules (`tokenize`, `chunk`, `orp`,
 * `cadence`, `wpm`).
 */

/**
 * Where a token lives in the source document. EPUB/MOBI/FB2 parse to EPUB CFI;
 * PDF parses to a page number plus a character offset within that page.
 */
export type SourceLocator =
	| { readonly kind: "cfi"; readonly cfi: string }
	| { readonly kind: "pdf"; readonly page: number; readonly charOffset: number }
	| {
			readonly kind: "web-clip";
			readonly url: string;
			readonly charOffset: number;
	  };

/**
 * Trailing punctuation class of a token, which drives both the chunk boundary
 * rule and the cadence pause weight.
 *
 * - `sentence` — `.`, `!`, `?`, `:` (closing quotes/brackets ignored)
 * - `clause` — `,`, `;`, `—`
 * - `none` — everything else
 */
export type PunctuationKind = "sentence" | "clause" | "none";

export interface Token {
	/** Surface form, no surrounding whitespace. */
	readonly text: string;
	/** Length in Unicode code points (`[...text].length`), not UTF-16 units. */
	readonly charLength: number;
	/** Heuristic syllable estimate. Never 0 for a non-empty token. */
	readonly syllableCount: number;
	/** Punctuation class immediately trailing this token. */
	readonly punctuation: PunctuationKind;
	/** Literal trailing punctuation mark (e.g. `.`, `,`, `?`) if present. */
	readonly trailingPunctuation?: string;
	/** A line break follows this token (hard break inside a paragraph). */
	readonly endsLine: boolean;
	/** This token is the last one in its paragraph. */
	readonly paragraphEnd: boolean;
	/** Position of this token in the book-wide flat token array. */
	readonly index: number;
	readonly locator: SourceLocator;
}

export interface Chunk {
	/** The tokens shown together in one frame, in reading order. */
	readonly tokens: readonly Token[];
	/** `tokens[0].index` — the resume point in the book-wide token array. */
	readonly startIndex: number;
	/** Tokens joined with single spaces. This is what gets rendered. */
	readonly text: string;
	/** `text` length in code points. The `L` that feeds `P(L)`. */
	readonly charLength: number;
	/** `tokens.length`. */
	readonly wordCount: number;
	/** True when the chunk was closed early by punctuation, a line break or
	 *  the `L_max` width cap rather than by reaching the chunk size. */
	readonly truncated: boolean;
}

export const HIGHLIGHT_MODES = [
	"orp",
	"phrase-center",
	"bionic",
	"hybrid",
	"uniform",
] as const;

export type HighlightMode = (typeof HIGHLIGHT_MODES)[number];

/**
 * Where the fixed reticle character sits inside a chunk's text, plus how to
 * slice that text for the three-column anti-jitter grid.
 */
export interface PivotGeometry {
	/** Index of the pivot character within `chunk.text`. */
	readonly pivotIndex: number;
	/** `chunk.text` before the pivot character. */
	readonly pre: string;
	/** The single pivot character. */
	readonly pivotChar: string;
	/** `chunk.text` after the pivot character. */
	readonly post: string;
	/**
	 * Bionic prefix ranges as `[start, end)` code-point offsets into
	 * `chunk.text`, covering the leading 35% of each word's letters. Empty
	 * unless the mode is `bionic` or `hybrid`.
	 */
	readonly bionicRanges: readonly (readonly [number, number])[];
}
