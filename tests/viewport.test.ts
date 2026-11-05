/**
 * Anti-jitter viewport — DOM-free contract tests.
 *
 * Everything asserted here is pure string/code-point arithmetic plus the
 * stylesheet contract. `createViewport` is deliberately **not** exercised: the
 * vitest environment is `node`, jsdom is not an allowed dependency, and a
 * hand-rolled fake DOM would only assert my own stubs. The pixel-level proof
 * ("zero horizontal jitter on the ORP reticle") is a Playwright gate elsewhere;
 * what this suite locks down is the *encoding* of that guarantee — the
 * one-code-point centre column and the three-column CSS grid that makes it
 * true.
 */

import { describe, expect, it } from 'vitest';
import { HIGHLIGHT_MODES } from '../src/engine/types';
import type { Chunk, HighlightMode, PunctuationKind, Token } from '../src/engine/types';
import { resolvePivot } from '../src/engine/orp';
import { computeColumns, viewportStylesheet } from '../src/ui/viewport';

function makeToken(text: string, index: number, punctuation: PunctuationKind = 'none'): Token {
  return {
    text,
    charLength: [...text].length,
    syllableCount: 1,
    punctuation,
    endsLine: false,
    paragraphEnd: index % 4 === 3,
    index,
    locator: { kind: 'cfi', cfi: `/6/${index * 4}` },
  };
}

/** Chunk over pre-split words, with an explicit text override when the
 *  punctuation shape differs from a plain space join. */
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

const SINGLE = makeChunk(['reading']);
const THREE = makeChunk(['quick', 'brown', 'fox']);
const PUNCTUATED = makeChunk(['Hello,', 'world.', 'Yes'], 'Hello,  world.   Yes');
const EMPTY = makeChunk([]);

const ALL_MODES = [...HIGHLIGHT_MODES];

/** Split `totalChars` across `count` single-letter words, minus separators. */
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz';

function wordsFor(count: number, totalChars: number): string[] {
  const separators = Math.max(0, count - 1);
  const budget = totalChars - separators;
  if (budget < count) return Array.from({ length: count }, () => 'a');

  const base = Math.floor(budget / count);
  const extra = budget % count;
  return Array.from({ length: count }, (_, i) => ALPHABET.repeat(base + (i < extra ? 1 : 0)));
}

/** Every highlight mode's columns for one chunk. */
function columnsForAllModes(
  chunk: Chunk,
): { mode: HighlightMode; columns: ReturnType<typeof computeColumns> }[] {
  return ALL_MODES.map((mode) => ({
    mode,
    columns: computeColumns(resolvePivot(chunk, mode), chunk.text),
  }));
}

describe('computeColumns', () => {
  it.each([
    { label: 'single word', chunk: SINGLE },
    { label: 'three words', chunk: THREE },
    { label: 'run-together punctuation', chunk: PUNCTUATED },
    { label: 'astral chunk', chunk: makeChunk(['a😀b', '𝒞𝒹']) },
  ])('centre is one code point and the columns rebuild the text ($label)', ({ chunk }) => {
    for (const { mode, columns } of columnsForAllModes(chunk)) {
      expect([...columns.center].length, `mode=${mode}`).toBe(1);
      expect(`${columns.left}${columns.center}${columns.right}`, `mode=${mode}`).toBe(
        columns.whole,
      );
      expect(columns.whole, `mode=${mode}`).toBe(chunk.text);
    }
  });

  it('splits at geometry.pivotIndex, not at geometry.pre/post', () => {
    const geometry = resolvePivot(THREE, 'orp');
    const columns = computeColumns(geometry, THREE.text);

    expect(columns.left).toBe([...THREE.text].slice(0, geometry.pivotIndex).join(''));
    expect(columns.center).toBe([...THREE.text][geometry.pivotIndex]);
    expect(columns.right).toBe([...THREE.text].slice(geometry.pivotIndex + 1).join(''));
  });

  it('treats `whole` as the source of truth when a geometry disagrees with it', () => {
    const geometry = resolvePivot(THREE, 'orp');
    const wrongWhole = 'a completely different phrase';

    const columns = computeColumns(geometry, wrongWhole);

    expect(`${columns.left}${columns.center}${columns.right}`).toBe(wrongWhole);
    expect([...columns.center].length).toBe(1);
    expect(columns.center).toBe([...wrongWhole][geometry.pivotIndex]);
  });

  it('clamps an out-of-range pivotIndex and still rebuilds the text', () => {
    const geometry = { ...resolvePivot(THREE, 'orp'), pivotIndex: 9_999 };

    const columns = computeColumns(geometry, THREE.text);

    expect(`${columns.left}${columns.center}${columns.right}`).toBe(THREE.text);
    expect([...columns.center].length).toBe(1);
    expect(columns.right).toBe('');
  });

  it('never invents a glyph for an empty chunk', () => {
    const geometry = resolvePivot(EMPTY, 'orp');
    const columns = computeColumns(geometry, EMPTY.text);

    expect(columns.whole).toBe('');
    expect(columns.left).toBe('');
    expect(columns.right).toBe('');
    expect(columns.center).toBe('');
  });

  it('passes bionic ranges through as code-point spans over `whole`', () => {
    const chunk = makeChunk(['remarkable', 'constancy']);
    const geometry = resolvePivot(chunk, 'bionic');
    const columns = computeColumns(geometry, chunk.text);

    expect(columns.bionic).toBe(geometry.bionicRanges);
    expect(columns.bionic.length).toBeGreaterThan(0);
    for (const [start, end] of columns.bionic) {
      expect(end).toBeGreaterThan(start);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(end).toBeLessThanOrEqual([...columns.whole].length);
    }
  });

  it('carries no bionic ranges in non-bionic modes', () => {
    for (const mode of ['orp', 'phrase-center', 'uniform'] as const) {
      const columns = computeColumns(resolvePivot(THREE, mode), THREE.text);
      expect(columns.bionic, `mode=${mode}`).toEqual([]);
    }
  });
});

/**
 * The whole point of the module, stated as one explicit named invariant.
 *
 * The centre track is sized by the centre cell, so the centre cell's code-point
 * width IS the pivot's frame-to-frame x-offset. If that number ever varies, the
 * pivot letter drifts sub-pixel horizontally and the reader shimmers. Happy-path
 * assertions would never catch it, so it is pinned directly across the full
 * chunk-size range (1–7 words) and the full chunk-length range (1–40 chars),
 * for every highlight mode.
 */
describe('INVARIANT: the centre track width is frame-invariant', () => {
  it('holds for every chunk size 1..7 words x every char length 1..40 x every mode', () => {
    const centreWidths = new Set<number>();
    const flankWidths = new Set<number>();

    for (let wordCount = 1; wordCount <= 7; wordCount += 1) {
      for (let charLength = 1; charLength <= 40; charLength += 1) {
        const chunk = makeChunk(wordsFor(wordCount, charLength));

        for (const { mode, columns } of columnsForAllModes(chunk)) {
          const where = `${wordCount}w/${charLength}c/${mode}`;
          centreWidths.add([...columns.center].length);

          expect([...columns.center].length, where).toBe(1);
          expect(`${columns.left}${columns.center}${columns.right}`, where).toBe(chunk.text);
          expect(columns.center, where).toBe([...chunk.text][resolvePivot(chunk, mode).pivotIndex]);
        }

        const sample = columnsForAllModes(chunk)[0];
        if (sample !== undefined) {
          flankWidths.add([...sample.columns.left].length + [...sample.columns.right].length);
        }
      }
    }

    // One value only: the centre track can never change width.
    expect([...centreWidths]).toEqual([1]);
    // Sanity check that the sweep actually varied the flanks, i.e. the invariant
    // is not trivially true because every chunk was the same width.
    expect(flankWidths.size).toBeGreaterThan(1);
  });
});

describe('astral-plane correctness', () => {
  // Each pivot target is a single non-BMP code point: 2 UTF-16 units, 1 code point.
  const ASTRAL = ['😀', '🎉', '𝒞', '𝔘', '𐍈'];

  it.each(ASTRAL)('keeps %s whole in the centre column for every mode', (astral) => {
    // "ab" + astral is 3 code points, so P(L) = 2 lands exactly on the astral char.
    const chunk = makeChunk([`ab${astral}cd`, `ef${astral}`]);
    expect([...chunk.text][2]).toBe(astral);

    for (const { mode, columns } of columnsForAllModes(chunk)) {
      expect([...columns.center].length, `mode=${mode}`).toBe(1);
      // All modes use phrase-center ORP spanning the whole chunk
      // (9 code points, P(9) = 2 → the astral char).
      expect(columns.center, `mode=${mode}`).toBe(astral);
      expect(`${columns.left}${columns.center}${columns.right}`, `mode=${mode}`).toBe(chunk.text);
    }
  });

  it('never emits a lone surrogate half', () => {
    const chunk = makeChunk(['x😀y🎉z']);
    for (const { mode, columns } of columnsForAllModes(chunk)) {
      expect(/[\uD800-\uDFFF]/u.test(columns.center), `mode=${mode} → ${columns.center}`).toBe(
        false,
      );
      expect([...columns.center].length, `mode=${mode}`).toBe(1);
    }
  });

  it('reports the astral pivot as 2 UTF-16 units but still 1 code point', () => {
    // 6 code points: phrase-center P(6) = 2 lands exactly on the astral char.
    const chunk = makeChunk(['ab😀cde']);
    const columns = computeColumns(resolvePivot(chunk, 'phrase-center'), chunk.text);

    expect(columns.center).toBe('😀');
    expect(columns.center.length).toBe(2);
    expect([...columns.center].length).toBe(1);
    expect(columns.left).toBe('ab');
    expect(columns.right).toBe('cde');
  });

  it('splits cleanly around a multi-code-point grapheme cluster', () => {
    // Family emoji: 7 code points, no single one of which is a whole glyph.
    const cluster = '👨‍👩‍👧‍👦';
    const chunk = makeChunk([`ab${cluster}cd`]);

    for (const { mode, columns } of columnsForAllModes(chunk)) {
      expect(`${columns.left}${columns.center}${columns.right}`, `mode=${mode}`).toBe(chunk.text);
      expect([...columns.center].length, `mode=${mode}`).toBe(1);
    }
  });
});

describe('viewportStylesheet', () => {
  const css = viewportStylesheet();

  it('is deterministic and self-contained', () => {
    expect(css).toBe(viewportStylesheet());
    expect(css.trim().length).toBeGreaterThan(0);
  });

  it('prefixes every selector with .rsvp- so it cannot leak into the host page', () => {
    const selectors = [...css.matchAll(/(?:^|\})\s*([^{}@]+)\{/gu)].map(
      (match) => match[1]?.trim() ?? '',
    );

    expect(selectors.length).toBeGreaterThan(4);
    for (const selector of selectors) {
      expect(selector.startsWith('.rsvp-')).toBe(true);
    }
    expect(css).not.toMatch(/(?:^|\})\s*(?:html|body|\*)\s*[,{]/u);
  });

  it('lays the chunk out as 1fr auto 1fr so the pivot sits at containerWidth / 2', () => {
    expect(css).toContain('display: grid');
    expect(css).toContain('grid-template-columns: 1fr auto 1fr');
  });

  it('right-aligns the pre-pivot cell and left-aligns the post-pivot cell', () => {
    expect(css).toMatch(/\.rsvp-viewport__cell--pre\s*\{[^}]*text-align:\s*right/u);
    expect(css).toMatch(/\.rsvp-viewport__cell--post\s*\{[^}]*text-align:\s*left/u);
  });

  it('lets the flanking tracks shrink, and forbids wrapping or scrolling', () => {
    // min-width: 0 is the load-bearing one: an fr track's automatic minimum is
    // min-content, so without it a long chunk refuses to shrink and shoves the
    // auto track off centre.
    expect(css).toMatch(/\.rsvp-viewport__cell\s*\{[^}]*min-width:\s*0/u);
    expect(css).toMatch(/\.rsvp-viewport__cell\s*\{[^}]*overflow:\s*hidden/u);
    expect(css).toMatch(/\.rsvp-viewport__cell\s*\{[^}]*white-space:\s*pre/u);
  });

  it('draws a visible reticle line on the centre cell', () => {
    expect(css).toMatch(/\.rsvp-viewport__cell--pivot\s*\{[^}]*linear-gradient/u);
    expect(css).toMatch(/\.rsvp-viewport__cell--pivot\s*\{[^}]*var\(--rsvp-reticle\)/u);
  });

  it('shifts the grid through a custom property, not a layout property', () => {
    expect(css).toContain('transform: translateX(var(--reticle-offset))');
    expect(css).toContain('--reticle-offset: 0px;');
    expect(css).not.toContain('margin-left:');
    expect(css).not.toContain('left: var(');
  });

  it('keeps weight continuous and leaves family/size to the caller', () => {
    expect(css).toContain('--rsvp-weight: 400;');
    expect(css).toMatch(/font-weight:\s*calc\(var\(--rsvp-weight, 400\) \+ 200\)/u);
    expect(css).not.toContain('font-family:');
    expect(css).not.toContain('font-size:');
  });

  it('eliminates will-change and enables subpixel and contrast optimizations for multi-monitor crispness', () => {
    // will-change: transform creates permanent GPU compositing layer that disables subpixel antialiasing
    expect(css).not.toContain('will-change: transform');
    expect(css).toContain('backface-visibility: hidden;');
    expect(css).toContain('image-rendering: -webkit-optimize-contrast;');
    expect(css).toContain('text-rendering: optimizeLegibility;');
  });
});
