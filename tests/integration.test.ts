/**
 * Phase 1 cross-module gate: the only place the real RSVP pipeline runs end to end.
 * Every engine module (tokenize, chunk, orp, cadence, wpm) was developed against its own
 * local fixtures, in isolation from its siblings, so no unit test proves they agree.
 * This file drives one corpus through all five in order and asserts the seams hold.
 */

import { describe, expect, it } from 'vitest';
import type { Chunk, HighlightMode, SourceLocator, Token } from '../src/engine/types';
import { HIGHLIGHT_MODES } from '../src/engine/types';
import type { ParagraphInput } from '../src/engine/tokenize';
import { tokenizeParagraphs } from '../src/engine/tokenize';
import { buildChunks, MAX_CHUNK_CHARS } from '../src/engine/chunk';
import { resolvePivot } from '../src/engine/orp';
import { frameDurationMs } from '../src/engine/cadence';
import { clampWpm, stepWpm, WPM_MAX, WPM_MIN, WPM_STEP } from '../src/engine/wpm';

/** User-selectable words-per-chunk range from the locked spec. */
const CHUNK_SIZES: readonly number[] = [1, 2, 3, 4, 5, 6, 7];

/** Frames 1..10 are the whole ramp window; 11+ stays flat at the fast end. */
const RAMP_FRAMES: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** Every allowed chunk size is also a legal C argument, so clamp it back before use. */
const CHAPTER_CFI = 'epubcfi(/6/14!/4/2';

/** Counts code points, not UTF-16 units — chunk.charLength is specified in code points. */
function countCodePoints(text: string): number {
  return [...text].length;
}

/**
 * Reads a chunk's final token, which every cadence and boundary rule keys off.
 * Throwing instead of asserting keeps the helper total over the `readonly` index access
 * that `noUncheckedIndexedAccess` forces at the call site.
 */
function lastTokenOf(chunk: Chunk): Token {
  const last = chunk.tokens[chunk.tokens.length - 1];
  if (last === undefined) {
    throw new Error(`chunk starting at ${chunk.startIndex} carries no tokens`);
  }
  return last;
}

/**
 * Re-derives the 28-char width close from the public constant instead of trusting
 * `truncated`, so a chunk closed for lack of room is distinguishable from one closed
 * early for punctuation — those are different guarantees in the spec.
 */
function widthCapForcedClose(current: Chunk, next: Chunk | undefined): boolean {
  const nextFirst = next?.tokens[0];
  if (nextFirst === undefined) return false;
  return current.charLength + 1 + countCodePoints(nextFirst.text) > MAX_CHUNK_CHARS;
}

/**
 * One corpus, exercised by every group: em dash, `.` and `!` sentence ends, `,` and `;`
 * clause marks, a colon, a line break inside a paragraph, plus Cyrillic, Hebrew, a CJK
 * run, and a deliberately over-long Latin paragraph that forces the width cap.
 * Locators mix EPUB CFI with a PDF page/char offset because both are shipped formats.
 */
const CORPUS: readonly ParagraphInput[] = [
  {
    text: 'The chrome shimmered—briefly, then vanished.',
    locator: { kind: 'cfi', cfi: `${CHAPTER_CFI}/1` },
  },
  {
    text: 'Speed reading is not a trick; it is a rhythm.\nIt rewards patience!',
    locator: { kind: 'cfi', cfi: `${CHAPTER_CFI}/2` },
  },
  {
    text: 'Remember three rules: split early, pivot once, breathe between paragraphs.',
    locator: { kind: 'cfi', cfi: `${CHAPTER_CFI}/3` },
  },
  {
    text: 'Uncharacteristically long neurophysiological nomenclature confounds naive tokenizers.',
    locator: { kind: 'pdf', page: 12, charOffset: 40_960 },
  },
  {
    text: 'Скорость чтения — это навык, а не набор трюков.',
    locator: { kind: 'cfi', cfi: `${CHAPTER_CFI}/4` },
  },
  {
    text: 'קריאה מהירה היא מיומנות, לא קיצוץ.',
    locator: { kind: 'cfi', cfi: `${CHAPTER_CFI}/5` },
  },
  {
    text: '日本語の速読とEnglishの混在。',
    locator: { kind: 'cfi', cfi: `${CHAPTER_CFI}/6` },
  },
];

/** Tokenized once at module load: tokenization is pure, and every group shares this list. */
const TOKENS: readonly Token[] = tokenizeParagraphs(CORPUS);

/**
 * The 50 -> 1500 speed ladder, walked with the real `stepWpm` control so the cadence
 * monotonicity check travels the same path a user does with the +/- buttons.
 */
function buildWpmLadder(): number[] {
  const ladder: number[] = [];
  let current = clampWpm(WPM_MIN);
  while (current < WPM_MAX) {
    ladder.push(current);
    current = stepWpm(current, 1);
  }
  ladder.push(clampWpm(WPM_MAX));
  return ladder;
}

/** 146 entries: 50, 60, ... 1500. */
const WPM_LADDER: readonly number[] = buildWpmLadder();

/** The corpus must actually contain the punctuation classes the stop rule exists for. */
describe('corpus preconditions', () => {
  it('produces tokens tagged with every punctuation kind and a mid-paragraph line break', () => {
    const kinds = new Set(TOKENS.map((token) => token.punctuation));
    expect(kinds).toContain('sentence');
    expect(kinds).toContain('clause');
    expect(kinds).toContain('none');
    expect(TOKENS.some((token) => token.endsLine)).toBe(true);
    expect(TOKENS.filter((token) => token.paragraphEnd)).toHaveLength(CORPUS.length);
    expect(TOKENS.length).toBeGreaterThan(50);
  });

  it('carries each paragraph locator through to its tokens', () => {
    // Token.index doubles as the sync resume pointer, so the locator must survive tokenizing.
    for (const paragraph of CORPUS) {
      const tokens = TOKENS.filter((token) => token.locator === paragraph.locator);
      expect(tokens.length).toBeGreaterThan(0);
    }
  });
});

for (const size of CHUNK_SIZES) {
  describe(`pipeline at C = ${size}`, () => {
    const chunks: readonly Chunk[] = buildChunks(TOKENS, size);

    it('consumes every token exactly once, in tokenizer order', () => {
      const flattened = chunks.flatMap((chunk) => chunk.tokens.map((token) => token.index));
      expect(flattened).toEqual(TOKENS.map((token) => token.index));
      expect(flattened).toHaveLength(TOKENS.length);
      // startIndex is the sync anchor for the chunk; it must be the chunk's first token.
      for (const chunk of chunks) {
        expect(chunk.startIndex).toBe(chunk.tokens[0]?.index);
      }
    });

    it('emits only non-empty chunks whose text is the tokens joined by single spaces', () => {
      expect(chunks.length).toBeGreaterThan(0);
      for (const chunk of chunks) {
        expect(chunk.wordCount).toBeGreaterThanOrEqual(1);
        expect(chunk.wordCount).toBe(chunk.tokens.length);
        expect(chunk.text).toBe(chunk.tokens.map((token) => token.text).join(' '));
        expect(chunk.charLength).toBe(countCodePoints(chunk.text));
      }
    });

    it('only closes a chunk early on punctuation, a line break, or the width cap', () => {
      // A boundary after a token carrying none of those signals would be an arbitrary cut.
      for (let i = 0; i < chunks.length - 1; i += 1) {
        const current = chunks[i];
        if (current === undefined) continue;
        const next = chunks[i + 1];
        const last = lastTokenOf(current);
        const closedByPunctuation = last.punctuation !== 'none' || last.endsLine === true;
        const closedAtFullSize = current.truncated === false;
        const closedByWidthCap = widthCapForcedClose(current, next);
        expect(
          closedByPunctuation || closedAtFullSize || closedByWidthCap,
          `chunk at ${current.startIndex} ended on "${last.text}" with no reason`,
        ).toBe(true);
      }
      // And the inverse: every short chunk that the width cap did not force must carry a stop signal.
      for (let i = 0; i < chunks.length - 1; i += 1) {
        const current = chunks[i];
        if (current === undefined) continue;
        if (!current.truncated) continue;
        if (widthCapForcedClose(current, chunks[i + 1])) continue;
        const last = lastTokenOf(current);
        expect(
          last.punctuation !== 'none' || last.endsLine === true,
          `chunk at ${current.startIndex} closed short after "${last.text}" without a stop signal`,
        ).toBe(true);
      }
    });

    it('drives cadence positive, ramping down over frames and down over WPM', () => {
      for (const chunk of chunks) {
        const frames = RAMP_FRAMES.map((frame) => frameDurationMs(chunk, 300, frame));
        for (const [i, duration] of frames.entries()) {
          expect(duration).toBeGreaterThan(0);
          const previous = frames[i - 1];
          if (previous !== undefined) {
            expect(previous).toBeGreaterThan(duration);
          }
        }
        const byWpm = WPM_LADDER.map((wpm) => frameDurationMs(chunk, wpm, 1));
        for (const [i, duration] of byWpm.entries()) {
          const previous = byWpm[i - 1];
          if (previous !== undefined) {
            // Duration is ms PER FRAME, so it scales as 1 / wpm: faster reading buys a shorter frame.
            expect(previous).toBeGreaterThan(duration);
          }
        }
      }
    });

    for (const mode of HIGHLIGHT_MODES) {
      it(`splits the real chunk text for ${mode}`, () => {
        const typedMode: HighlightMode = mode;
        for (const chunk of chunks) {
          const codePoints = countCodePoints(chunk.text);
          const geometry = resolvePivot(chunk, typedMode);
          const where = `C=${size} ${typedMode} "${chunk.text}"`;

          // Rebuilt text must be byte-identical, or the viewport would drop or duplicate glyphs.
          expect(geometry.pre + geometry.pivotChar + geometry.post, where).toBe(chunk.text);
          expect([...geometry.pivotChar].length, where).toBe(1);
          expect(geometry.pivotChar, where).toMatch(/\S/u);
          expect(geometry.pivotIndex, where).toBeGreaterThanOrEqual(0);
          expect(geometry.pivotIndex, where).toBeLessThanOrEqual(codePoints - 1);

          let previousEnd = -1;
          for (const range of geometry.bionicRanges) {
            const start = range[0];
            const end = range[1];
            if (start === undefined || end === undefined) {
              throw new Error(`${where}: bionic range is not a [start, end) pair`);
            }
            expect(start, where).toBeGreaterThanOrEqual(0);
            expect(start, where).toBeLessThan(end);
            expect(end, where).toBeLessThanOrEqual(codePoints);
            // Overlapping ranges would double-bold letters in Hybrid.
            expect(start, where).toBeGreaterThanOrEqual(previousEnd);
            previousEnd = end;
          }
        }
      });
    }
  });
}

/**
 * RESOLVED: `T_base` is milliseconds *per frame*, so WPM divides — `baseDurationMs` returns
 * `(60000 / wpm) * wordCount` and frame duration DECREASES as WPM rises. Both this group and
 * group (d) now assert that same direction.
 */
describe('WPM controls against real chunks', () => {
  it('clamps out-of-range entry to the 50..1500 window', () => {
    expect(clampWpm(WPM_MIN - 1)).toBe(WPM_MIN);
    expect(clampWpm(WPM_MAX + 1)).toBe(WPM_MAX);
  });

  it('steps by exactly WPM_STEP and stops at both limits', () => {
    expect(stepWpm(300, 1) - 300).toBe(WPM_STEP);
    expect(300 - stepWpm(300, -1)).toBe(WPM_STEP);
    expect(stepWpm(WPM_MAX, 1)).toBe(WPM_MAX);
    expect(stepWpm(WPM_MIN, -1)).toBe(WPM_MIN);
  });

  /** Anchors the physically correct direction: a 50 WPM frame must outlast a 1500 WPM one. */
  it('holds every chunk longer at WPM_MIN than at WPM_MAX', () => {
    for (const size of CHUNK_SIZES) {
      for (const chunk of buildChunks(TOKENS, size)) {
        for (const frame of RAMP_FRAMES) {
          const slowest = frameDurationMs(chunk, WPM_MIN, frame);
          const fastest = frameDurationMs(chunk, WPM_MAX, frame);
          expect(
            slowest,
            `C=${size} frame=${frame} "${chunk.text}"`,
          ).toBeGreaterThan(fastest);
        }
      }
    }
  });
});

describe('degenerate input', () => {
  it('returns empty results instead of throwing', () => {
    // An empty book must not crash the viewport or the library.
    expect(tokenizeParagraphs([])).toEqual([]);
    expect(buildChunks([], 3)).toEqual([]);
  });
});