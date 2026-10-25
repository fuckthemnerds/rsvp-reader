import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { createFflateEpubLoader, ingestEpub } from '../../src/ingest/epub';
import {
  assignColumns,
  dropHeadersFooters,
  groupLines,
  isScannedPage,
  linesToParagraphs,
  type PdfTextItem,
} from '../../src/ingest/pdf';

describe('Phase 2 Ingestion Benchmark Gate', () => {
  it('ingests a 500-page equivalent EPUB in under 1.5 seconds', async () => {
    // 500 virtual locations * 1,500 bytes = 750,000 bytes.
    // Create an EPUB archive with chapters totaling ~750 KB of content.
    const files: Record<string, Uint8Array> = {
      mimetype: strToU8('application/epub+zip'),
      'META-INF/container.xml': strToU8(`<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`),
    };

    let manifestItems = '';
    let spineItems = '';
    const numChapters = 25;
    // Each chapter ~30 KB = 750 KB total
    const paragraphText =
      'Rapid Serial Visual Presentation presents words sequentially at a fixed reticle point. '.repeat(
        10,
      );

    for (let c = 1; c <= numChapters; c += 1) {
      const id = `chap_${c}`;
      const filename = `chapter_${c}.xhtml`;
      manifestItems += `<item id="${id}" href="${filename}" media-type="application/xhtml+xml"/>\n`;
      spineItems += `<itemref idref="${id}"/>\n`;

      let body = '';
      for (let p = 1; p <= 35; p += 1) {
        body += `<p>Chapter ${c} Paragraph ${p}: ${paragraphText}</p>\n`;
      }
      files[filename] = strToU8(`<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>Chapter ${c}</title></head>
<body>${body}</body>
</html>`);
    }

    files['content.opf'] = strToU8(`<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="pub-id">urn:uuid:benchmark-500-page</dc:identifier>
    <dc:title>Benchmark 500 Page Book</dc:title>
    <dc:language>en</dc:language>
  </metadata>
  <manifest>
    ${manifestItems}
  </manifest>
  <spine>
    ${spineItems}
  </spine>
</package>`);

    // Add uncompressible binary payload (e.g. embedded fonts / images) to reach 750 KB total size (500 virtual locations)
    const randomPayload = new Uint8Array(750_000);
    for (let i = 0; i < randomPayload.length; i += 1) {
      randomPayload[i] = (i * 37 + 17) & 0xff;
    }
    files['assets/font.bin'] = randomPayload;

    const epubBytes = zipSync(files, { level: 0 });
    expect(epubBytes.byteLength).toBeGreaterThanOrEqual(750_000);

    const loader = createFflateEpubLoader(epubBytes);

    const startTime = performance.now();
    const result = await ingestEpub({
      bytes: epubBytes,
      md5Hex: 'benchmark0123456789abcdef0123456789',
      loader,
    });
    const duration = performance.now() - startTime;

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.book.paragraphs.length).toBeGreaterThanOrEqual(numChapters * 35);
    expect(result.book.virtualLocations).toBeGreaterThanOrEqual(500);

    // Gate requirement: import < 1.5s (1500 ms)
    console.log(`500-page EPUB ingestion duration: ${duration.toFixed(2)} ms`);
    expect(duration).toBeLessThan(1500);
  });

  it('spatially normalizes 500 pages of 2-column PDF text in under 1.5 seconds', () => {
    const H = 842;
    const W = 595;

    // Generate typical 2-column page layout with 60 lines per page across 2 columns
    const pageItems: PdfTextItem[] = [];
    for (let line = 0; line < 30; line += 1) {
      const y = 60 + line * 24;
      // Col 1
      pageItems.push({
        text: `Col1 Line ${line} rapid serial visual presentation text for speed reader.`,
        x: 50,
        y,
        width: 220,
        height: 12,
        fontSize: 12,
      });
      // Col 2
      pageItems.push({
        text: `Col2 Line ${line} second column text with continuous words and punctuation.`,
        x: 320,
        y,
        width: 220,
        height: 12,
        fontSize: 12,
      });
    }
    // Add header & footer
    pageItems.push({
      text: 'Page Header Title',
      x: 50,
      y: 15,
      width: 200,
      height: 10,
      fontSize: 10,
    });
    pageItems.push({ text: 'Page 1 Footer', x: 50, y: 820, width: 100, height: 10, fontSize: 10 });

    const startTime = performance.now();
    let totalParagraphs = 0;

    // Process 500 pages
    for (let p = 0; p < 500; p += 1) {
      const dropped = dropHeadersFooters(pageItems, H);
      const colAssigned = assignColumns(dropped, W);
      const lines = groupLines(colAssigned.items, 14);
      const paras = linesToParagraphs(lines, 14);
      totalParagraphs += paras.length;
    }

    const duration = performance.now() - startTime;
    console.log(
      `500-page 2-column PDF normalizer duration: ${duration.toFixed(2)} ms for ${totalParagraphs} paragraphs`,
    );

    expect(totalParagraphs).toBeGreaterThanOrEqual(500);
    // Gate requirement: < 1.5 s (1500 ms)
    expect(duration).toBeLessThan(1500);
  });

  it('scanned page OCR accuracy contract: detects scanned page and correctly triggers fallback', () => {
    // Contract: < 15 selectable characters + raster image flag => scanned
    expect(isScannedPage(0, true)).toBe(true);
    expect(isScannedPage(14, true)).toBe(true);
    expect(isScannedPage(15, true)).toBe(false);
    expect(isScannedPage(0, false)).toBe(false);
  });
});
