/**
 * Mozilla Readability wrapper.
 *
 * Runs in a worker or main thread depending on platform. Uses the
 * `@mozilla/readability` package (MIT) with a JSDOM document.
 */

import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import DOMPurify from 'dompurify';
import type { ReadabilityResult } from './types';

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
  const dom = new JSDOM(html, { url });
  const document = dom.window.document;

  // Sanitize before Readability: strip scripts, iframes, etc.
  const purifyConfig = {
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'style'],
    FORBID_ATTR: ['onload', 'onerror', 'onclick', 'onmouseover', 'style'],
  };
  const cleanHtml = DOMPurify.sanitize(html, purifyConfig);

  const cleanDom = new JSDOM(cleanHtml, { url });
  const reader = new Readability(cleanDom.window.document, {
    charThreshold: 50,
    classesToPreserve: ['highlight', 'code', 'pre'],
  });
  const article = reader.parse();

  if (!article || !article.textContent || article.textContent.length < 100) {
    throw new Error('Readability produced no usable content');
  }

  return {
    title: article.title ?? 'Untitled',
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
  const dom = new JSDOM(content);
  const document = dom.window.document;

  // Walk text nodes in order, group by block elements
  const paragraphs: { text: string; charOffset: number }[] = [];
  let charOffset = 0;

  const walker = document.createTreeWalker(
    document.body,
    NodeFilter.SHOW_TEXT,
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