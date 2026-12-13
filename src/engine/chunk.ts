// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Multi-word chunk builder — the RSVP frame segmentation stage.
 *
 * The chunker walks the flat token array exactly once, greedily filling the
 * active chunk and closing it the moment any boundary rule fires:
 *
 * - **(a) size** — the chunk now holds exactly `wordsPerChunk` words;
 * - **(b) punctuation** — the token just added carries trailing `.`/`!`/`?`/`:`
 *   (sentence) or `,`/`;`/`—` (clause);
 * - **(c) line break / paragraph end** — `token.endsLine` or `token.paragraphEnd`;
 * - **(d) width cap** — the *next* token would push the rendered text past
 *   {@link MAX_CHUNK_CHARS}. This is a look-ahead: the current chunk closes
 *   *before* the offending token, so the token is never dropped.
 *
 * The pass is lossless: concatenating every chunk's `tokens` reproduces the
 * input sequence exactly, in order, with each input token in exactly one chunk.
 * No chunk is ever empty.
 *
 * A single token longer than {@link MAX_CHUNK_CHARS} still forms its own
 * one-word chunk — the width cap never splits a token.
 */

import type { Chunk, Token } from "./types";

/** Smallest user-selectable chunk size. */
export const MIN_CHUNK_WORDS = 1;

/** Largest user-selectable chunk size. */
export const MAX_CHUNK_WORDS = 7;

/**
 * Maximum rendered chunk width in characters (`L_max ≈ 28`), sized so a
 * three-word chunk still fits a phone viewport. Guarded by the look-ahead rule
 * (d); a lone over-long token is the sole exception.
 */
export const MAX_CHUNK_CHARS = 28;

/**
 * Why an active chunk was closed. `full` is the only reason that produces
 * `truncated === false`; see {@link buildChunks}.
 */
type CloseReason =
	| "full"
	| "punctuation"
	| "line"
	| "paragraph"
	| "width"
	| "end";

/** Length of `text` in Unicode code points, not UTF-16 units. */
function codePointLength(text: string): number {
	return [...text].length;
}

/**
 * Validate the user-selected chunk size.
 *
 * @throws {RangeError} when `wordsPerChunk` is not an integer in
 * `[MIN_CHUNK_WORDS, MAX_CHUNK_WORDS]`. The message names the offending value.
 */
function assertChunkSize(wordsPerChunk: number): number {
	if (
		!Number.isInteger(wordsPerChunk) ||
		wordsPerChunk < MIN_CHUNK_WORDS ||
		wordsPerChunk > MAX_CHUNK_WORDS
	) {
		throw new RangeError(
			`wordsPerChunk must be an integer in [${MIN_CHUNK_WORDS}, ${MAX_CHUNK_WORDS}], received ${String(wordsPerChunk)}`,
		);
	}
	return wordsPerChunk;
}

/**
 * Decide whether the chunk closes right after `token` was appended.
 *
 * Precedence: reaching the chunk size wins over punctuation and line breaks, so
 * a chunk that holds exactly `wordsPerChunk` words always reports
 * `truncated === false`.
 */
function closeReasonAfter(
	wordCount: number,
	token: Token,
	size: number,
): CloseReason | null {
	if (wordCount >= size) return "full";
	if (token.punctuation !== "none") return "punctuation";
	if (token.endsLine) return "line";
	if (token.paragraphEnd) return "paragraph";
	return null;
}

/** Freeze the tokens accumulated so far into a renderable {@link Chunk}. */
function toChunk(tokens: readonly Token[], reason: CloseReason): Chunk {
	const first = tokens[0];
	if (first === undefined) {
		throw new Error(
			"chunk invariant violated: a chunk never holds zero tokens",
		);
	}
	const text = tokens.map((token) => token.text).join(" ");
	return {
		tokens,
		startIndex: first.index,
		text,
		charLength: codePointLength(text),
		wordCount: tokens.length,
		truncated: reason !== "full",
	};
}

/**
 * Group `tokens` into RSVP display chunks of `wordsPerChunk` words each.
 *
 * Boundaries are split *early* at punctuation and line breaks, always: a comma
 * on the third word of a five-word setting closes a three-word chunk. The
 * `MAX_CHUNK_CHARS` width cap closes a chunk before the token that would
 * overflow it.
 *
 * @param tokens - Flat, book-ordered token array (indices need not be
 *   contiguous).
 * @param wordsPerChunk - `C`, an integer in `[1, 7]`.
 * @returns Chunks in reading order; `[]` for empty input.
 * @throws {RangeError} when `wordsPerChunk` is not an integer in `[1, 7]`.
 *
 * `truncated` is `true` when the chunk was closed early by reason (b)
 * punctuation, (c) a line break or (d) the width cap while holding **fewer** than
 * `wordsPerChunk` words; it is `false` when the chunk closed by reason (a) at
 * exactly `wordsPerChunk` words.
 */
export function buildChunks(
	tokens: readonly Token[],
	wordsPerChunk: number,
): Chunk[] {
	const size = assertChunkSize(wordsPerChunk);

	const chunks: Chunk[] = [];
	let active: Token[] = [];
	/** Rendered length of `active` including the single spaces between words. */
	let activeChars = 0;

	for (const token of tokens) {
		const tokenChars = codePointLength(token.text);
		const projected =
			active.length === 0 ? tokenChars : activeChars + 1 + tokenChars;

		// Rule (d), look-ahead: close before the token that would overflow.
		if (active.length > 0 && projected > MAX_CHUNK_CHARS) {
			chunks.push(toChunk(active, "width"));
			active = [];
			activeChars = 0;
		}

		active.push(token);
		activeChars =
			active.length === 1 ? tokenChars : activeChars + 1 + tokenChars;

		// Rules (a), (b), (c).
		const reason = closeReasonAfter(active.length, token, size);
		if (reason !== null) {
			chunks.push(toChunk(active, reason));
			active = [];
			activeChars = 0;
		}
	}

	if (active.length > 0) {
		chunks.push(toChunk(active, "end"));
	}

	return chunks;
}

/**
 * Return the chunk index containing `tokenIndex`.
 * If `tokenIndex` is <= first chunk's start, returns 0.
 * If `tokenIndex` is >= last chunk's start, returns the last chunk's index (or chunk containing it).
 * For empty chunks array, returns 0.
 */
export function findChunkIndexForToken(
	chunks: readonly Chunk[],
	tokenIndex: number,
): number {
	if (chunks.length === 0) return 0;
	if (tokenIndex <= (chunks[0]?.startIndex ?? 0)) return 0;

	let low = 0;
	let high = chunks.length - 1;
	let best = 0;

	while (low <= high) {
		const mid = (low + high) >> 1;
		const chunk = chunks[mid];
		if (chunk !== undefined && chunk.startIndex <= tokenIndex) {
			best = mid;
			low = mid + 1;
		} else {
			high = mid - 1;
		}
	}

	return best;
}

/**
 * Return the starting token index of the chunk at `chunkIndex`.
 * Clamps `chunkIndex` into `[0, chunks.length - 1]`.
 */
export function getTokenIndexForChunk(
	chunks: readonly Chunk[],
	chunkIndex: number,
): number {
	if (chunks.length === 0) return 0;
	const clamped = Math.max(0, Math.min(chunks.length - 1, chunkIndex));
	return chunks[clamped]?.startIndex ?? 0;
}
