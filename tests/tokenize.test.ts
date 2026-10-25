import { describe, expect, it } from 'vitest';

import { estimateSyllables, tokenizeParagraphs } from '../src/engine/tokenize';
import type { ParagraphInput } from '../src/engine/tokenize';
import type { SourceLocator, Token } from '../src/engine/types';

const CFI: SourceLocator = { kind: 'cfi', cfi: 'epubcfi(/6/14!/4/2/1:15)' };
const PDF: SourceLocator = { kind: 'pdf', page: 7, charOffset: 120 };

/** Tokenizes one or more paragraphs, all sharing the CFI locator. */
const tokenize = (...texts: readonly string[]): Token[] =>
  tokenizeParagraphs(texts.map((text): ParagraphInput => ({ text, locator: CFI })));

/** Token surface forms, in order — the quickest way to assert boundaries. */
const surfaces = (tokens: readonly Token[]): readonly string[] => tokens.map((token) => token.text);

/** The one token at `index`; fails loudly when the array is the wrong size. */
const at = (tokens: readonly Token[], index: number): Token => {
  const token = tokens[index];
  expect(token, `expected a token at index ${index}, got ${tokens.length} tokens`).toBeDefined();
  if (token === undefined) throw new Error('unreachable: token was asserted defined');
  return token;
};

describe('Latin tokenization', () => {
  it('splits a plain sentence into its words', () => {
    const tokens = tokenize('The quick brown fox jumps over the lazy dog.');

    expect(tokens).toHaveLength(9);
    expect(surfaces(tokens)).toEqual([
      'The',
      'quick',
      'brown',
      'fox',
      'jumps',
      'over',
      'the',
      'lazy',
      'dog',
    ]);
  });

  it('reports code-point char length and a non-zero syllable count', () => {
    const tokens = tokenize('Café naïve');

    expect(surfaces(tokens)).toEqual(['Café', 'naïve']);
    expect(at(tokens, 0).charLength).toBe(4);
    expect(at(tokens, 1).charLength).toBe(5);
    for (const token of tokens) {
      expect(token.charLength).toBe([...token.text].length);
      expect(token.syllableCount).toBeGreaterThanOrEqual(1);
    }
  });

  it('counts astral characters as one code point each', () => {
    // U+10400 DESERET CAPITAL LETTER LONG I is a surrogate pair (2 UTF-16 units)
    // but exactly one code point.
    const deseret = tokenize('\u{10400} x');
    expect(surfaces(deseret)).toEqual(['\u{10400}', 'x']);
    expect(at(deseret, 0).charLength).toBe(1);

    // Two mathematical bold capitals: 4 UTF-16 units, 2 code points.
    const bold = tokenize('\u{1D400}\u{1D401} y');
    expect(at(bold, 0).text).toBe('\u{1D400}\u{1D401}');
    expect(at(bold, 0).charLength).toBe(2);
  });

  it('keeps internal apostrophes and splits on hyphens', () => {
    expect(surfaces(tokenize('don\u2019t'))).toEqual(['don\u2019t']);
    expect(surfaces(tokenize('well-known'))).toEqual(['well', 'known']);
  });
});

describe('Intl.Segmenter does the segmentation, not split(" ")', () => {
  it('does not merge words split by a non-breaking space', () => {
    // The naive `split(' ')` path would produce a single bogus "word" here.
    expect('one\u00a0two'.split(' ')).toHaveLength(1);

    expect(surfaces(tokenize('one\u00a0two'))).toEqual(['one', 'two']);
  });

  it('keeps a word boundary across repeated non-breaking spaces', () => {
    expect(surfaces(tokenize('A\u00a0\u00a0B'))).toEqual(['A', 'B']);
  });

  it('segments Cyrillic into sane word counts', () => {
    const tokens = tokenize('\u041f\u0440\u0438\u0432\u0435\u0442 \u043c\u0438\u0440');

    expect(surfaces(tokens)).toEqual([
      '\u041f\u0440\u0438\u0432\u0435\u0442',
      '\u043c\u0438\u0440',
    ]);
    expect(at(tokens, 0).charLength).toBe(6);
    expect(at(tokens, 1).charLength).toBe(3);
  });

  it('segments Arabic into sane word counts', () => {
    const tokens = tokenize(
      '\u0645\u0631\u062d\u0628\u0627 \u0628\u0627\u0644\u0639\u0627\u0644\u0645',
    );

    expect(surfaces(tokens)).toEqual([
      '\u0645\u0631\u062d\u0628\u0627',
      '\u0628\u0627\u0644\u0639\u0627\u0644\u0645',
    ]);
    expect(tokens).toHaveLength(2);
  });

  it('segments Hebrew into sane word counts', () => {
    const tokens = tokenize('\u05e9\u05dc\u05d5\u05dd \u05e2\u05d5\u05dc\u05dd');

    expect(surfaces(tokens)).toEqual(['\u05e9\u05dc\u05d5\u05dd', '\u05e2\u05d5\u05dc\u05dd']);
    expect(tokens).toHaveLength(2);
  });
});

describe('CJK is tokenized one character at a time', () => {
  it('explodes the Han/Kana segmenter run into single characters', () => {
    // ICU would hand back `\u65e5\u672c\u8a9e` as ONE word-like segment.
    const tokens = tokenize('\u65e5\u672c\u8a9e\u306e\u30c6\u30ad\u30b9\u30c8');

    expect(surfaces(tokens)).toEqual([
      '\u65e5',
      '\u672c',
      '\u8a9e',
      '\u306e',
      '\u30c6',
      '\u30ad',
      '\u30b9',
      '\u30c8',
    ]);
    for (const token of tokens) {
      expect(token.charLength).toBe(1);
      expect(token.syllableCount).toBe(1);
    }
  });

  it('explodes fullwidth forms too', () => {
    expect(surfaces(tokenize('\uff21\uff22\uff23'))).toEqual(['\uff21', '\uff22', '\uff23']);
  });

  it('splits mixed latin/CJK runs without gluing scripts together', () => {
    expect(surfaces(tokenize('Mixed\u65e5\u672c\u8a9etext'))).toEqual([
      'Mixed',
      '\u65e5',
      '\u672c',
      '\u8a9e',
      'text',
    ]);
  });

  it('keeps real whitespace between CJK groups', () => {
    expect(tokenize('\u8a9e\u3000\u672c')).toHaveLength(2);
  });
});

describe('trailing punctuation classification', () => {
  it('classifies sentence marks', () => {
    expect(at(tokenize('Wait.'), 0).punctuation).toBe('sentence');
    expect(at(tokenize('Really!'), 0).punctuation).toBe('sentence');
    expect(at(tokenize('What?'), 0).punctuation).toBe('sentence');
    expect(at(tokenize('Time now: go'), 1).punctuation).toBe('sentence');
  });

  it('classifies clause marks', () => {
    expect(at(tokenize('Well, yes'), 0).punctuation).toBe('clause');
    expect(at(tokenize('Big; small'), 0).punctuation).toBe('clause');
    expect(at(tokenize('word\u2014next'), 0).punctuation).toBe('clause');
  });

  it('classifies a bare word as none', () => {
    expect(at(tokenize('plain word'), 0).punctuation).toBe('none');
    expect(at(tokenize('plain word'), 1).punctuation).toBe('none');
  });

  it('strips the mark off the token text', () => {
    expect(surfaces(tokenize('Wait. Really! What? Well, yes; done\u2014next.'))).toEqual([
      'Wait',
      'Really',
      'What',
      'Well',
      'yes',
      'done',
      'next',
    ]);
  });

  it('does not classify punctuation separated from the word by a space', () => {
    const tokens = tokenize('word .');
    expect(at(tokens, 0).punctuation).toBe('none');
    expect(tokens).toHaveLength(1);
  });

  it('treats an ellipsis and mixed mark runs as one sentence', () => {
    expect(at(tokenize('end...'), 0).punctuation).toBe('sentence');
    expect(surfaces(tokenize('end...'))).toEqual(['end']);
    expect(at(tokenize('end?!'), 0).punctuation).toBe('sentence');
    expect(surfaces(tokenize('end?!'))).toEqual(['end']);
  });

  it('keeps an internal mark inside the token text', () => {
    expect(surfaces(tokenize('U.S.A.'))).toEqual(['U.S.A']);
    expect(at(tokenize('U.S.A.'), 0).punctuation).toBe('sentence');
  });
});

describe('closing quotes and brackets', () => {
  it('preserves the classification after a closing quote', () => {
    const tokens = tokenize('She replied "stop!" today');

    expect(surfaces(tokens)).toEqual(['She', 'replied', 'stop', 'today']);
    expect(at(tokens, 2).punctuation).toBe('sentence');
    expect(at(tokens, 2).charLength).toBe(4);
  });

  it('handles both the opening-quote-first and closing-quote-last forms', () => {
    // `end."` — mark first, closer after it.
    expect(surfaces(tokenize('end."'))).toEqual(['end']);
    expect(at(tokenize('end."'), 0).punctuation).toBe('sentence');
  });

  it('does not let a bare closing bracket invent a class', () => {
    const tokens = tokenize('Hello) world');
    expect(surfaces(tokens)).toEqual(['Hello', 'world']);
    expect(at(tokens, 0).punctuation).toBe('none');
  });

  it('skips several closing chars to find the mark', () => {
    const tokens = tokenize('end.)"\'');
    expect(surfaces(tokens)).toEqual(['end']);
    expect(at(tokens, 0).punctuation).toBe('sentence');
  });

  it('leaves a leading opener out of the token text', () => {
    // ICU emits `\u201c` and `\u201d` as their own non-word-like segments, so an
    // opener can never reach the surface form. Assert the real behaviour.
    expect(surfaces(tokenize('\u201cHello\u201d'))).toEqual(['Hello']);
    expect(surfaces(tokenize('\u00abBonjour\u00bb'))).toEqual(['Bonjour']);
  });

  it('produces no token for punctuation-only input', () => {
    expect(tokenize('...')).toEqual([]);
    expect(tokenize('\u2014\u201c\u201d')).toEqual([]);
  });
});

describe('endsLine', () => {
  it('is true only for the token a newline follows', () => {
    const tokens = tokenize('alpha beta\ngamma delta');

    expect(tokens.map((token) => token.endsLine)).toEqual([false, true, false, false]);
  });

  it('handles CRLF line breaks', () => {
    const tokens = tokenize('alpha beta\r\ngamma');

    expect(tokens.map((token) => token.endsLine)).toEqual([false, true, false]);
  });

  it('still sees the line break when a sentence mark sits between', () => {
    const tokens = tokenize('Stop.\nGo');

    expect(at(tokens, 0).punctuation).toBe('sentence');
    expect(at(tokens, 0).endsLine).toBe(true);
  });

  it('is false for the last token of a paragraph', () => {
    const tokens = tokenize('only');

    expect(at(tokens, 0).endsLine).toBe(false);
  });

  it('sees a hard line break between CJK characters', () => {
    const tokens = tokenize('\u65e5\n\u672c');

    expect(tokens.map((token) => token.endsLine)).toEqual([true, false]);
  });
});

describe('paragraph structure', () => {
  it('marks paragraphEnd on the last token of each paragraph only', () => {
    const tokens = tokenize('one two', 'three four five');

    expect(tokens).toHaveLength(5);
    expect(tokens.map((token) => token.paragraphEnd)).toEqual([false, true, false, false, true]);
  });

  it('keeps index sequential across paragraph boundaries', () => {
    const tokens = tokenize('one two', 'three', 'four five six seven');

    expect(tokens.map((token) => token.index)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    tokens.forEach((token, position) => {
      expect(token.index).toBe(position);
    });
  });

  it('yields nothing for empty or whitespace-only paragraphs', () => {
    expect(tokenize('')).toEqual([]);
    expect(tokenize('   ')).toEqual([]);
    expect(tokenize('\n\t\r')).toEqual([]);
    expect(tokenize('real text', '', '   ', 'more text')).toHaveLength(4);
  });

  it('yields nothing for an empty paragraph list', () => {
    expect(tokenizeParagraphs([])).toEqual([]);
  });
});

describe('locators', () => {
  it('copies an EPUB CFI locator verbatim onto every token', () => {
    const tokens = tokenizeParagraphs([
      { text: 'alpha beta', locator: CFI },
      { text: 'gamma', locator: CFI },
    ]);

    expect(tokens).toHaveLength(3);
    for (const token of tokens) {
      expect(token.locator).toBe(CFI);
      expect(token.locator).toEqual({ kind: 'cfi', cfi: 'epubcfi(/6/14!/4/2/1:15)' });
    }
  });

  it('copies a PDF page/offset locator verbatim and keeps it per paragraph', () => {
    const other: SourceLocator = { kind: 'pdf', page: 9, charOffset: 0 };
    const tokens = tokenizeParagraphs([
      { text: 'alpha beta', locator: PDF },
      { text: 'gamma', locator: other },
    ]);

    expect(at(tokens, 0).locator).toEqual({ kind: 'pdf', page: 7, charOffset: 120 });
    expect(at(tokens, 1).locator).toBe(PDF);
    expect(at(tokens, 2).locator).toBe(other);
  });
});

describe('estimateSyllables', () => {
  it('never returns 0 for a non-empty word, in any script', () => {
    const words = [
      'a',
      'i',
      'cat',
      'apple',
      'make',
      'sky',
      'X',
      '3.5',
      '\u041f\u0440\u0438\u0432\u0435\u0442',
      '\u0645\u0631\u062d\u0628\u0627',
      '\u05e9\u05dc\u05d5\u05dd',
      '\u65e5',
    ];

    for (const word of words) {
      expect(estimateSyllables(word), `expected >= 1 for ${word}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('matches the documented known values', () => {
    expect(estimateSyllables('a')).toBe(1);
    expect(estimateSyllables('cat')).toBe(1);
    expect(estimateSyllables('apple')).toBeGreaterThanOrEqual(2);
    expect(estimateSyllables('')).toBe(0);
  });

  it('counts vowel groups, not vowel letters', () => {
    expect(estimateSyllables('cat')).toBe(1);
    expect(estimateSyllables('boat')).toBe(1); // oa is one group
    expect(estimateSyllables('sky')).toBe(1); // y counts as a vowel letter
    // `apple` = two vowel groups (a, e) plus the documented silent-e bonus.
    expect(estimateSyllables('apple')).toBe(3);
  });

  it('adds one for a trailing silent Latin e with more than one vowel group', () => {
    // Documented over-count: `make` scores 3 though a human would say 1. Pinned
    // to the locked cadence heuristic, not to English phonology.
    expect(estimateSyllables('make')).toBe(3);
    expect(estimateSyllables('the')).toBe(1); // one vowel group -> no bonus
  });

  it('does not apply the silent-e bonus to Cyrillic', () => {
    // `\u043f\u043e\u043b\u0435` ends in `\u0435`, which is pronounced.
    expect(estimateSyllables('\u043f\u043e\u043b\u0435')).toBe(2);
  });

  it('counts one syllable per CJK character', () => {
    expect(estimateSyllables('\u65e5')).toBe(1);
    expect(estimateSyllables('\u65e5\u672c\u8a9e')).toBe(3);
    expect(estimateSyllables('\uff21\uff22')).toBe(2);
  });

  it('keeps every produced token syllable count above zero', () => {
    const tokens = tokenize(
      'The quick brown fox. \u041f\u0440\u0438\u0432\u0435\u0442 \u65e5\u672c\u8a9e',
    );

    for (const token of tokens) {
      expect(token.text.length).toBeGreaterThan(0);
      expect(token.syllableCount).toBeGreaterThanOrEqual(1);
    }
  });
});
