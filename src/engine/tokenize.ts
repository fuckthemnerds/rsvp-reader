// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * RSVP tokenizer.
 *
 * Word boundaries come from `Intl.Segmenter`, never from `split(' ')`. The
 * segmenter is script-aware (Latin, Cyrillic, Arabic, Hebrew, CJK) and is
 * backed by ICU, so it is the only thing here that decides where a word
 * starts and ends.
 *
 * Two things this module does *on top of* the segmenter, and why:
 *
 * 1. **CJK runs are exploded per character.** ICU's default Han word
 *    dictionary groups `日本語` into a single word-like segment. RSVP needs one
 *    fixation per character in Han/Kana/Fullwidth text, otherwise a three
 *    character "word" flashes for one frame and the reader cannot resolve it.
 *    So any word-like segment containing a CJK code point is re-split into
 *    single characters.
 * 2. **Trailing punctuation is classified from the source, not from a naive
 *    `split`.** ICU normally emits trailing `.`/`,`/`—` as their own
 *    non-word-like segments, so the mark is often *outside* the word-like
 *    segment. Classification therefore reads the raw source immediately after
 *    the token (skipping closing quotes/brackets), and additionally strips a
 *    mark off the tail of the surface form for segmenters that keep it
 *    attached. Either route yields the same `PunctuationKind`.
 *
 * Deliberate limitations, documented rather than hidden:
 *
 * - CJK full stops (`。`) and ideographic commas (`、`) are not in the
 *   classified punctuation set, so a token before them is `none`. The chunk
 *   builder owns chunk boundaries; this module only reports what the spec
 *   classifies.
 * - `syllableCount` is a heuristic, not a dictionary lookup (see
 *   {@link estimateSyllables}).
 */

import type { PunctuationKind, SourceLocator, Token } from "./types";

/**
 * One paragraph of already-extracted source text plus where it came from.
 *
 * Callers (EPUB/DOM, PDF spatial normalizer, Readability output) supply the
 * text and the locator; this module never re-reads the original document.
 */
export interface ParagraphInput {
	readonly text: string;
	readonly locator: SourceLocator;
}

/**
 * One segmenter-created word boundary, in real offsets into the paragraph.
 *
 * `end` is a UTF-16 offset *into the paragraph text* (what `segment.index`
 * uses), not a code-point index.
 */
interface WordUnit {
	readonly text: string;
	readonly start: number;
	readonly end: number;
}

/** Trailing marks that close a sentence. */
const SENTENCE_MARKS = new Set([".", "!", "?", ":"]);

/** Trailing marks that close a clause. */
const CLAUSE_MARKS = new Set([",", ";", "\u2014"]);

/**
 * Closing quotes and brackets. They are removed from a token's tail but never
 * decide the classification: `end."` and `"end.` are both `sentence` with text
 * `end`.
 */
const CLOSING_CHARS = new Set([
	'"',
	"'",
	")",
	"]",
	"}",
	"\u00bb",
	"\u201d",
	"\u2019",
]);

/**
 * One `Intl.Segmenter` for the whole process: constructing one is the
 * expensive part, segmenting is cheap. Module scope, never per call.
 */
const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });

/**
 * CJK / Kana / Fullwidth code point ranges.
 *
 * The first range starts at U+3000 (ideographic space) so it covers the whole
 * CJK block (Hiragana U+3040-, Katakana U+30A0-, CJK ideographs U+4E00-), the
 * second is the compatibility ideograph block, the third is Fullwidth and
 * Halfwidth forms.
 */
const isCjkCodePoint = (codePoint: number): boolean =>
	(codePoint >= 0x3000 && codePoint <= 0x9fff) ||
	(codePoint >= 0xf900 && codePoint <= 0xfaff) ||
	(codePoint >= 0xff00 && codePoint <= 0xffef);

const isCjk = (char: string): boolean => {
	const codePoint = char.codePointAt(0);
	return codePoint !== undefined && isCjkCodePoint(codePoint);
};

const isClassifiedMark = (char: string): boolean =>
	SENTENCE_MARKS.has(char) || CLAUSE_MARKS.has(char);

const containsLineBreak = (text: string): boolean =>
	text.includes("\n") || text.includes("\r");

const isClosingChar = (char: string): boolean => CLOSING_CHARS.has(char);

/**
 * Strips trailing closing chars then a trailing run of classified marks off a
 * surface form.
 *
 * `mark` is the *last* mark of the run, which is the one that classifies the
 * token (`end?!` is a sentence, not a clause). The whole run is removed so the
 * token text stays a word and does not leak `...` into the viewport.
 */
const stripTrailingMarks = (
	surface: string,
): { readonly body: string; readonly mark: string | undefined } => {
	let markEnd = surface.length;
	while (markEnd > 0 && isClosingChar(surface.charAt(markEnd - 1)))
		markEnd -= 1;
	let mark: string | undefined;
	while (markEnd > 0 && isClassifiedMark(surface.charAt(markEnd - 1))) {
		mark = surface.charAt(markEnd - 1);
		markEnd -= 1;
	}
	return { body: surface.slice(0, markEnd), mark };
};

const punctuationFromMark = (mark: string): PunctuationKind | undefined => {
	if (SENTENCE_MARKS.has(mark)) return "sentence";
	if (CLAUSE_MARKS.has(mark)) return "clause";
	return undefined;
};

/**
 * Classifies the punctuation sitting immediately after `from` in the raw
 * paragraph, skipping closing quotes/brackets so `word")` still reads as a
 * sentence. Only *adjacent* marks count: punctuation separated from the word by
 * a space or a newline is not trailing punctuation, and the line break is
 * reported through `endsLine` instead.
 */
const classifyFromSource = (
	source: string,
	from: number,
): { readonly kind: PunctuationKind; readonly mark: string } | undefined => {
	let i = from;
	while (i < source.length && isClosingChar(source.charAt(i))) i += 1;
	const char = source.charAt(i);
	if (char === "") return undefined;
	const kind = punctuationFromMark(char);
	return kind ? { kind, mark: char } : undefined;
};

/**
 * Segmenter word boundaries for one paragraph, with CJK runs exploded per
 * character. Empty and whitespace-only paragraphs yield zero units.
 */
const buildWordUnits = (text: string): WordUnit[] => {
	const units: WordUnit[] = [];
	for (const segment of segmenter.segment(text)) {
		if (!segment.isWordLike) continue;
		const chars = [...segment.segment];
		const hasCjk = chars.some(isCjk);
		if (!hasCjk) {
			units.push({
				text: segment.segment,
				start: segment.index,
				end: segment.index + segment.segment.length,
			});
			continue;
		}
		let offset = segment.index;
		for (const char of chars) {
			units.push({ text: char, start: offset, end: offset + char.length });
			offset += char.length;
		}
	}
	return units;
};

/** Vowel letters for the syllable heuristic: Latin plus Cyrillic. */
const VOWEL_LETTERS = new Set([
	"a",
	"e",
	"i",
	"o",
	"u",
	"y",
	"\u0430",
	"\u0435",
	"\u0451",
	"\u0438",
	"\u043e",
	"\u0443",
	"\u044b",
	"\u044d",
	"\u044e",
	"\u044f",
]);

/**
 * Estimates how many syllables `word` has.
 *
 * This is a **heuristic, not a dictionary lookup.** It exists because the
 * cadence controller needs a cheap per-token cost signal, and because the
 * tokenizer must not depend on a pronunciation dictionary for scripts that
 * have none. Expect it to be wrong on English words whose spelling hides their
 * syllables. Rules, in order:
 *
 * - CJK / Kana / Fullwidth code points count as one syllable each, because
 *   those scripts are close to one mora per character.
 * - Otherwise: count maximal runs of vowel letters (`a e i o u y`, case
 *   insensitive, plus Cyrillic `а е ё и о у ы э ю я`), i.e. vowel *groups*,
 *   not vowel letters. Diphthongs and clusters therefore cost one.
 * - A word ending in a silent Latin `e` with more than one vowel group adds
 *   one. This over-counts `-ake`/`-ide` style words (`make` scores 3, real
 *   answer 1). The rule is kept because it is the engine's locked cadence
 *   heuristic, and the cost of an over-long frame is a slightly slower read
 *   rather than a broken one.
 * - Arabic and Hebrew carry no letters in the vowel set above, so their tokens
 *   collapse to the minimum of 1.
 *
 * The result is never 0 for a non-empty word. An empty string returns 0,
 * because claiming a syllable for nothing would corrupt the cadence average.
 */
export function estimateSyllables(word: string): number {
	const chars = [...word];
	if (chars.length === 0) return 0;

	let syllables = 0;
	let vowelGroups = 0;
	let inVowelRun = false;
	let cjkCount = 0;
	let lastLower = "";
	let lastCodePoint = -1;

	for (const char of chars) {
		if (isCjk(char)) {
			cjkCount += 1;
			syllables += 1;
			inVowelRun = false;
			lastLower = "";
			lastCodePoint = -1;
			continue;
		}
		const lower = char.toLowerCase();
		const isVowel = VOWEL_LETTERS.has(lower);
		if (isVowel && !inVowelRun) vowelGroups += 1;
		inVowelRun = isVowel;
		lastLower = lower;
		lastCodePoint = lower.codePointAt(0) ?? -1;
	}

	syllables += vowelGroups;

	// Silent `e` is a Latin phenomenon: Cyrillic `е` is pronounced, so it must
	// not trigger the bonus.
	const endsWithLatinE =
		lastLower === "e" && lastCodePoint >= 0 && lastCodePoint < 0x0400;
	if (cjkCount === 0 && vowelGroups > 1 && endsWithLatinE) syllables += 1;

	return Math.max(1, syllables);
}

/**
 * Tokenizes pre-split paragraphs into one flat, book-wide token array.
 *
 * Every token carries the locator of the paragraph it came from, copied
 * verbatim, so the sync layer can jump straight back to an EPUB CFI or a PDF
 * page offset. `index` runs 0, 1, 2, ... across *all* paragraphs of the call,
 * which makes `tokens[i].index === i` and lets the resume pointer be a single
 * integer per book.
 *
 * @param paragraphs Source paragraphs in reading order.
 * @returns Tokens in reading order. Empty, whitespace-only and
 * punctuation-only paragraphs contribute nothing.
 */
export function tokenizeParagraphs(
	paragraphs: readonly ParagraphInput[],
): Token[] {
	const tokens: Token[] = [];

	for (const paragraph of paragraphs) {
		const units = buildWordUnits(paragraph.text);
		const local: Token[] = [];

		for (let i = 0; i < units.length; i += 1) {
			const unit = units[i];
			if (unit === undefined) continue;
			const next = units[i + 1];

			const stripped = stripTrailingMarks(unit.text);
			// A segment that is nothing but punctuation and closing chars is not a
			// word, so it must not produce an empty token.
			if (stripped.body === "") continue;

			const sourceClassified =
				stripped.mark === undefined
					? classifyFromSource(paragraph.text, unit.end)
					: undefined;
			const punctuation: PunctuationKind =
				punctuationFromMark(stripped.mark ?? "") ??
				sourceClassified?.kind ??
				"none";
			const trailingMark = stripped.mark ?? sourceClassified?.mark;

			local.push({
				text: stripped.body,
				charLength: [...stripped.body].length,
				syllableCount: estimateSyllables(stripped.body),
				punctuation,
				...(trailingMark !== undefined
					? { trailingPunctuation: trailingMark }
					: {}),
				endsLine:
					next !== undefined &&
					containsLineBreak(paragraph.text.slice(unit.end, next.start)),
				paragraphEnd: false,
				index: tokens.length + local.length,
				locator: paragraph.locator,
			});
		}

		const lastIndex = local.length - 1;
		const lastToken = local[lastIndex];
		if (lastToken !== undefined) {
			local[lastIndex] = { ...lastToken, paragraphEnd: true };
			tokens.push(...local);
		}
	}

	return tokens;
}
