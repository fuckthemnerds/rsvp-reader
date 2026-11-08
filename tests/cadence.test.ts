/**
 * Cadence controller tests — pure timing math, no scheduling.
 *
 * Fixtures build `Token`/`Chunk` literals directly: the tokenizer/chunker
 * modules belong to other engine modules, and the timing model must be
 * verifiable in isolation from them.
 *
 * Multiplier isolation trick: `60000 / 60000 === 1` exactly, so at
 * `wpm = 60000` the base duration is `T_base = wordCount` ms exactly, and ramp
 * frame 10 gives `R(10) = 1` exactly. Therefore
 * `frameDurationMs(chunk, 60000, 10) === wordCount * multiplier`, which can be
 * asserted with exact equality against a hand-computed multiplier.
 */

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_CADENCE_PARAMS,
  averageCharLength,
  baseDurationMs,
  frameDurationMs,
  rampFactor,
  type CadenceParams,
} from '../src/engine/cadence';

import type { Chunk, PunctuationKind, SourceLocator, Token } from '../src/engine/types';

const CFI: SourceLocator = { kind: 'cfi', cfi: '/6/4!/4/2/1:0' };

interface TokenOverrides {
  readonly text?: string;
  readonly charLength?: number;
  readonly punctuation?: PunctuationKind;
  readonly paragraphEnd?: boolean;
  readonly index?: number;
}

/** Build a `Token` literal; everything but `text` has a sane default. */
function makeToken(overrides: TokenOverrides = {}): Token {
  const text = overrides.text ?? 'word';
  return {
    text,
    charLength: overrides.charLength ?? [...text].length,
    syllableCount: 1,
    punctuation: overrides.punctuation ?? 'none',
    endsLine: false,
    paragraphEnd: overrides.paragraphEnd ?? false,
    index: overrides.index ?? 0,
    locator: CFI,
  };
}

/** Build a `Chunk` literal from its tokens, deriving the derived fields. */
function makeChunk(
  tokens: readonly Token[],
  overrides: { readonly truncated?: boolean } = {},
): Chunk {
  const text = tokens.map((t) => t.text).join(' ');
  return {
    tokens,
    startIndex: tokens[0]?.index ?? 0,
    text,
    charLength: [...text].length,
    wordCount: tokens.length,
    truncated: overrides.truncated ?? false,
  };
}

/** One-word, short-token chunk: no long-word, punctuation or para penalty. */
function plainChunk(): Chunk {
  return makeChunk([makeToken({ text: 'the', index: 0 })]);
}

/** Parameters with every weight neutralised and the ramp disabled. */
const NEUTRAL_PARAMS: CadenceParams = Object.freeze({
  alpha: 0,
  betaClause: 0,
  betaSentence: 0,
  gammaParagraph: 0,
  rampStart: 1,
  rampEnd: 1,
  rampFrames: 10,
});

describe('DEFAULT_CADENCE_PARAMS', () => {
  it('exposes the locked default weights', () => {
    expect(DEFAULT_CADENCE_PARAMS).toEqual({
      alpha: 0.08,
      betaClause: 0.5,
      betaSentence: 1.1,
      gammaParagraph: 1.5,
      rampStart: 1.6,
      rampEnd: 1,
      rampFrames: 10,
    });
  });

  it('is frozen so callers cannot corrupt the shared constants', () => {
    expect(Object.isFrozen(DEFAULT_CADENCE_PARAMS)).toBe(true);
    for (const key of Object.keys(DEFAULT_CADENCE_PARAMS) as (keyof CadenceParams)[]) {
      const descriptor = Object.getOwnPropertyDescriptor(DEFAULT_CADENCE_PARAMS, key);
      expect(descriptor?.writable).toBe(false);
    }
  });
});

describe('baseDurationMs', () => {
  it('computes (60000 / wpm) * wordCount at concrete values', () => {
    expect(baseDurationMs(300, 1)).toBe(200);
    expect(baseDurationMs(600, 3)).toBe(300);
    expect(baseDurationMs(300, 2)).toBe(400);
    expect(baseDurationMs(1500, 7)).toBe(280);
  });

  it('returns 0 for a zero-word chunk', () => {
    expect(baseDurationMs(300, 0)).toBe(0);
    expect(baseDurationMs(1500, 0)).toBe(0);
  });

  it('scales linearly with words per minute', () => {
    // Doubling the reading rate halves the time each word stays on screen.
    expect(baseDurationMs(300, 4)).toBe(800);
    expect(baseDurationMs(600, 4)).toBe(400);
    expect(baseDurationMs(300, 4)).toBe(2 * baseDurationMs(600, 4));
  });

  it('accepts a params argument for call-site symmetry', () => {
    expect(baseDurationMs(300, 1, NEUTRAL_PARAMS)).toBe(baseDurationMs(300, 1));
  });

  it.each([0, -1, -0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'throws RangeError for wpm %p',
    (wpm) => {
      expect(() => baseDurationMs(wpm, 1)).toThrow(RangeError);
    },
  );

  it.each([-1, -10, Number.NaN, Number.POSITIVE_INFINITY])(
    'throws RangeError for wordCount %p',
    (n) => {
      expect(() => baseDurationMs(300, n)).toThrow(RangeError);
    },
  );
});

describe('rampFactor', () => {
  it('returns the exact endpoints', () => {
    expect(rampFactor(1)).toBe(1.6);
    expect(rampFactor(10)).toBe(1);
  });

  it('decays linearly in between', () => {
    // R(k) = 1.6 + (k - 1) * (1 - 1.6) / 9
    expect(rampFactor(5)).toBe(1.6 + (4 * (1 - 1.6)) / 9);
    expect(rampFactor(5)).toBe(1.3333333333333335);
    expect(rampFactor(6)).toBe(1.6 + (5 * (1 - 1.6)) / 9);
    expect(rampFactor(6)).toBe(1.2666666666666666);
  });

  it('brackets the 1.30 value midpoint between frames 5 and 6', () => {
    // The ramp value midpoint of [1.60, 1.00] is 1.30, and the locked linear
    // formula puts it halfway between frames 5 and 6, not on either frame.
    expect(rampFactor(5)).toBeGreaterThan(1.3);
    expect(rampFactor(6)).toBeLessThan(1.3);
    expect((rampFactor(5) + rampFactor(6)) / 2).toBeCloseTo(1.3, 12);
    const all = Array.from({ length: 10 }, (_, i) => rampFactor(i + 1));
    expect(all.reduce((sum, r) => sum + r, 0) / all.length).toBeCloseTo(1.3, 12);
  });

  it('clamps frames below 1 to rampStart', () => {
    expect(rampFactor(0)).toBe(1.6);
    expect(rampFactor(-5)).toBe(1.6);
  });

  it('clamps frames above rampFrames to rampEnd', () => {
    expect(rampFactor(11)).toBe(1);
    expect(rampFactor(99)).toBe(1);
  });

  it('is strictly decreasing across the whole ramp', () => {
    const ramp = Array.from({ length: 10 }, (_, i) => rampFactor(i + 1));
    for (let i = 1; i < ramp.length; i += 1) {
      const previous = ramp[i - 1] as number;
      const current = ramp[i] as number;
      expect(current).toBeLessThan(previous);
    }
    expect(ramp[0]).toBe(1.6);
    expect(ramp[9]).toBe(1);
  });

  it('honours a custom ramp length', () => {
    const params: CadenceParams = { ...DEFAULT_CADENCE_PARAMS, rampFrames: 5 };
    expect(rampFactor(1, params)).toBe(1.6);
    expect(rampFactor(3, params)).toBe(1.6 + (2 * (1 - 1.6)) / 4);
    expect(rampFactor(5, params)).toBe(1);
    expect(rampFactor(50, params)).toBe(1);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1.5, 2.0001, -0.5])(
    'throws RangeError for frame %p',
    (frame) => {
      expect(() => rampFactor(frame)).toThrow(RangeError);
    },
  );
});

describe('averageCharLength', () => {
  it('returns 0 for an empty token list', () => {
    expect(averageCharLength([])).toBe(0);
  });

  it('returns the token length for a single token', () => {
    expect(averageCharLength([makeToken({ text: 'extraordinary' })])).toBe(13);
  });

  it('returns the arithmetic mean across tokens', () => {
    const tokens = [
      makeToken({ text: 'a', charLength: 2 }),
      makeToken({ text: 'bb', charLength: 4 }),
      makeToken({ text: 'ccc', charLength: 6 }),
    ];
    expect(averageCharLength(tokens)).toBe(4);
  });
});

describe('frameDurationMs — long-word penalty', () => {
  it('adds exactly alpha * (L_avg - 6) when the average length exceeds 6', () => {
    const chunk = makeChunk([
      makeToken({ text: 'antidisestablish', charLength: 8 }),
      makeToken({ text: 'arianism', charLength: 8 }),
    ]);
    expect(averageCharLength(chunk.tokens)).toBe(8);
    // T_base = 2 ms at 60000 WPM, R(10) = 1, multiplier 1 + 0.08*2 = 1.16
    expect(frameDurationMs(chunk, 60_000, 10)).toBe(2 * 1.16);
  });

  it('averages over every token, not just the last', () => {
    const chunk = makeChunk([
      makeToken({ text: 'incomprehensibilities', charLength: 20 }),
      makeToken({ text: 'is', charLength: 4 }),
    ]);
    expect(averageCharLength(chunk.tokens)).toBe(12);
    expect(frameDurationMs(chunk, 60_000, 10)).toBe(2 * 1.48);
  });

  it('applies the penalty proportionally above the threshold', () => {
    const chunk = makeChunk([makeToken({ charLength: 13 })]);
    expect(frameDurationMs(chunk, 60_000, 10)).toBe(1.56);
  });

  it.each([6, 5, 4, 1])('adds no long-word penalty at average length %i', (avgLength) => {
    const chunk = makeChunk([makeToken({ charLength: avgLength })]);
    expect(frameDurationMs(chunk, 60_000, 10)).toBe(1);
  });

  it('applies a fractional penalty just above the threshold', () => {
    const chunk = makeChunk([makeToken({ charLength: 5 }), makeToken({ charLength: 8 })]);
    expect(averageCharLength(chunk.tokens)).toBe(6.5);
    expect(frameDurationMs(chunk, 60_000, 10)).toBe(2 * 1.04);
  });
});

describe('frameDurationMs — punctuation pauses', () => {
  it('applies the clause pause only for trailing clause punctuation', () => {
    const chunk = makeChunk([makeToken({ punctuation: 'clause' })]);
    expect(frameDurationMs(chunk, 60_000, 10)).toBe(1.5);
  });

  it('applies the sentence pause only for trailing sentence punctuation', () => {
    const chunk = makeChunk([makeToken({ punctuation: 'sentence' })]);
    expect(frameDurationMs(chunk, 60_000, 10)).toBe(2.1);
  });

  it('applies no punctuation pause for none', () => {
    const chunk = makeChunk([makeToken({ punctuation: 'none' })]);
    expect(frameDurationMs(chunk, 60_000, 10)).toBe(1);
  });

  it('reads punctuation from the last token only', () => {
    const chunk = makeChunk([
      makeToken({ index: 0, punctuation: 'sentence' }),
      makeToken({ index: 1, punctuation: 'none' }),
    ]);
    expect(frameDurationMs(chunk, 60_000, 10)).toBe(2);

    const reversed = makeChunk([
      makeToken({ index: 0, punctuation: 'none' }),
      makeToken({ index: 1, punctuation: 'clause' }),
    ]);
    expect(frameDurationMs(reversed, 60_000, 10)).toBe(2 * 1.5);
  });

  it('pauses on a multi-word chunk whose final word carries the punctuation', () => {
    const chunk = makeChunk([
      makeToken({ text: 'the', index: 0 }),
      makeToken({ text: 'end', index: 1 }),
      makeToken({ text: 'however', index: 2, punctuation: 'sentence' }),
    ]);
    expect(chunk.wordCount).toBe(3);
    // T_base = 3 ms at 60000 WPM, R(10) = 1, multiplier 2.1
    expect(frameDurationMs(chunk, 60_000, 10)).toBe(3 * 2.1);
    expect(frameDurationMs(chunk, 60_000, 10)).toBeCloseTo(6.3, 12);
  });
});

describe('frameDurationMs — paragraph breath', () => {
  it('makes the frame 2.5x T_base when the last token ends the paragraph', () => {
    const chunk = makeChunk([makeToken({ paragraphEnd: true })]);
    expect(frameDurationMs(chunk, 60_000, 10)).toBe(2.5);
    expect(frameDurationMs(chunk, 300, 10)).toBeCloseTo(2.5 * baseDurationMs(300, 1), 12);
  });

  it('adds no breath when the last token is not a paragraph end', () => {
    const chunk = makeChunk([makeToken({ paragraphEnd: false })]);
    expect(frameDurationMs(chunk, 60_000, 10)).toBe(1);
  });

  it('reads the paragraph flag from the last token only', () => {
    const chunk = makeChunk([
      makeToken({ index: 0, paragraphEnd: true }),
      makeToken({ index: 1, paragraphEnd: false }),
    ]);
    expect(frameDurationMs(chunk, 60_000, 10)).toBe(2);
  });
});

describe('frameDurationMs — additive stacking', () => {
  it('stacks sentence pause and paragraph breath additively', () => {
    const chunk = makeChunk([makeToken({ punctuation: 'sentence', paragraphEnd: true })]);
    // 1 + 1.10 + 1.50 = 3.60, not 2.1 * 2.5 = 5.25
    expect(frameDurationMs(chunk, 60_000, 10)).toBe(3.6);
  });

  it('stacks clause pause and paragraph breath additively', () => {
    const chunk = makeChunk([makeToken({ punctuation: 'clause', paragraphEnd: true })]);
    expect(frameDurationMs(chunk, 60_000, 10)).toBe(3);
  });

  it('stacks the long-word penalty with every pause at once', () => {
    const chunk = makeChunk([
      makeToken({ text: 'antidisestablish', charLength: 8, index: 0 }),
      makeToken({
        text: 'arianism',
        charLength: 8,
        index: 1,
        punctuation: 'sentence',
        paragraphEnd: true,
      }),
    ]);
    // 1 + 0.08*2 + 1.10 + 1.50 = 3.76, applied to a 2 ms base
    expect(frameDurationMs(chunk, 60_000, 10)).toBe(2 * 3.76);
  });
});

describe('frameDurationMs — full formula', () => {
  it('matches T_base * R(k) * (1 + alpha term + punct + para) by hand', () => {
    const chunk = makeChunk([
      makeToken({ text: 'extraordinarily', charLength: 15, index: 0 }),
      makeToken({ text: 'complicated', charLength: 11, index: 1, punctuation: 'clause' }),
    ]);
    const _lAvg = (15 + 11) / 2; // 13
    // 1 + 0.08*(13 - 6) + 0.5 = 2.06
    const expected = baseDurationMs(300, 2) * 1.6 * (1 + 0.08 * (13 - 6) + 0.5);
    expect(frameDurationMs(chunk, 300, 1)).toBe(expected);
    expect(frameDurationMs(chunk, 300, 1)).toBe(1318.4);
  });

  it('decreases monotonically as the ramp frame advances', () => {
    const chunk = makeChunk([
      makeToken({ text: 'antidisestablish', charLength: 8, index: 0 }),
      makeToken({ text: 'arianism', charLength: 8, index: 1, punctuation: 'sentence' }),
    ]);
    const frames = Array.from({ length: 10 }, (_, i) => frameDurationMs(chunk, 300, i + 1));
    for (let i = 1; i < frames.length; i += 1) {
      expect(frames[i]).toBeLessThan(frames[i - 1] as number);
    }
    expect(frameDurationMs(chunk, 300, 11)).toBe(frameDurationMs(chunk, 300, 10));
    expect(frameDurationMs(chunk, 300, 0)).toBe(frameDurationMs(chunk, 300, 1));
  });

  it('decreases monotonically as words per minute rises', () => {
    const chunk = makeChunk([
      makeToken({ text: 'speedy', charLength: 6, index: 0 }),
      makeToken({ text: 'reading', charLength: 7, index: 1, punctuation: 'none' }),
    ]);
    const speeds = [50, 100, 300, 600, 900, 1200, 1500];
    const durations = speeds.map((wpm) => frameDurationMs(chunk, wpm, 1));
    for (let i = 1; i < durations.length; i += 1) {
      expect(durations[i]).toBeLessThan(durations[i - 1] as number);
    }
    expect(frameDurationMs(chunk, 600, 1)).toBe(0.5 * frameDurationMs(chunk, 300, 1));
  });

  it('scales with the chunk word count at fixed wpm', () => {
    const one = makeChunk([makeToken({ index: 0 })]);
    const three = makeChunk([
      makeToken({ index: 0 }),
      makeToken({ index: 1 }),
      makeToken({ index: 2 }),
    ]);
    expect(frameDurationMs(three, 300, 10)).toBe(3 * frameDurationMs(one, 300, 10));
  });
});

describe('frameDurationMs — custom parameters', () => {
  it('collapses to T_base when every weight and the ramp are neutral', () => {
    const chunk = makeChunk([
      makeToken({ text: 'antidisestablish', charLength: 8, index: 0 }),
      makeToken({
        text: 'stop',
        charLength: 4,
        index: 1,
        punctuation: 'sentence',
        paragraphEnd: true,
      }),
    ]);
    for (const frame of [1, 5, 10, 42]) {
      expect(frameDurationMs(chunk, 300, frame, NEUTRAL_PARAMS)).toBe(baseDurationMs(300, 2));
    }
  });

  it('honours a custom alpha', () => {
    const chunk = makeChunk([makeToken({ charLength: 10 })]);
    const params: CadenceParams = { ...DEFAULT_CADENCE_PARAMS, alpha: 0.5 };
    // 1 + 0.5 * (10 - 6) = 3
    expect(frameDurationMs(chunk, 60_000, 10, params)).toBe(3);
  });

  it('honours custom pause weights', () => {
    const clause = makeChunk([makeToken({ punctuation: 'clause' })]);
    const sentence = makeChunk([makeToken({ punctuation: 'sentence' })]);
    const para = makeChunk([makeToken({ paragraphEnd: true })]);
    const params: CadenceParams = {
      ...DEFAULT_CADENCE_PARAMS,
      betaClause: 0.25,
      betaSentence: 0.75,
      gammaParagraph: 0.1,
    };
    expect(frameDurationMs(clause, 60_000, 10, params)).toBe(1.25);
    expect(frameDurationMs(sentence, 60_000, 10, params)).toBe(1.75);
    expect(frameDurationMs(para, 60_000, 10, params)).toBe(1.1);
  });

  it('honours a custom ramp shape', () => {
    const chunk = plainChunk();
    const params: CadenceParams = { ...DEFAULT_CADENCE_PARAMS, rampStart: 2, rampEnd: 1 };
    expect(frameDurationMs(chunk, 60_000, 1, params)).toBe(2);
    expect(frameDurationMs(chunk, 60_000, 10, params)).toBe(1);
  });
});

describe('frameDurationMs — invalid input', () => {
  it('throws RangeError on an empty chunk instead of returning a zero frame', () => {
    const empty = makeChunk([]);
    expect(empty.tokens).toHaveLength(0);
    expect(() => frameDurationMs(empty, 300, 1)).toThrow(RangeError);
  });

  it.each([0, -300, Number.NaN, Number.POSITIVE_INFINITY])(
    'throws RangeError for wpm %p',
    (wpm) => {
      expect(() => frameDurationMs(plainChunk(), wpm, 1)).toThrow(RangeError);
    },
  );

  it('throws RangeError for a fractional or non-finite ramp frame', () => {
    expect(() => frameDurationMs(plainChunk(), 300, 1.5)).toThrow(RangeError);
    expect(() => frameDurationMs(plainChunk(), 300, Number.NaN)).toThrow(RangeError);
  });

  it('does not throw for out-of-range-but-integral ramp frames, which clamp', () => {
    expect(frameDurationMs(plainChunk(), 300, 0)).toBeGreaterThan(0);
    expect(frameDurationMs(plainChunk(), 300, 9999)).toBeGreaterThan(0);
  });
});
