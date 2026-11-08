/**
 * PDF ingestion — selectable text path (default) + scanned-page OCR fallback.
 *
 * Selectable path: PDF.js extracts text items with 2D coords + font size. A
 * spatial normalizer then:
 *   - drops repeating headers/footers/page numbers in the top 6% or bottom 6%
 *     of the page box;
 *   - detects vertical whitespace gutters on 2/3-column pages and sorts
 *     top-to-bottom down the left column before the right;
 *   - rejoins line-end hyphen splits;
 *   - inserts paragraph breaks on vertical line spacing.
 *
 * Scanned fallback: if a page has a raster image and < 15 selectable chars,
 * render to an offscreen canvas at 300 DPI, feed a lazy Tesseract.js WASM
 * worker, run the output through the SAME normalizer, cache so OCR runs once
 * per scanned PDF.
 */

import * as pdfjsLib from 'pdfjs-dist';
import type { DocumentBook, IngestResult, Paragraph } from './types';
import type { SourceLocator } from '../engine/types';
import { ingestScannedPage, renderPageToCanvas } from './ocr';

export interface PdfTextItem {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fontSize: number;
}

export interface PdfPageGeometry {
  readonly width: number;
  readonly height: number;
}

export interface NormalizedLine {
  readonly text: string;
  readonly y: number;
  readonly column: number;
}

/** Drop items in the top 6% or bottom 6% of the page box. */
export function dropHeadersFooters(
  items: readonly PdfTextItem[],
  pageHeight: number,
): PdfTextItem[] {
  const topCut = pageHeight * 0.06;
  const bottomCut = pageHeight * 0.94;
  return items.filter((it) => it.y >= topCut && it.y <= bottomCut);
}

/** Detect column gutters and assign each item a column index (up to 3 columns). */
export function assignColumns(
  items: readonly PdfTextItem[],
  pageWidth: number,
): { items: PdfTextItem[]; columns: number } {
  if (items.length === 0) return { items: [], columns: 1 };
  const threshold = pageWidth * 0.05;
  const xs = [...items].map((i) => i.x).sort((a, b) => a - b);
  // Collect every gutter boundary where adjacent x-positions jump by more
  // than the threshold. Boundaries are midpoints, sorted ascending.
  const boundaries: number[] = [];
  for (let i = 1; i < xs.length; i += 1) {
    const curr = xs[i];
    const prev = xs[i - 1];
    if (curr === undefined || prev === undefined) continue;
    const gap = curr - prev;
    if (gap > threshold) {
      const mid = (curr + prev) / 2;
      const lastBoundary = boundaries[boundaries.length - 1];
      if (lastBoundary === undefined || mid - lastBoundary > threshold) {
        boundaries.push(mid);
      }
    }
  }
  const columns = boundaries.length + 1;
  if (columns === 1) {
    return { items: [...items], columns: 1 };
  }
  const groups: PdfTextItem[][] = Array.from({ length: columns }, () => []);
  for (const it of items) {
    let col = 0;
    for (const b of boundaries) {
      if (it.x >= b) col += 1;
      else break;
    }
    groups[col]?.push(it);
  }
  const ordered = groups.flatMap((g) => [...g].sort((a, b) => a.y - b.y || a.x - b.x));
  return { items: ordered, columns };
}

/** Rejoin line-end hyphen splits within a list of text fragments. */
export function rejoinHyphens(fragments: readonly string[]): string[] {
  const out: string[] = [];
  let pending = '';
  for (const frag of fragments) {
    if (pending.length > 0) {
      if (frag.startsWith('-') === false && pending.endsWith('-')) {
        out.push(pending.slice(0, -1) + frag);
        pending = '';
        continue;
      }
      out.push(pending);
      pending = '';
    }
    pending = frag;
  }
  if (pending.length > 0) out.push(pending);
  return out;
}

export function isScannedPage(selectableCharCount: number, hasRasterImage: boolean): boolean {
  return hasRasterImage && selectableCharCount < 15;
}

export async function ingestPdfSelectable(data: Uint8Array, md5Hex: string): Promise<IngestResult> {
  let doc: pdfjsLib.PDFDocumentProxy;
  try {
    const loadingTask = pdfjsLib.getDocument({ data });
    doc = await loadingTask.promise;
  } catch (err) {
    return { ok: false, error: { kind: 'parse-failed', reason: String(err) } };
  }

  // Extract real metadata from the PDF info dict (best-effort).
  let title = 'PDF Document';
  let author = 'Unknown';
  try {
    const meta = await doc.getMetadata();
    const info = (meta as { info?: { Title?: string; Author?: string } } | undefined)?.info;
    if (info?.Title && String(info.Title).trim().length > 0) title = String(info.Title).trim();
    if (info?.Author && String(info.Author).trim().length > 0) author = String(info.Author).trim();
  } catch {
    // keep defaults
  }

  const paragraphs: Paragraph[] = [];
  try {
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum += 1) {
      const page = await doc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items: PdfTextItem[] = content.items
        .filter(
          (it): it is import('pdfjs-dist/types/src/display/api').TextItem =>
            'str' in it && typeof (it as { str?: unknown }).str === 'string',
        )
        .map((it) => ({
          text: it.str,
          x: it.transform[4] ?? 0,
          y: viewport.height - (it.transform[5] ?? 0),
          width: it.width ?? 0,
          height: it.height ?? it.transform[0] ?? 12,
          fontSize: Math.abs(it.transform[0] ?? 12),
        }));

      const totalChars = items.reduce((acc, it) => acc + it.text.trim().length, 0);
      let pageParagraphs: string[] = [];

      if (totalChars < 15) {
        let hasImage = false;
        try {
          const ops = await page.getOperatorList();
          hasImage = ops.fnArray.some(
            (fn) =>
              fn === pdfjsLib.OPS.paintImageXObject ||
              fn === pdfjsLib.OPS.paintInlineImageXObject ||
              fn === pdfjsLib.OPS.paintImageMaskXObject,
          );
        } catch {
          // ignore operator list errors in test stubs
        }

        if (isScannedPage(totalChars, hasImage)) {
          try {
            const canvas = await renderPageToCanvas(page, 300);
            const ocrResult = await ingestScannedPage(md5Hex, pageNum, canvas);
            if (ocrResult.text.trim().length > 0) {
              const ocrItems: PdfTextItem[] = ocrResult.lines.map((l) => ({
                text: l.text,
                x: l.bbox.x0,
                y: l.bbox.y0,
                width: l.bbox.x1 - l.bbox.x0,
                height: l.bbox.y1 - l.bbox.y0,
                fontSize: Math.max(12, l.bbox.y1 - l.bbox.y0),
              }));
              const ocrFiltered = dropHeadersFooters(ocrItems, viewport.height);
              const { items: ocrOrdered } = assignColumns(ocrFiltered, viewport.width);
              const lineHeight = medianFontSize(ocrOrdered) * 1.2 || 14;
              const lines = groupLines(ocrOrdered, lineHeight);
              pageParagraphs = linesToParagraphs(lines, lineHeight);
            }
          } catch {
            // fallback to selectable text
          }
        }
      }

      if (pageParagraphs.length === 0) {
        const filtered = dropHeadersFooters(items, viewport.height);
        const { items: ordered } = assignColumns(filtered, viewport.width);
        const lineHeight = medianFontSize(ordered) * 1.2 || 14;
        const lines = groupLines(ordered, lineHeight);
        pageParagraphs = linesToParagraphs(lines, lineHeight);
      }

      for (const text of pageParagraphs) {
        if (text.trim().length === 0) continue;
        const locator: SourceLocator = { kind: 'pdf', page: pageNum, charOffset: 0 };
        paragraphs.push({ text, locator });
      }
    }
  } catch (err) {
    return { ok: false, error: { kind: 'io-error', reason: String(err) } };
  }

  if (paragraphs.length === 0) {
    return { ok: false, error: { kind: 'empty-document', reason: 'no selectable text' } };
  }

  const byteSize = data.byteLength;
  const book: DocumentBook = {
    id: `foliate:${md5Hex}`,
    title,
    author,
    chapters: [{ id: 'pdf', title, paragraphs, locator: { kind: 'pdf', page: 1, charOffset: 0 } }],
    paragraphs,
    format: 'pdf',
    byteSize,
    virtualLocations: Math.ceil(byteSize / 1500) || 1,
  };
  return { ok: true, book };
}

function medianFontSize(items: readonly PdfTextItem[]): number {
  if (items.length === 0) return 12;
  const sizes = [...items].map((i) => i.fontSize).sort((a, b) => a - b);
  return sizes[Math.floor(sizes.length / 2)] ?? 12;
}

interface Line {
  text: string;
  y: number;
}

export function groupLines(items: readonly PdfTextItem[], lineHeight: number): Line[] {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: Line[] = [];
  let current = '';
  let currentY = 0;
  let haveLine = false;
  for (const it of sorted) {
    if (!haveLine) {
      current = it.text;
      currentY = it.y;
      haveLine = true;
      continue;
    }
    if (Math.abs(it.y - currentY) > lineHeight * 0.5) {
      lines.push({ text: current.trim(), y: currentY });
      current = it.text;
      currentY = it.y;
    } else {
      current += (current.endsWith(' ') ? '' : ' ') + it.text;
    }
  }
  if (haveLine && current.trim().length > 0) lines.push({ text: current.trim(), y: currentY });
  return lines;
}

export function linesToParagraphs(lines: readonly Line[], lineHeight: number): string[] {
  const paragraphs: string[] = [];
  let current = '';
  let prevY = lines[0]?.y ?? 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === undefined) continue;
    if (i > 0 && line.y - prevY > lineHeight * 1.5 && current.length > 0) {
      paragraphs.push(current.trim());
      current = line.text;
    } else {
      current += (current.length > 0 ? ' ' : '') + line.text;
    }
    prevY = line.y;
  }
  if (current.trim().length > 0) paragraphs.push(current.trim());
  // Rejoin hyphenated line breaks: drop the hyphen + following whitespace only
  // when the hyphen terminates a word (word boundary), so spaced hyphens
  // (e.g. "foo - bar") are preserved.
  return paragraphs.map((p) => p.replace(/(\w)-\s+/g, '$1'));
}
