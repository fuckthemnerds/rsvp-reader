/**
 * Markdown Export Utility for Notes & Highlights.
 *
 * Formats annotations into human-readable Markdown and triggers
 * clean file downloads across browser, PWA, and desktop WebKit.
 */

import type { Annotation } from './db';

/**
 * Format a list of annotations for a book into a structured Markdown document.
 * Filters out deleted annotations and sorts in reading order (startToken).
 */
export function formatNotesAsMarkdown(
  bookTitle: string,
  annotations: readonly Annotation[],
  now: Date | number = Date.now(),
): string {
  const exportDateStr = new Date(now).toISOString().slice(0, 10);
  const title = bookTitle.trim() || 'Untitled Document';

  const active = annotations
    .filter((a) => a.deletedAt === undefined)
    .sort((a, b) => a.startToken - b.startToken || a.createdAt - b.createdAt);

  const header = [
    `# Notes & Highlights: ${title}`,
    `*Exported from RSVP Reader on ${exportDateStr}*`,
    '',
    '---',
  ].join('\n');

  if (active.length === 0) {
    return `${header}\n\n*No notes or highlights.*`;
  }

  const sections = active.map((anno) => {
    const start = anno.startToken + 1;
    const end = anno.endToken + 1;
    const createdStr = new Date(anno.createdAt).toISOString().slice(0, 10);
    const escapedQuote = anno.selectedText.replace(/\n/g, '\n> ');

    const lines: string[] = [
      `### Highlight (tokens ${start}-${end}) [${anno.color}]`,
      `> "${escapedQuote}"`,
      '',
    ];

    if (anno.note && anno.note.trim().length > 0) {
      lines.push(`**Note:** ${anno.note.trim()}`);
    }

    lines.push(`*Created on ${createdStr}*`);
    return lines.join('\n');
  });

  return `${header}\n\n${sections.join('\n\n---\n\n')}`;
}

/**
 * Trigger browser download of a Markdown file from a text string.
 */
export function downloadMarkdownFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
