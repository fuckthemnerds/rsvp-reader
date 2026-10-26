import { describe, expect, it } from 'vitest';
import { SAMPLE_BOOK, type StructuredParagraph } from '../../src/data/sample-book';
import { tokenizeParagraphs } from '../../src/engine/tokenize';
import { buildChunks } from '../../src/engine/chunk';

describe('SAMPLE_BOOK', () => {
  it('provides complete book metadata and multi-chapter structure', () => {
    expect(SAMPLE_BOOK.id).toBe('sample-primer');
    expect(SAMPLE_BOOK.title).toBe('The Visual Flow: Principles of Rapid Reading');
    expect(SAMPLE_BOOK.author).toBe('Cognitive Reading Institute');
    expect(SAMPLE_BOOK.format).toBe('text');
    expect(SAMPLE_BOOK.byteSize).toBeGreaterThan(500);
    expect(SAMPLE_BOOK.virtualLocations).toBeGreaterThanOrEqual(1);
    expect(SAMPLE_BOOK.chapters).toHaveLength(2);
    expect(SAMPLE_BOOK.chapters[0]?.title).toBe('The Mechanics of Modern Speed Reading');
    expect(SAMPLE_BOOK.chapters[1]?.title).toBe('Training the High-Speed Mind');
  });

  it('contains structured paragraphs with valid locators and heading levels', () => {
    const paragraphs = SAMPLE_BOOK.paragraphs as readonly StructuredParagraph[];
    expect(paragraphs.length).toBeGreaterThanOrEqual(8);

    for (const p of paragraphs) {
      expect(p.text.length).toBeGreaterThan(0);
      expect(p.locator).toBeDefined();
      expect(p.locator.kind).toBe('cfi');
    }

    const h1s = paragraphs.filter((p) => p.isHeading && p.headingLevel === 1);
    const h2s = paragraphs.filter((p) => p.isHeading && p.headingLevel === 2);

    expect(h1s).toHaveLength(2);
    expect(h2s).toHaveLength(2);
    expect(h1s[0]?.text).toContain('Chapter 1');
    expect(h1s[1]?.text).toContain('Chapter 2');
    expect(h2s[0]?.text).toContain('Optimal Recognition Point');
    expect(h2s[1]?.text).toContain('Cadence, Punctuation & Micro-Pauses');
  });

  it('can be tokenized and chunked seamlessly by the RSVP engine', () => {
    const tokens = tokenizeParagraphs(SAMPLE_BOOK.paragraphs);
    expect(tokens.length).toBeGreaterThan(50);

    // Verify dialogue, punctuation, and clause detection
    const clauseTokens = tokens.filter((t) => t.punctuation === 'clause');
    const sentenceTokens = tokens.filter((t) => t.punctuation === 'sentence');
    const paragraphBreakTokens = tokens.filter((t) => t.paragraphEnd);

    expect(clauseTokens.length).toBeGreaterThan(0);
    expect(sentenceTokens.length).toBeGreaterThan(0);
    expect(paragraphBreakTokens.length).toBe(SAMPLE_BOOK.paragraphs.length);

    // Verify chunking across various chunk sizes 1..7
    for (let c = 1; c <= 7; c++) {
      const chunks = buildChunks(tokens, c);
      expect(chunks.length).toBeGreaterThan(0);
      // Ensure all tokens are accounted for
      const chunkTokenCount = chunks.reduce((sum, ch) => sum + ch.tokens.length, 0);
      expect(chunkTokenCount).toBe(tokens.length);
    }
  });
});
