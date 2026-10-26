// @vitest-environment jsdom
/**
 * Tests for Markdown export of notes and highlights.
 */

import { describe, expect, it, vi } from 'vitest';
import {
  downloadMarkdownFile,
  formatNotesAsMarkdown,
} from '../../src/storage/export-notes';
import type { Annotation } from '../../src/storage/db';

describe('formatNotesAsMarkdown', () => {
  const fixedNow = new Date('2026-10-26T12:00:00Z').getTime();

  it('formats empty notes list gracefully', () => {
    const md = formatNotesAsMarkdown('My Book', [], fixedNow);
    expect(md).toContain('# Notes & Highlights: My Book');
    expect(md).toContain('*Exported from RSVP Reader on 2026-10-26*');
    expect(md).toContain('---');
    expect(md).toContain('*No notes or highlights.*');
  });

  it('uses fallback title if bookTitle is empty or whitespace', () => {
    const md = formatNotesAsMarkdown('   ', [], fixedNow);
    expect(md).toContain('# Notes & Highlights: Untitled Document');
  });

  it('formats and sorts active annotations in reading order', () => {
    const annotations: Annotation[] = [
      {
        id: 'anno-2',
        bookId: 'book-1',
        startToken: 50,
        endToken: 55,
        locator: { kind: 'cfi', cfi: '/4/2/6' },
        color: 'purple',
        note: 'Cadence pause here',
        selectedText: 'presentation speed rhythm',
        createdAt: new Date('2026-10-25T10:00:00Z').getTime(),
        updatedAt: new Date('2026-10-25T10:00:00Z').getTime(),
      },
      {
        id: 'anno-1',
        bookId: 'book-1',
        startToken: 10,
        endToken: 12,
        locator: { kind: 'cfi', cfi: '/4/2/2' },
        color: 'yellow',
        selectedText: 'rapid serial visual',
        createdAt: new Date('2026-10-24T08:00:00Z').getTime(),
        updatedAt: new Date('2026-10-24T08:00:00Z').getTime(),
      },
      {
        id: 'anno-deleted',
        bookId: 'book-1',
        startToken: 5,
        endToken: 8,
        locator: { kind: 'cfi', cfi: '/4/2/1' },
        color: 'green',
        selectedText: 'discarded annotation',
        createdAt: new Date('2026-10-23T08:00:00Z').getTime(),
        updatedAt: new Date('2026-10-23T08:00:00Z').getTime(),
        deletedAt: new Date('2026-10-23T09:00:00Z').getTime(),
      },
    ];

    const md = formatNotesAsMarkdown('Accelerated Reading', annotations, fixedNow);

    // Header
    expect(md).toContain('# Notes & Highlights: Accelerated Reading');
    expect(md).toContain('*Exported from RSVP Reader on 2026-10-26*');

    // Deleted annotation must not be present
    expect(md).not.toContain('discarded annotation');

    // Reading order: anno-1 (startToken 10) must appear before anno-2 (startToken 50)
    const pos1 = md.indexOf('rapid serial visual');
    const pos2 = md.indexOf('presentation speed rhythm');
    expect(pos1).toBeGreaterThan(-1);
    expect(pos2).toBeGreaterThan(-1);
    expect(pos1).toBeLessThan(pos2);

    // 1-indexed token ranges
    expect(md).toContain('### Highlight (tokens 11-13) [yellow]');
    expect(md).toContain('> "rapid serial visual"');
    expect(md).toContain('*Created on 2026-10-24*');

    // Note presence
    expect(md).toContain('### Highlight (tokens 51-56) [purple]');
    expect(md).toContain('> "presentation speed rhythm"');
    expect(md).toContain('**Note:** Cadence pause here');
    expect(md).toContain('*Created on 2026-10-25*');
  });

  it('escapes multiline selected text in blockquotes', () => {
    const annotations: Annotation[] = [
      {
        id: 'anno-multi',
        bookId: 'book-1',
        startToken: 0,
        endToken: 5,
        locator: { kind: 'cfi', cfi: '/4/2/1' },
        color: 'green',
        selectedText: 'Line one\nLine two\nLine three',
        createdAt: new Date('2026-10-26T08:00:00Z').getTime(),
        updatedAt: new Date('2026-10-26T08:00:00Z').getTime(),
      },
    ];

    const md = formatNotesAsMarkdown('Multi Book', annotations, fixedNow);
    expect(md).toContain('> "Line one\n> Line two\n> Line three"');
  });
});

describe('downloadMarkdownFile', () => {
  it('creates an object URL, clicks a temporary download anchor, and revokes URL', () => {
    const createObjectURLMock = vi.fn(() => 'blob:mock-url-123');
    const revokeObjectURLMock = vi.fn();
    window.URL.createObjectURL = createObjectURLMock;
    window.URL.revokeObjectURL = revokeObjectURLMock;

    let clickedAnchor: HTMLAnchorElement | null = null;
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clickedAnchor = this;
    });

    downloadMarkdownFile('notes-test.md', '# Notes');

    expect(createObjectURLMock).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    const anchor = clickedAnchor as HTMLAnchorElement | null;
    expect(anchor).not.toBeNull();
    expect(anchor?.download).toBe('notes-test.md');
    expect(anchor?.href).toBe('blob:mock-url-123');
    expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:mock-url-123');

    clickSpy.mockRestore();
  });
});
