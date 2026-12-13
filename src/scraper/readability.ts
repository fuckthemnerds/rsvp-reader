// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Mozilla Readability wrapper.
 *
 * Runs in a worker or main thread depending on platform. Uses the
 * `@mozilla/readability` package (MIT) with a JSDOM document.
 */

import { Readability } from "@mozilla/readability";
import DOMPurify from "dompurify";
import type { ReadabilityResult } from "./types";

function sanitizeHtml(html: string): string {
	const purifyConfig = {
		FORBID_TAGS: [
			"script",
			"iframe",
			"object",
			"embed",
			"form",
			"input",
			"button",
			"style",
		],
		FORBID_ATTR: ["onload", "onerror", "onclick", "onmouseover", "style"],
	};
	if (typeof DOMPurify === "function" && typeof window !== "undefined") {
		const p = (
			DOMPurify as unknown as (w: Window) => {
				sanitize: (s: string, cfg: unknown) => string;
			}
		)(window);
		return String(p.sanitize(html, purifyConfig));
	}
	return String(DOMPurify.sanitize(html, purifyConfig));
}

function parseHtmlDoc(html: string, url?: string): Document {
	if (typeof DOMParser !== "undefined") {
		const parser = new DOMParser();
		const doc = parser.parseFromString(html, "text/html");
		if (url && doc.head) {
			const base = doc.createElement("base");
			base.href = url;
			doc.head.appendChild(base);
		}
		return doc;
	}
	// Node fallback without DOMParser
	const req = typeof require !== "undefined" ? require : undefined;
	if (req) {
		const { JSDOM } = req("jsdom") as {
			JSDOM: new (
				h: string,
				opts?: { url?: string },
			) => { window: { document: Document } };
		};
		return new JSDOM(html, url ? { url } : undefined).window.document;
	}
	throw new Error("DOMParser is not available");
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
	const fallbackH1 = cleanDoc.querySelector("h1")?.textContent?.trim() || null;
	const fallbackTitle =
		cleanDoc.querySelector("title")?.textContent?.trim() || null;

	let article: ReturnType<Readability<string>["parse"]> = null;
	try {
		const reader = new Readability(cleanDoc, {
			charThreshold: 50,
			classesToPreserve: ["highlight", "code", "pre"],
		});
		article = reader.parse();
	} catch {
		// Continue to fallback below
	}

	const title =
		article?.title && article.title.trim() !== ""
			? article.title.trim()
			: fallbackH1 || fallbackTitle || "Untitled Web Clip";

	let content = article?.content ?? "";
	let textContent = article?.textContent ?? "";

	if (!textContent || textContent.trim().length < 50) {
		const container =
			cleanDoc.querySelector("main") ||
			cleanDoc.querySelector("article") ||
			cleanDoc.querySelector(".content") ||
			cleanDoc.querySelector("#content") ||
			cleanDoc.body;

		if (container) {
			const pElements = container.querySelectorAll(
				"p, h1, h2, h3, h4, h5, h6, li, blockquote",
			);
			if (pElements.length > 0) {
				const blocks: string[] = [];
				const texts: string[] = [];
				for (const el of Array.from(pElements)) {
					const t = el.textContent?.trim();
					if (t && t.length > 0) {
						blocks.push(`<p>${escapeHtml(t)}</p>`);
						texts.push(t);
					}
				}
				if (texts.length > 0) {
					content = blocks.join("\n");
					textContent = texts.join("\n\n");
				}
			} else {
				const raw = container.textContent?.trim() ?? "";
				if (raw.length > 0) {
					content = `<p>${escapeHtml(raw)}</p>`;
					textContent = raw;
				}
			}
		}
	}

	if (!textContent || textContent.trim().length === 0) {
		throw new Error("Readability produced no usable content");
	}

	return {
		title,
		byline: article?.byline ?? null,
		content,
		textContent,
		length: textContent.length,
		excerpt: article?.excerpt ?? "",
		siteName: article?.siteName ?? null,
	};
}

/**
 * Split Readability output into paragraphs.
 *
 * @param content - Sanitized HTML from Readability
 * @returns Array of paragraph objects with text and character offsets
 */
export function escapeHtml(text: string): string {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;");
}

function closestBlockElement(el: Element | null, body: Element): Element {
	let cur: Element | null = el;
	while (cur && cur !== body) {
		if (isBlockElement(cur)) return cur;
		cur = cur.parentElement;
	}
	return body;
}

export function splitIntoParagraphs(
	content: string,
): { readonly text: string; readonly charOffset: number }[] {
	const document = parseHtmlDoc(content);

	// Walk text & <br> nodes in order, grouping inline spans under their closest ancestor block.
	const paragraphs: { text: string; charOffset: number }[] = [];
	let charOffset = 0;

	const walkerFilter =
		typeof NodeFilter !== "undefined"
			? NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT
			: 5;
	const walker = document.createTreeWalker(document.body, walkerFilter, null);

	let currentText = "";
	let currentOffset = 0;
	let currentBlock: Element | null = null;

	while (walker.nextNode()) {
		const node = walker.currentNode;
		if (node.nodeType === 1) {
			if ((node as Element).tagName.toLowerCase() === "br") {
				if (currentText.length > 0 && !/\s$/.test(currentText)) {
					currentText += " ";
				}
			}
			continue;
		}
		if (node.nodeType !== 3) continue;

		const raw = node.textContent ?? "";
		const block = closestBlockElement(node.parentElement, document.body);

		if (raw.trim() === "") {
			if (
				currentText.length > 0 &&
				block === currentBlock &&
				!/\s$/.test(currentText)
			) {
				currentText += " ";
			}
			continue;
		}

		if (
			currentBlock !== null &&
			block !== currentBlock &&
			currentText.trim() !== ""
		) {
			const normalized = currentText.replace(/\s+/g, " ").trim();
			paragraphs.push({ text: normalized, charOffset: currentOffset });
			charOffset += normalized.length + 1;
			currentText = "";
		}

		if (currentText === "") {
			currentOffset = charOffset;
			currentBlock = block;
		}
		currentText += raw;
	}

	if (currentText.trim() !== "") {
		const normalized = currentText.replace(/\s+/g, " ").trim();
		paragraphs.push({ text: normalized, charOffset: currentOffset });
	}

	return paragraphs;
}

function isBlockElement(element: Element): boolean {
	const tag = element.tagName.toLowerCase();
	return (
		tag === "p" ||
		tag === "div" ||
		tag === "h1" ||
		tag === "h2" ||
		tag === "h3" ||
		tag === "h4" ||
		tag === "h5" ||
		tag === "h6" ||
		tag === "blockquote" ||
		tag === "li" ||
		tag === "pre" ||
		tag === "article" ||
		tag === "section"
	);
}
