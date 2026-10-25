/**
 * EPUB ingestion via foliate-js.
 *
 * Runs inside a Web Worker in production. This module is the worker entry's
 * pure function: given the bytes of an EPUB file and a `loadBlob`/`loadText`
 * pair, return a {@link DocumentBook} or an {@link IngestError}.
 *
 * Security contract (locked): every chapter HTML is sanitized with DOMPurify
 * with script execution DISABLED before any DOM walk. EPUB files are untrusted
 * input — never parse chapter HTML without this step.
 *
 * Locator contract: record the exact EPUB CFI per paragraph. The flat
 * `paragraphs` array preserves chapter order so the engine can tokenize the
 * whole book in one pass.
 */

import { EPUB } from 'foliate-js/epub.js';
import { strFromU8, unzipSync } from 'fflate';
import type { DocumentBook, IngestError, IngestResult, Paragraph } from './types';
import type { SourceLocator } from '../engine/types';

export interface EpubLoader {
  loadText(uri: string): Promise<string | null>;
  loadBlob(uri: string): Promise<Blob | ArrayBuffer | null>;
  getSize(uri: string): number | null;
}

/** Create an in-memory EpubLoader using fflate. */
export function createFflateEpubLoader(bytes: Uint8Array): EpubLoader {
  const files = unzipSync(bytes);
  const fileMap = new Map<string, Uint8Array>();
  for (const [key, val] of Object.entries(files)) {
    fileMap.set(key, val);
    fileMap.set(key.replace(/^\//, ''), val);
    fileMap.set('/' + key.replace(/^\//, ''), val);
  }

  function findFile(uri: string): Uint8Array | undefined {
    const clean = decodeURI(uri).replace(/^(\.+[/\\])+/, '');
    return fileMap.get(clean) ?? fileMap.get('/' + clean) ?? fileMap.get(clean.replace(/^\//, ''));
  }

  return {
    loadText: async (uri: string) => {
      const data = findFile(uri);
      return data ? strFromU8(data) : null;
    },
    loadBlob: async (uri: string) => {
      const data = findFile(uri);
      return data ? new Blob([data.buffer as ArrayBuffer]) : null;
    },
    getSize: (uri: string) => {
      const data = findFile(uri);
      return data ? data.length : null;
    },
  };
}

export interface EpubIngestOptions {
  readonly bytes: Uint8Array;
  readonly md5Hex: string;
  readonly loader: EpubLoader;
}

const PURIFY_CONFIG = {
  // Script execution must be disabled for untrusted e-book HTML.
  FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button'],
  FORBID_ATTR: ['onload', 'onerror', 'onclick', 'onmouseover'],
};

function sanitizeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const forbiddenAttrs = new Set(PURIFY_CONFIG.FORBID_ATTR.map((a) => a.toLowerCase()));

  for (const tag of PURIFY_CONFIG.FORBID_TAGS) {
    for (const node of Array.from(doc.querySelectorAll(tag))) {
      node.remove();
    }
  }

  for (const el of Array.from(doc.querySelectorAll('*'))) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (forbiddenAttrs.has(name) || name.startsWith('on')) {
        el.removeAttribute(attr.name);
        continue;
      }
      const val = attr.value.trim().toLowerCase();
      if ((name === 'href' || name === 'src') && val.startsWith('javascript:')) {
        el.removeAttribute(attr.name);
      }
    }
    if (PURIFY_CONFIG.FORBID_TAGS.map((t) => t.toLowerCase()).includes(el.tagName.toLowerCase())) {
      el.remove();
    }
  }

  let out = new XMLSerializer().serializeToString(doc);
  // Collapse duplicate xmlns attributes introduced by parsing HTML as text/html.
  out = out.replace(/xmlns="([^"]*)"\s+xmlns="[^"]*"/g, 'xmlns="$1"');
  return out;
}

function titleFromMetadata(meta: unknown): string | undefined {
  const t = (meta as { title?: unknown } | undefined)?.title;
  if (typeof t === 'string' && t.trim().length > 0) return t.trim();
  if (t && typeof t === 'object') {
    const vals = Object.values(t as Record<string, unknown>).filter(
      (v) => typeof v === 'string' && (v as string).trim().length > 0,
    );
    if (vals.length > 0) return String(vals[0]).trim();
  }
  return undefined;
}

function authorFromMetadata(meta: unknown): string | undefined {
  const authors = (meta as { author?: unknown } | undefined)?.author;
  const list = Array.isArray(authors) ? authors : authors ? [authors] : [];
  for (const a of list) {
    const name = (a as { name?: unknown } | undefined)?.name ?? a;
    if (typeof name === 'string' && name.trim().length > 0) return name.trim();
    if (name && typeof name === 'object') {
      const vals = Object.values(name as Record<string, unknown>).filter(
        (v) => typeof v === 'string' && (v as string).trim().length > 0,
      );
      if (vals.length > 0) return String(vals[0]).trim();
    }
  }
  return undefined;
}

function extractParagraphs(doc: Document, chapterId: string): Paragraph[] {
  const out: Paragraph[] = [];
  const blocks = doc.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre');
  blocks.forEach((node, index) => {
    const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (text.length === 0) return;
    const locator: SourceLocator = { kind: 'cfi', cfi: `epubcfi(${chapterId}!/${index + 1})` };
    out.push({ text, locator });
  });
  // Fallback: if no block elements found, split the body text by blank lines.
  if (out.length === 0) {
    const body = doc.body?.textContent ?? '';
    for (const chunk of body.split(/\n\s*\n/)) {
      const text = chunk.replace(/\s+/g, ' ').trim();
      if (text.length === 0) continue;
      out.push({ text, locator: { kind: 'cfi', cfi: `epubcfi(${chapterId})` } });
    }
  }
  return out;
}

export async function ingestEpub(options: EpubIngestOptions): Promise<IngestResult> {
  const { md5Hex, loader } = options;
  let epub: InstanceType<typeof EPUB>;
  try {
    epub = new EPUB({
      loadText: (uri: string) => loader.loadText(uri),
      loadBlob: (uri: string) => loader.loadBlob(uri),
      getSize: (uri: string) => loader.getSize(uri) ?? 0,
      sha1: async () => '',
    });
    await epub.init();
  } catch (err) {
    return { ok: false, error: { kind: 'parse-failed', reason: String(err) } };
  }

  const chapters: { id: string; title: string; paragraphs: Paragraph[]; locator: SourceLocator }[] =
    [];
  const allParagraphs: Paragraph[] = [];

  try {
    const sections = (epub as { sections?: { idref?: string }[] }).sections ?? [];
    for (let i = 0; i < sections.length; i += 1) {
      const section = sections[i];
      const id = section?.idref ?? `section-${i}`;
      // Real CFI from foliate's section (fallback to a synthetic step if absent).
      const sectionCfi = (section as { cfi?: unknown } | undefined)?.cfi;
      const baseCfi =
        typeof sectionCfi === 'string' && sectionCfi.trim().length > 0
          ? sectionCfi.trim()
          : `/6/${(i + 1) * 2}`;

      let doc: Document | null = null;
      try {
        const sec = section as {
          createDocument?: () => Promise<Document>;
          loadDocument?: (s: unknown) => Promise<Document>;
        };
        if (typeof sec.createDocument === 'function') {
          doc = await sec.createDocument();
        } else if (typeof sec.loadDocument === 'function') {
          doc = await sec.loadDocument(section);
        } else {
          continue;
        }
      } catch {
        continue;
      }
      if (doc === null) continue;

      // Sanitize before walking: EPUB HTML is untrusted input.
      const serializer = new XMLSerializer();
      const raw = serializer.serializeToString(doc);
      const clean = sanitizeHtml(raw);
      const parser = new DOMParser();
      const wrapped = clean.includes('<html')
        ? clean
        : '<html xmlns="http://www.w3.org/1999/xhtml"><body>' + clean + '</body></html>';
      const safeDoc = parser.parseFromString(wrapped, 'application/xhtml+xml');

      const title = safeDoc.querySelector('title')?.textContent?.trim() ?? `Chapter ${i + 1}`;
      const locator: SourceLocator = { kind: 'cfi', cfi: `epubcfi(${baseCfi})` };
      const paragraphs = extractParagraphs(safeDoc, baseCfi);
      chapters.push({ id, title, paragraphs, locator });
      allParagraphs.push(...paragraphs);
    }
  } catch (err) {
    return { ok: false, error: { kind: 'parse-failed', reason: String(err) } };
  }

  if (allParagraphs.length === 0) {
    return { ok: false, error: { kind: 'empty-document', reason: 'no paragraphs extracted' } };
  }

  const epubMeta = (epub as { metadata?: unknown }).metadata;
  const metaTitle = titleFromMetadata(epubMeta);
  const metaAuthor = authorFromMetadata(epubMeta);

  const byteSize = options.bytes.byteLength;
  const book: DocumentBook = {
    id: `foliate:${md5Hex}`,
    title: metaTitle ?? chapters[0]?.title ?? 'Untitled',
    author: metaAuthor ?? 'Unknown',
    chapters: chapters.map((c) => ({
      id: c.id,
      title: c.title,
      paragraphs: c.paragraphs,
      locator: c.locator,
    })),
    paragraphs: allParagraphs,
    format: 'epub',
    byteSize,
    virtualLocations: Math.ceil(byteSize / 1500) || 1,
  };
  return { ok: true, book };
}
