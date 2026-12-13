// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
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

import DOMPurify from "dompurify";
import { strFromU8, unzipSync } from "fflate";
import { EPUB } from "foliate-js/epub.js";
import * as CFI from "foliate-js/epubcfi.js";
import type { SourceLocator } from "../engine/types";
import type { DocumentBook, IngestResult, Paragraph } from "./types";

export interface EpubLoader {
	loadText(uri: string): Promise<string | null>;
	loadBlob(uri: string): Promise<Blob | ArrayBuffer | null>;
	getSize(uri: string): number | null;
}

/** Create an in-memory EpubLoader from an already-unzipped file map. */
export function createEpubLoaderFromFiles(
	files: Record<string, Uint8Array>,
): EpubLoader {
	const fileMap = new Map<string, Uint8Array>();
	for (const [key, val] of Object.entries(files)) {
		fileMap.set(key, val);
		fileMap.set(key.replace(/^\//, ""), val);
		fileMap.set(`/${key.replace(/^\//, "")}`, val);
	}

	function findFile(uri: string): Uint8Array | undefined {
		const clean = decodeURI(uri).replace(/^(\.+[/\\])+/, "");
		return (
			fileMap.get(clean) ??
			fileMap.get(`/${clean}`) ??
			fileMap.get(clean.replace(/^\//, ""))
		);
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

export const MAX_EPUB_UNCOMPRESSED_BYTES = 1024 * 1024 * 1024;
export const MAX_EPUB_ENTRIES = 10_000;

export function unzipEpubSafe(
	bytes: Uint8Array,
	limits?: { maxBytes?: number; maxEntries?: number },
): Record<string, Uint8Array> {
	const maxBytes = limits?.maxBytes ?? MAX_EPUB_UNCOMPRESSED_BYTES;
	const maxEntries = limits?.maxEntries ?? MAX_EPUB_ENTRIES;
	let entryCount = 0;
	let declaredBytes = 0;

	const files = unzipSync(bytes, {
		filter(file) {
			entryCount += 1;
			if (entryCount > maxEntries) {
				throw new Error(
					`EPUB archive exceeds maximum entry count (${maxEntries})`,
				);
			}
			declaredBytes += file.originalSize;
			if (declaredBytes > maxBytes) {
				throw new Error(
					`EPUB archive exceeds maximum uncompressed size (${maxBytes} bytes)`,
				);
			}
			return true;
		},
	});

	let actualBytes = 0;
	for (const data of Object.values(files)) {
		actualBytes += data.byteLength;
		if (actualBytes > maxBytes) {
			throw new Error(
				`EPUB archive exceeds maximum uncompressed size (${maxBytes} bytes)`,
			);
		}
	}

	return files;
}

/** Create an in-memory EpubLoader using fflate. */
export function createFflateEpubLoader(bytes: Uint8Array): EpubLoader {
	return createEpubLoaderFromFiles(unzipEpubSafe(bytes));
}

export interface EpubIngestOptions {
	readonly bytes: Uint8Array;
	readonly md5Hex: string;
	readonly loader: EpubLoader;
}

const PURIFY_CONFIG = {
	// Script execution must be disabled for untrusted e-book HTML.
	FORBID_TAGS: [
		"script",
		"iframe",
		"object",
		"embed",
		"form",
		"input",
		"button",
	],
	FORBID_ATTR: ["onload", "onerror", "onclick", "onmouseover"],
	// Preserve element ids so EPUB CFI locators remain addressable.
	ADD_ATTR: ["id"],
	// Disable DOM-clobbering protection so legitimate ids (e.g. "title") survive.
	SANITIZE_DOM: false,
};

export function sanitizeHtml(html: string): string {
	// Real DOMPurify with script execution disabled. EPUB HTML is untrusted.
	if (typeof window !== "undefined" && window.document) {
		try {
			const purify = (
				DOMPurify as unknown as (w: Window) => {
					sanitize: (s: string, cfg: unknown) => string;
				}
			)(window);
			return String(purify.sanitize(html, PURIFY_CONFIG));
		} catch {
			// fall through to manual fallback
		}
	}

	// Worker / Node fallback: try jsdom dynamically.
	try {
		const req =
			typeof require !== "undefined"
				? require
				: (globalThis as { require?: unknown }).require;
		if (typeof req === "function") {
			const { JSDOM } = (req as (m: string) => unknown)("jsdom") as {
				JSDOM: new (h: string) => { window: Window };
			};
			const win = new JSDOM("").window;
			const purify = (
				DOMPurify as unknown as (w: Window) => {
					sanitize: (s: string, cfg: unknown) => string;
				}
			)(win);
			return String(purify.sanitize(html, PURIFY_CONFIG));
		}
	} catch {
		// fall through to manual fallback
	}

	// Last-resort manual fallback (keeps prior behavior if DOMPurify unavailable).
	const doc = new DOMParser().parseFromString(html, "text/html");
	const forbiddenAttrs = new Set(
		PURIFY_CONFIG.FORBID_ATTR.map((a) => a.toLowerCase()),
	);

	for (const tag of PURIFY_CONFIG.FORBID_TAGS) {
		for (const node of Array.from(doc.querySelectorAll(tag))) {
			node.remove();
		}
	}

	for (const el of Array.from(doc.querySelectorAll("*"))) {
		for (const attr of Array.from(el.attributes)) {
			const name = attr.name.toLowerCase();
			if (forbiddenAttrs.has(name) || name.startsWith("on")) {
				el.removeAttribute(attr.name);
				continue;
			}
			const val = attr.value.trim().toLowerCase();
			if (
				(name === "href" || name === "src") &&
				val.startsWith("javascript:")
			) {
				el.removeAttribute(attr.name);
			}
		}
		if (
			PURIFY_CONFIG.FORBID_TAGS.map((t) => t.toLowerCase()).includes(
				el.tagName.toLowerCase(),
			)
		) {
			el.remove();
		}
	}

	let out = new XMLSerializer().serializeToString(doc);
	out = out.replace(/xmlns="([^"]*)"\s+xmlns="[^"]*"/g, 'xmlns="$1"');
	return out;
}

function titleFromMetadata(meta: unknown): string | undefined {
	const t = (meta as { title?: unknown } | undefined)?.title;
	if (typeof t === "string" && t.trim().length > 0) return t.trim();
	if (t && typeof t === "object") {
		const vals = Object.values(t as Record<string, unknown>).filter(
			(v) => typeof v === "string" && (v as string).trim().length > 0,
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
		if (typeof name === "string" && name.trim().length > 0) return name.trim();
		if (name && typeof name === "object") {
			const vals = Object.values(name as Record<string, unknown>).filter(
				(v) => typeof v === "string" && (v as string).trim().length > 0,
			);
			if (vals.length > 0) return String(vals[0]).trim();
		}
	}
	return undefined;
}

function getDeepFirstTextNode(node: Node): Node | null {
	if (node.nodeType === 3 || node.nodeType === 4) return node;
	for (let i = 0; i < node.childNodes.length; i += 1) {
		const child = node.childNodes[i];
		if (child) {
			const found = getDeepFirstTextNode(child);
			if (found) return found;
		}
	}
	return null;
}

export interface ParsedCfi {
	readonly raw: string;
	readonly spineStep: string;
	readonly innerPath: string;
	readonly charOffset: number;
	readonly isRange: boolean;
	readonly startOffset?: number;
	readonly endOffset?: number;
}

/**
 * Parses any standard or Foliate-wrapped CFI into structured components.
 */
export function parseCfi(cfi: string): ParsedCfi {
	const parsed = CFI.parse(cfi);

	if ("parent" in parsed) {
		// Range CFI
		const spineParts = parsed.parent.length > 1 ? parsed.parent[0] : null;
		const docParts =
			parsed.parent.length > 1 ? parsed.parent[1] : parsed.parent[0];
		const spineStep = spineParts
			? spineParts.map((p) => `/${p.index}`).join("")
			: "";
		const innerPath = docParts
			? docParts.map((p) => `/${p.index}${p.id ? `[${p.id}]` : ""}`).join("")
			: "";
		const startPart = parsed.start?.[0]?.[0];
		const endPart = parsed.end?.[0]?.[0];
		const startOffset =
			typeof startPart?.offset === "number" ? startPart.offset : 0;
		const endOffset = typeof endPart?.offset === "number" ? endPart.offset : 0;
		return {
			raw: cfi,
			spineStep,
			innerPath,
			charOffset: startOffset,
			isRange: true,
			startOffset,
			endOffset,
		};
	}

	// Single CFI
	const spineParts = parsed.length > 1 ? parsed[0] : null;
	const docParts = parsed.length > 1 ? parsed[1] : parsed[0];
	const spineStep = spineParts
		? spineParts.map((p) => `/${p.index}`).join("")
		: "";
	const innerPath = docParts
		? docParts.map((p) => `/${p.index}${p.id ? `[${p.id}]` : ""}`).join("")
		: "";
	const lastDocPart = docParts?.[docParts.length - 1];
	const charOffset =
		typeof lastDocPart?.offset === "number" ? lastDocPart.offset : 0;

	return {
		raw: cfi,
		spineStep,
		innerPath,
		charOffset,
		isRange: false,
	};
}

/**
 * Derives a granular sub-paragraph CFI pointing directly to a specific character offset.
 */
export function generateTokenCfi(
	paragraphCfi: string,
	charOffset: number,
): string {
	if (!paragraphCfi) return "";
	const unwrapped =
		paragraphCfi.startsWith("epubcfi(") && paragraphCfi.endsWith(")")
			? paragraphCfi.slice(8, -1)
			: paragraphCfi;

	let result: string;
	if (/:\d+$/.test(unwrapped)) {
		result = unwrapped.replace(/:\d+$/, `:${charOffset}`);
	} else if (/\/\d+$/.test(unwrapped)) {
		const match = unwrapped.match(/\/(\d+)$/);
		const num = match?.[1] ? parseInt(match[1], 10) : 0;
		if (num % 2 === 1) {
			result = `${unwrapped}:${charOffset}`;
		} else {
			result = `${unwrapped}/1:${charOffset}`;
		}
	} else {
		result = `${unwrapped}/1:${charOffset}`;
	}
	return `epubcfi(${result})`;
}

/**
 * Resolves a CFI (single or range) within a DOM document into a standard DOM Range.
 */
export function resolveCfiToRange(doc: Document, cfi: string): Range | null {
	try {
		const parsed = CFI.parse(cfi);
		if ("parent" in parsed) {
			const secondParent = parsed.parent[1];
			const docParts = {
				parent:
					parsed.parent.length > 1 && secondParent
						? [secondParent]
						: parsed.parent,
				...(parsed.start !== undefined ? { start: parsed.start } : {}),
				...(parsed.end !== undefined ? { end: parsed.end } : {}),
			};
			return CFI.toRange(doc, docParts);
		}
		const secondDoc = parsed[1];
		const docParts = parsed.length > 1 && secondDoc ? [secondDoc] : parsed;
		return CFI.toRange(doc, docParts);
	} catch {
		return null;
	}
}

/**
 * Converts a DOM Range to an EPUB CFI string, optionally joined to a spine step.
 */
export function rangeToCfi(range: Range, spineCfi?: string): string {
	try {
		const local = CFI.fromRange(range);
		if (spineCfi) {
			return CFI.joinIndir(spineCfi, local);
		}
		return local;
	} catch {
		return "";
	}
}

function extractCfiOffset(cfi: string): number {
	try {
		const parsed = CFI.parse(cfi);
		const target = "parent" in parsed ? parsed.parent : parsed;
		const docParts = target.length > 1 ? target[1] : target[0];
		const last = docParts?.[docParts.length - 1];
		return typeof last?.offset === "number" ? last.offset : 0;
	} catch {
		return 0;
	}
}

/**
 * Maps any target CFI (point or range) to the exact token index in a flat token list.
 */
export function findTokenIndexForCfi(
	tokens: readonly { readonly text: string; readonly locator: SourceLocator }[],
	targetCfi: string,
): number {
	if (!tokens || tokens.length === 0) return 0;
	if (!targetCfi) return 0;

	let searchCfi = targetCfi;
	try {
		searchCfi = CFI.collapse(targetCfi);
	} catch {
		searchCfi = targetCfi;
	}

	// 1. Exact match
	for (let i = 0; i < tokens.length; i += 1) {
		const tok = tokens[i];
		if (tok && tok.locator.kind === "cfi" && tok.locator.cfi === searchCfi) {
			return i;
		}
	}

	// 2. Relative CFI positioning via CFI.compare
	let bestIndex = 0;
	let foundLe = false;
	for (let i = 0; i < tokens.length; i += 1) {
		const tok = tokens[i];
		if (tok?.locator.kind !== "cfi") continue;
		try {
			const cmp = CFI.compare(tok.locator.cfi, searchCfi);
			if (cmp <= 0) {
				bestIndex = i;
				foundLe = true;
			} else {
				break;
			}
		} catch {
			// ignore compare errors for synthetic/non-standard CFIs
		}
	}

	// 3. If tokens share the same paragraph CFI and target has a sub-paragraph offset
	const targetOffset = extractCfiOffset(searchCfi);
	if (targetOffset > 0 && foundLe) {
		const bestTok = tokens[bestIndex];
		const paraCfi =
			bestTok && bestTok.locator.kind === "cfi" ? bestTok.locator.cfi : "";
		if (paraCfi) {
			const sameParaTokens: { index: number; text: string }[] = [];
			for (let i = 0; i < tokens.length; i += 1) {
				const t = tokens[i];
				if (t && t.locator.kind === "cfi" && t.locator.cfi === paraCfi) {
					sameParaTokens.push({ index: i, text: t.text });
				}
			}
			if (sameParaTokens.length > 1) {
				let cumOffset = 0;
				for (const item of sameParaTokens) {
					if (cumOffset + item.text.length >= targetOffset) {
						return item.index;
					}
					cumOffset += item.text.length + 1;
				}
				const last = sameParaTokens[sameParaTokens.length - 1];
				if (last) return last.index;
			}
		}
	}

	return bestIndex;
}

const BLOCK_SELECTOR = "p, h1, h2, h3, h4, h5, h6, li, blockquote, pre";

function extractOwnTextOutsideBlocks(
	node: Element,
	blockSelector: string,
): string {
	let out = "";
	for (const child of Array.from(node.childNodes)) {
		if (child.nodeType === 3) {
			out += child.textContent ?? "";
		} else if (child.nodeType === 1) {
			const el = child as Element;
			if (!el.matches(blockSelector)) {
				out += extractOwnTextOutsideBlocks(el, blockSelector);
			}
		}
	}
	return out;
}

export function extractParagraphs(
	doc: Document,
	chapterId: string,
): Paragraph[] {
	const out: Paragraph[] = [];
	const blocks = doc.querySelectorAll(BLOCK_SELECTOR);
	blocks.forEach((node, index) => {
		const rawText =
			node.querySelector(BLOCK_SELECTOR) !== null
				? extractOwnTextOutsideBlocks(node, BLOCK_SELECTOR)
				: (node.textContent ?? "");
		const text = rawText.replace(/\s+/g, " ").trim();
		if (text.length === 0) return;

		let cfi = "";
		try {
			if (typeof doc.createRange === "function") {
				const range = doc.createRange();
				const textNode = getDeepFirstTextNode(node);
				if (textNode) {
					range.setStart(textNode, 0);
					range.collapse(true);
				} else {
					range.selectNodeContents(node);
					range.collapse(true);
				}
				const localCfi = CFI.fromRange(range);
				cfi = CFI.joinIndir(chapterId, localCfi);
			}
		} catch {
			// Fallback if DOM range construction fails
		}

		if (!cfi) {
			cfi = `epubcfi(${chapterId}!/${index + 1})`;
		}
		const locator: SourceLocator = { kind: "cfi", cfi };
		out.push({ text, locator });
	});

	// Fallback: if no block elements found, split the body text by blank lines.
	if (out.length === 0) {
		const body = doc.body;
		if (body) {
			const bodyText = body.textContent ?? "";
			let runningOffset = 0;
			for (const chunk of bodyText.split(/\n\s*\n/)) {
				const text = chunk.replace(/\s+/g, " ").trim();
				if (text.length === 0) continue;
				const charIndex = bodyText.indexOf(chunk, runningOffset);
				runningOffset =
					(charIndex >= 0 ? charIndex : runningOffset) + chunk.length;
				let cfi = "";
				try {
					if (typeof doc.createRange === "function") {
						const range = doc.createRange();
						const textNode = getDeepFirstTextNode(body);
						if (textNode) {
							range.setStart(textNode, Math.max(0, charIndex));
							range.collapse(true);
							const localCfi = CFI.fromRange(range);
							cfi = CFI.joinIndir(chapterId, localCfi);
						}
					}
				} catch {
					// Fallback
				}
				if (!cfi) {
					cfi = `epubcfi(${chapterId}!/4/1:${Math.max(0, charIndex)})`;
				}
				out.push({ text, locator: { kind: "cfi", cfi } });
			}
		}
	}
	return out;
}

export async function ingestEpub(
	options: EpubIngestOptions,
): Promise<IngestResult> {
	const { md5Hex, loader } = options;
	let epub: InstanceType<typeof EPUB>;
	try {
		epub = new EPUB({
			loadText: (uri: string) => loader.loadText(uri),
			loadBlob: (uri: string) => loader.loadBlob(uri),
			getSize: (uri: string) => loader.getSize(uri) ?? 0,
			sha1: async () => "",
		});
		await epub.init();
	} catch (err) {
		return { ok: false, error: { kind: "parse-failed", reason: String(err) } };
	}

	const chapters: {
		id: string;
		title: string;
		paragraphs: Paragraph[];
		locator: SourceLocator;
	}[] = [];
	const allParagraphs: Paragraph[] = [];

	try {
		const sections =
			(epub as { sections?: { idref?: string }[] }).sections ?? [];
		for (let i = 0; i < sections.length; i += 1) {
			const section = sections[i];
			const id = section?.idref ?? `section-${i}`;
			// Real CFI from foliate's section (fallback to a synthetic step if absent).
			const sectionCfi = (section as { cfi?: unknown } | undefined)?.cfi;
			const baseCfi =
				typeof sectionCfi === "string" && sectionCfi.trim().length > 0
					? sectionCfi.trim()
					: `/6/${(i + 1) * 2}`;

			let doc: Document | null = null;
			try {
				const sec = section as {
					createDocument?: () => Promise<Document>;
					loadDocument?: (s: unknown) => Promise<Document>;
				};
				if (typeof sec.createDocument === "function") {
					doc = await sec.createDocument();
				} else if (typeof sec.loadDocument === "function") {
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
			const wrapped = clean.includes("<html")
				? clean
				: `<html xmlns="http://www.w3.org/1999/xhtml"><body>${clean}</body></html>`;
			const safeDoc = parser.parseFromString(wrapped, "application/xhtml+xml");

			const title =
				safeDoc.querySelector("title")?.textContent?.trim() ??
				`Chapter ${i + 1}`;
			const locator: SourceLocator = {
				kind: "cfi",
				cfi: `epubcfi(${baseCfi})`,
			};
			const paragraphs = extractParagraphs(safeDoc, baseCfi);
			chapters.push({ id, title, paragraphs, locator });
			allParagraphs.push(...paragraphs);
		}
	} catch (err) {
		return { ok: false, error: { kind: "parse-failed", reason: String(err) } };
	}

	if (allParagraphs.length === 0) {
		return {
			ok: false,
			error: { kind: "empty-document", reason: "no paragraphs extracted" },
		};
	}

	const epubMeta = (epub as { metadata?: unknown }).metadata;
	const metaTitle = titleFromMetadata(epubMeta);
	const metaAuthor = authorFromMetadata(epubMeta);

	const byteSize = options.bytes.byteLength;
	const book: DocumentBook = {
		id: `foliate:${md5Hex}`,
		title: metaTitle ?? chapters[0]?.title ?? "Untitled",
		author: metaAuthor ?? "Unknown",
		chapters: chapters.map((c) => ({
			id: c.id,
			title: c.title,
			paragraphs: c.paragraphs,
			locator: c.locator,
		})),
		paragraphs: allParagraphs,
		format: "epub",
		byteSize,
		virtualLocations: Math.ceil(byteSize / 1500) || 1,
	};
	return { ok: true, book };
}
