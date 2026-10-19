/**
 * Mozilla Readability wrapper.
 *
 * Runs in a worker or main thread depending on platform. Uses the
 * `@mozilla/readability` package (MIT) with a JSDOM document.
 */

import { Readability } from '@mozilla/readability';
import DOMPurify from 'dompurify';
import type { ReadabilityResult } from './types';

function sanitizeHtml(html: string): string {
  const purifyConfig = {
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'style'],
    FORBID_ATTR: ['onload', 'onerror', 'onclick', 'onmouseover', 'style'],
  };
  if (typeof DOMPurify === 'function' && typeof window !== 'undefined') {
    const p = (DOMPurify as unknown as (w: Window) => { sanitize: (s: string, cfg: unknown) => string })(window);
    return String(p.sanitize(html, purifyConfig));
  }
  return String(DOMPurify.sanitize(html, purifyConfig));
}

function parseHtmlDoc(html: string, url?: string): Document {
  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    if (url && doc.head) {
      const base = doc.createElement('base');
      base.href = url;
      doc.head.appendChild(base);
    }
    return doc;
  }
  // Node fallback without DOMParser
  const req = typeof require !== 'undefined' ? require : undefined;
  if (req) {
    const { JSDOM } = req('jsdom') as { JSDOM: new (h: string, opts?: { url?: string }) => { window: { document: Document } } };
    return new JSDOM(html, url ? { url } : undefined).window.document;
  }
  throw new Error('DOMParser is not available');
}

/**
 * Run Mozilla Readability on raw HTML.
 *
 * @param html - Raw HTML from the page
 * @param url - Source URL (used for base URI resolution)
 * @returns Parsed article metadata and content
 */
export async function runReadability(
  html: string,
  url: string,
): Promise<ReadabilityResult> {
  const cleanHtml = sanitizeHtml(html);

  const cleanDoc = parseHtmlDoc(cleanHtml, url);
  const fallbackH1 = cleanDoc.querySelector('h1')?.textContent?.trim() || null;
  const reader = new Readability(cleanDoc, {
    charThreshold: 50,
    classesToPreserve: ['highlight', 'code', 'pre'],
  });
  const article = reader.parse();

  if (!article || !article.textContent || article.textContent.length < 100) {
    throw new Error('Readability produced no usable content');
  }

  const title = (article.title && article.title.trim() !== '')
    ? article.title.trim()
    : (fallbackH1 || 'Untitled');

  return {
    title,
    byline: article.byline ?? null,
    content: article.content ?? '',
    textContent: article.textContent ?? '',
    length: article.textContent?.length ?? 0,
    excerpt: article.excerpt ?? '',
    siteName: article.siteName ?? null,
  };
}

/**
 * Split Readability output into paragraphs.
 *
 * @param content - Sanitized HTML from Readability
 * @returns Array of paragraph objects with text and character offsets
 */
export function splitIntoParagraphs(
  content: string,
): { readonly text: string; readonly charOffset: number }[] {
  const document = parseHtmlDoc(content);

  // Walk text nodes in order, group by block elements
  const paragraphs: { text: string; charOffset: number }[] = [];
  let charOffset = 0;

  const showTextFilter = typeof NodeFilter !== 'undefined' ? NodeFilter.SHOW_TEXT : 4;
  const walker = document.createTreeWalker(
    document.body,
    showTextFilter,
    null,
  );

  let currentText = '';
  let currentOffset = charOffset;

  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = node.textContent ?? '';

    if (text.trim() === '') continue;

    if (currentText === '') {
      currentOffset = charOffset;
    }
    currentText += text + ' ';
    charOffset += text.length + 1;

    // Check if we're at a block boundary
    const parent = node.parentElement;
    if (parent && isBlockElement(parent)) {
      if (currentText.trim()) {
        paragraphs.push({ text: currentText.trim(), charOffset: currentOffset });
        currentText = '';
      }
    }
  }

  if (currentText.trim()) {
    paragraphs.push({ text: currentText.trim(), charOffset: currentOffset });
  }

  return paragraphs;
}

function isBlockElement(element: Element): boolean {
  const tag = element.tagName.toLowerCase();
  return (
    tag === 'p' ||
    tag === 'div' ||
    tag === 'h1' ||
    tag === 'h2' ||
    tag === 'h3' ||
    tag === 'h4' ||
    tag === 'h5' ||
    tag === 'h6' ||
    tag === 'blockquote' ||
    tag === 'li' ||
    tag === 'pre' ||
    tag === 'article' ||
    tag === 'section'
  );
}