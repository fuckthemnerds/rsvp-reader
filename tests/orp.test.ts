import { describe, expect, it } from 'vitest';
import { HIGHLIGHT_MODES } from '../src/engine/types';
import type {
  Chunk,
  HighlightMode,
  PivotGeometry,
  PunctuationKind,
  Token,
} from '../src/engine/types';
import { orpPivotIndex, resolvePivot } from '../src/engine/orp';

function makeToken(text: string, index: number, punctuation: PunctuationKind = 'none'): Token {
  return {
    text,
    charLength: [...text].length,
    syllableCount: 1,
    punctuation,
    endsLine: false,
    paragraphEnd: false,
    index,
    locator: { kind: 'cfi', cfi: `/6/${index * 4}` },
  };
}

function makeChunk(words: readonly string[], text?: string): Chunk {
  const tokens = words.map((word, index) => makeToken(word, index));
  const chunkText = text ?? words.join(' ');
  return {
    tokens,
    startIndex: tokens[0]?.index ?? 0,
    text: chunkText,
    charLength: [...chunkText].length,
    wordCount: tokens.length,
    truncated: false,
  };
}

const THREE_WORD = makeChunk(['quick', 'brown', 'fox']);
const SINGLE_WORD = makeChunk(['reading']);
const MIXED = makeChunk(['Hello,', 'world.', 'Yes'], 'Hello,  world.   Yes');

/** Every mode must reconstruct the chunk, keep a single non-blank pivot char, and stay in bounds. */
function expectConsistent(geometry: PivotGeometry, chunk: Chunk): void {
  expect(geometry.pre + geometry.pivotChar + geometry.post).toBe(chunk.text);
  expect([...geometry.pivotChar].length).toBeLessThanOrEqual(1);
  expect(geometry.pivotChar).not.toMatch(/\s/u);
  expect(geometry.pre).toBe([...chunk.text].slice(0, geometry.pivotIndex).join(''));
  for (const [start, end] of geometry.bionicRanges) {
    expect(end).toBeGreaterThan(start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeLessThanOrEqual([...chunk.text].length);
  }
}

describe('orpPivotIndex', () => {
  it.each([
    { length: 1, expected: 0 },
    { length: 2, expected: 1 },
    { length: 3, expected: 1 },
    { length: 4, expected: 1 },
    { length: 5, expected: 1 },
    { length: 6, expected: 2 },
    { length: 7, expected: 2 },
    { length: 8, expected: 2 },
    { length: 9, expected: 2 },
    { length: 10, expected: 3 },
    { length: 11, expected: 3 },
    { length: 12, expected: 3 },
    { length: 13, expected: 3 },
  ])('maps L=$length to P=$expected', ({ length, expected }) => {
    expect(orpPivotIndex(length)).toBe(expected);
  });

  it.each([
    { length: 14, expected: 4 },
    { length: 19, expected: 5 },
    { length: 20, expected: 6 },
    { length: 33, expected: 9 },
    { length: 34, expected: 10 },
  ])('applies floor(0.30 * L) at L=$length -> $expected', ({ length, expected }) => {
    expect(orpPivotIndex(length)).toBe(expected);
  });

  it.each([
    { length: 15, expected: 4 },
    { length: 25, expected: 7 },
    { length: 40, expected: 12 },
    { length: 100, expected: 30 },
  ])('holds floor(0.30 * L) above the boundary at L=$length', ({ length, expected }) => {
    expect(orpPivotIndex(length)).toBe(expected);
  });

  it('clamps empty and negative lengths to 0', () => {
    expect(orpPivotIndex(0)).toBe(0);
    expect(orpPivotIndex(-1)).toBe(0);
    expect(orpPivotIndex(-99)).toBe(0);
    expect(orpPivotIndex(Number.NaN)).toBe(0);
  });
});

describe('resolvePivot: orp', () => {
  it('anchors a single-word chunk on that word ORP', () => {
    const geometry = resolvePivot(SINGLE_WORD, 'orp');
    expect(geometry.pivotIndex).toBe(2);
    expect(geometry.pivotChar).toBe('a');
    expectConsistent(geometry, SINGLE_WORD);
  });

  it('anchors a multi-word chunk on the FIRST word ORP, not the phrase', () => {
    const geometry = resolvePivot(THREE_WORD, 'orp');
    expect(geometry.pivotIndex).toBe(1);
    expect(geometry.pivotChar).toBe('u');
    expect(geometry.pre).toBe('q');
    expect(geometry.post).toBe('ick brown fox');
    expectConsistent(geometry, THREE_WORD);
  });

  it('never bolds anything', () => {
    expect(resolvePivot(THREE_WORD, 'orp').bionicRanges).toEqual([]);
  });
});

describe('resolvePivot: phrase-center', () => {
  it('uses the combined chunk length when the pivot lands on a letter', () => {
    const geometry = resolvePivot(THREE_WORD, 'phrase-center');
    expect(geometry.pivotIndex).toBe(4);
    expect(geometry.pivotChar).toBe('k');
    expectConsistent(geometry, THREE_WORD);
  });

  it('shifts forward off a space', () => {
    const chunk = makeChunk(['one', 'two', 'three']);
    const geometry = resolvePivot(chunk, 'phrase-center');
    expect(geometry.pivotIndex).toBe(4);
    expect(geometry.pivotChar).toBe('t');
    expectConsistent(geometry, chunk);
  });

  it('shifts forward across a run of multiple spaces', () => {
    const chunk = makeChunk(['ab', 'cdef'], 'ab  cdef');
    const geometry = resolvePivot(chunk, 'phrase-center');
    expect(geometry.pivotIndex).toBe(4);
    expect(geometry.pivotChar).toBe('c');
    expectConsistent(geometry, chunk);
  });

  it('shifts backward when the ideal pivot sits in trailing whitespace', () => {
    const chunk = makeChunk(['ab'], 'ab    ');
    const geometry = resolvePivot(chunk, 'phrase-center');
    expect(geometry.pivotIndex).toBe(1);
    expect(geometry.pivotChar).toBe('b');
    expectConsistent(geometry, chunk);
  });

  it('never bolds anything', () => {
    expect(resolvePivot(THREE_WORD, 'phrase-center').bionicRanges).toEqual([]);
  });
});

describe('resolvePivot: bionic', () => {
  it('bolds the leading 35% of every word', () => {
    const chunk = makeChunk(['speedy', 'reader', 'today']);
    const geometry = resolvePivot(chunk, 'bionic');
    expect(geometry.bionicRanges).toEqual([
      [0, 3],
      [7, 10],
      [14, 16],
    ]);
    expect([...chunk.text].slice(0, 3).join('')).toBe('spe');
    expect([...chunk.text].slice(7, 10).join('')).toBe('rea');
    expect([...chunk.text].slice(14, 16).join('')).toBe('to');
    expectConsistent(geometry, chunk);
  });

  it('rounds the bold count up, not down', () => {
    // 12 letters -> 4.2 letters -> 5, and 5 letters -> 1.75 -> 2.
    const chunk = makeChunk(['unbelievable', 'today']);
    const geometry = resolvePivot(chunk, 'bionic');
    expect(geometry.bionicRanges).toEqual([
      [0, 5],
      [13, 15],
    ]);
    expectConsistent(geometry, chunk);
  });

  it('omits 1-letter words instead of emitting degenerate ranges', () => {
    const chunk = makeChunk(['a', 'I', 'go', 'on']);
    const geometry = resolvePivot(chunk, 'bionic');
    expect(geometry.bionicRanges).toEqual([
      [4, 5],
      [7, 8],
    ]);
    expectConsistent(geometry, chunk);
  });

  it('keeps the reticle on the first word ORP', () => {
    const geometry = resolvePivot(THREE_WORD, 'bionic');
    expect(geometry.pivotIndex).toBe(1);
    expect(geometry.pivotChar).toBe('u');
    expectConsistent(geometry, THREE_WORD);
  });
});

describe('resolvePivot: hybrid', () => {
  it('bolds only the words after the first', () => {
    const chunk = makeChunk(['speedy', 'reader', 'today']);
    const geometry = resolvePivot(chunk, 'hybrid');
    expect(geometry.bionicRanges).toEqual([
      [7, 10],
      [14, 16],
    ]);
    expectConsistent(geometry, chunk);
  });

  it('has no ranges at all on a single-word chunk', () => {
    expect(resolvePivot(SINGLE_WORD, 'hybrid').bionicRanges).toEqual([]);
  });

  it('keeps the reticle on the first word ORP', () => {
    const geometry = resolvePivot(THREE_WORD, 'hybrid');
    expect(geometry.pivotIndex).toBe(1);
    expectConsistent(geometry, THREE_WORD);
  });
});

describe('resolvePivot: uniform', () => {
  it('keeps the reticle on the first word ORP with no bolding', () => {
    const geometry = resolvePivot(THREE_WORD, 'uniform');
    expect(geometry.pivotIndex).toBe(1);
    expect(geometry.pivotChar).toBe('u');
    expect(geometry.bionicRanges).toEqual([]);
    expectConsistent(geometry, THREE_WORD);
  });
});

describe('resolvePivot: invariants across every mode', () => {
  const fixtures: readonly (readonly [string, Chunk])[] = [
    ['single word', SINGLE_WORD],
    ['three words', THREE_WORD],
    ['mixed punctuation and spacing', MIXED],
    ['one long word', makeChunk(['extraordinarily'])],
    ['astral pivot', makeChunk(['a\u{1F31F}b', 'cd'], 'a\u{1F31F}b cd')],
    ['empty chunk', makeChunk([])],
  ];

  for (const [label, chunk] of fixtures) {
    it(`keeps the pivot on a single non-whitespace code point — ${label}`, () => {
      for (const mode of HIGHLIGHT_MODES) {
        const geometry = resolvePivot(chunk, mode);
        expect(geometry.pre + geometry.pivotChar + geometry.post).toBe(chunk.text);
        expect([...geometry.pivotChar].length).toBeLessThanOrEqual(1);
        expect(geometry.pivotChar).not.toMatch(/\s/u);
        expect(geometry.pivotIndex).toBeGreaterThanOrEqual(0);
      }
    });
  }

  it('never lands on whitespace in the mixed punctuation fixture', () => {
    const expected: readonly [HighlightMode, number][] = [
      ['orp', 2],
      ['phrase-center', 8],
      ['bionic', 2],
      ['hybrid', 2],
      ['uniform', 2],
    ];
    for (const [mode, pivotIndex] of expected) {
      const geometry = resolvePivot(MIXED, mode);
      expect(geometry.pivotIndex).toBe(pivotIndex);
      expectConsistent(geometry, MIXED);
    }
    expect(resolvePivot(MIXED, 'bionic').bionicRanges).toEqual([
      [0, 2],
      [8, 10],
      [17, 19],
    ]);
  });

  it('keeps a whole astral code point as the pivot character', () => {
    const chunk = makeChunk(['a\u{1F31F}b', 'cd'], 'a\u{1F31F}b cd');
    const geometry = resolvePivot(chunk, 'orp');
    expect(geometry.pivotIndex).toBe(1);
    expect(geometry.pivotChar).toBe('\u{1F31F}');
    expect(geometry.pivotChar).toHaveLength(2);
    expect([...geometry.pivotChar]).toHaveLength(1);
    expect(geometry.pre).toBe('a');
    expect(geometry.post).toBe('b cd');
    expectConsistent(geometry, chunk);
  });

  it('resolves an empty chunk without throwing', () => {
    const chunk = makeChunk([]);
    for (const mode of HIGHLIGHT_MODES) {
      const geometry = resolvePivot(chunk, mode);
      expect(geometry.pivotIndex).toBe(0);
      expect(geometry.pivotChar).toBe('');
      expect(geometry.bionicRanges).toEqual([]);
      expectConsistent(geometry, chunk);
    }
  });
});
