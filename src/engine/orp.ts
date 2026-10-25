/**
 * ORP (Optimal Recognition Point) math and highlight-mode geometries.
 *
 * The pivot is the single character pinned to a fixed vertical reticle line in
 * the three-column anti-jitter grid, so two invariants hold in every mode:
 *
 * 1. `pivotChar` is exactly one Unicode **code point** — an astral character
 *    survives intact, never half a surrogate pair.
 * 2. The pivot is never whitespace, because a space has no recognisable glyph
 *    to fixate and would let the reticle sit idle.
 *
 * Every offset in this module — `pivotIndex` and each `bionicRanges` entry — is
 * a code-point offset into `chunk.text`, never a UTF-16 index. Code-point
 * indexing is therefore derived from `[...text]` throughout and never from
 * `String.prototype.substring` / `charAt` / `length`.
 */

import type { Chunk, HighlightMode, PivotGeometry } from './types.js';

/** `⌊0.30 × L⌋` pivot rule for words of 14 characters or more. */
const ORP_LONG_WORD_RATIO = 0.3;

/** Fraction of a word's letters that the bionic prefix bolds. */
const BIONIC_PREFIX_RATIO = 0.35;

/** Matches any whitespace, including tabs and non-breaking spaces. */
const WHITESPACE = /\s/u;

/**
 * Unicode letters only. Marks, digits and punctuation are excluded so a word's
 * bold prefix always starts and ends on a real glyph, and so trailing sentence
 * punctuation (`.`, `,`, `—`) stays unbolded.
 */
const LETTER = /\p{L}/u;

/** One non-whitespace run of `chunk.text`, as code-point offsets. */
interface WordSpan {
  /** Inclusive code-point offset of the first character. */
  readonly start: number;
  /** Exclusive code-point offset one past the last character. */
  readonly end: number;
  /** The word's characters. */
  readonly chars: readonly string[];
}

/**
 * Zero-based pivot index `P(L)` for a trimmed character length `L`.
 *
 * | L      | P             |
 * |--------|---------------|
 * | 1      | 0             |
 * | 2–5    | 1             |
 * | 6–9    | 2             |
 * | 10–13  | 3             |
 * | >= 14  | `⌊0.30 × L⌋`  |
 *
 * @param length Trimmed character length of the word or chunk. Values below 1
 * are clamped to 0 rather than rejected, so an empty chunk degrades to a
 * pivot at index 0 instead of producing `NaN` or a negative index.
 */
export function orpPivotIndex(length: number): number {
  if (!(length >= 1)) return 0;
  if (length === 1) return 0;
  if (length <= 5) return 1;
  if (length <= 9) return 2;
  if (length <= 13) return 3;
  return Math.floor(ORP_LONG_WORD_RATIO * length);
}

/**
 * Split code points into non-whitespace word runs.
 *
 * Word boundaries come from the rendered text rather than from `chunk.tokens`,
 * so a chunk whose tokens disagree with its text still produces a geometry that
 * matches what the user actually sees.
 */
function wordSpans(chars: readonly string[]): readonly WordSpan[] {
  const spans: { start: number; end: number; chars: string[] }[] = [];
  let start = -1;

  for (let i = 0; i < chars.length; i += 1) {
    const char = chars[i];
    if (char === undefined) continue;
    if (WHITESPACE.test(char)) {
      if (start >= 0) {
        spans.push({ start, end: i, chars: chars.slice(start, i) });
        start = -1;
      }
      continue;
    }
    if (start < 0) start = i;
  }

  if (start >= 0) spans.push({ start, end: chars.length, chars: chars.slice(start) });
  return spans;
}

/**
 * Index of the last letter of a word, or `-1` when the word has no letters.
 * Used as an exclusive upper bound so the final letter is never bolded — that
 * is what makes a 1-letter word produce an empty (therefore omitted) range.
 */
function lastLetterIndex(word: WordSpan): number {
  for (let i = word.chars.length - 1; i >= 0; i -= 1) {
    const char = word.chars[i];
    if (char !== undefined && LETTER.test(char)) return word.start + i;
  }
  return -1;
}

/** First code-point offset of a letter in a word, or `-1` when it has none. */
function firstLetterIndex(word: WordSpan): number {
  for (let i = 0; i < word.chars.length; i += 1) {
    const char = word.chars[i];
    if (char !== undefined && LETTER.test(char)) return word.start + i;
  }
  return -1;
}

/**
 * Bionic prefix range for one word: the leading `⌈0.35 × letters⌉` letters as
 * a `[start, end)` code-point span, clamped to end just before the word's last
 * letter.
 *
 * @returns The range, or `undefined` when the word carries no letters or the
 * bold count rounds away to nothing — empty ranges are omitted rather than
 * emitted as degenerate `[n, n]` spans.
 */
function bionicRange(word: WordSpan): readonly [number, number] | undefined {
  const start = firstLetterIndex(word);
  const last = lastLetterIndex(word);
  if (start < 0 || last < 0) return undefined;

  const letterCount = [...word.chars].filter((char) => LETTER.test(char)).length;
  const boldCount = Math.ceil(BIONIC_PREFIX_RATIO * letterCount);
  const end = Math.min(start + boldCount, last);
  if (end <= start) return undefined;

  return [start, end] as const;
}

/** Bionic ranges for every word, or for every word after the first. */
function bionicRanges(
  words: readonly WordSpan[],
  skipFirst: boolean,
): readonly (readonly [number, number])[] {
  const ranges: (readonly [number, number])[] = [];
  const startAt = skipFirst ? 1 : 0;
  for (let i = startAt; i < words.length; i += 1) {
    const word = words[i];
    if (word === undefined) continue;
    const range = bionicRange(word);
    if (range !== undefined) ranges.push(range);
  }
  return ranges;
}

/**
 * Pivot for the `orp` family of modes: `P(L)` of the **first content word**,
 * anchored at its start offset. Multi-word chunks deliberately anchor on the
 * first word rather than the phrase, so the eye always re-enters each chunk at
 * the left anchor and the reticle keeps a fixed relationship to the phrase
 * start.
 */
function anchoredPivotIndex(words: readonly WordSpan[]): number {
  const first = words[0];
  if (first === undefined) return 0;
  const pivot = orpPivotIndex(first.chars.length);
  return clamp(pivot, 0, first.end - 1);
}

/**
 * Pivot for `phrase-center`: `P(L)` over the combined chunk length, nudged off
 * whitespace. Forward first, so the pivot stays as close to the ideal spot as
 * the text allows; backward only when the chunk ends in whitespace and there is
 * no character left to move onto.
 */
function phraseCenterPivotIndex(chars: readonly string[], length: number): number {
  if (chars.length === 0) return 0;

  const ideal = clamp(orpPivotIndex(length), 0, chars.length - 1);
  const idealChar = chars[ideal];
  if (idealChar === undefined || !WHITESPACE.test(idealChar)) return ideal;

  for (let i = ideal + 1; i < chars.length; i += 1) {
    const char = chars[i];
    if (char !== undefined && !WHITESPACE.test(char)) return i;
  }
  for (let i = ideal - 1; i >= 0; i -= 1) {
    const char = chars[i];
    if (char !== undefined && !WHITESPACE.test(char)) return i;
  }
  return ideal;
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

/**
 * Resolve a chunk to its pivot geometry for a highlight mode.
 *
 * - `orp` (default) — reticle on the first word's ORP, nothing bolded.
 * - `phrase-center` — reticle on `P(L)` of the whole chunk, shifted off spaces.
 * - `bionic` — reticle as `orp`, plus a bold prefix on every word.
 * - `hybrid` — reticle as `orp`, bold prefix on every word *after* the first
 *   (the first word's own ORP letter already carries the highlight).
 * - `uniform` — reticle as `orp`, nothing bolded.
 *
 * @param chunk The rendered frame.
 * @param mode One of {@link HighlightMode}.
 * @returns `pre + pivotChar + post` always reproduces `chunk.text` exactly,
 * and `pivotChar` is a single code point that is never whitespace.
 */
export function resolvePivot(chunk: Chunk, mode: HighlightMode): PivotGeometry {
  const chars = [...chunk.text];
  const words = wordSpans(chars);

  const pivotIndex =
    mode === 'phrase-center'
      ? phraseCenterPivotIndex(chars, chunk.charLength)
      : anchoredPivotIndex(words);

  const pivotChar = chars[pivotIndex] ?? '';
  const ranges =
    mode === 'bionic'
      ? bionicRanges(words, false)
      : mode === 'hybrid'
        ? bionicRanges(words, true)
        : [];

  return {
    pivotIndex,
    pre: chars.slice(0, pivotIndex).join(''),
    pivotChar,
    post: chars.slice(pivotIndex + 1).join(''),
    bionicRanges: ranges,
  };
}
