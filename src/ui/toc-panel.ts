/**
 * Table of Contents panel for the navigation sidebar.
 *
 * Entries come from (in order): multi-chapter books (EPUB spine / PDF
 * bookmarks), PDF page fallback, markdown-style headings, or a single chapter.
 * All token lookups are O(T) maps built once per `update`.
 */

import type { SourceLocator, Token } from "../engine/types";
import type { Chapter, Paragraph } from "../ingest/types";

export interface TocEntry {
	readonly id: string;
	readonly title: string;
	readonly meta: string;
	readonly level: number;
	readonly tokenIndex: number;
	readonly percent: number;
}

export interface TocPanelUpdate {
	readonly chapters: readonly Chapter[];
	readonly paragraphs: readonly Paragraph[];
	readonly tokens: readonly Token[];
	readonly currentTokenIndex: number;
}

export interface TocPanelOptions {
	readonly onJump: (tokenIndex: number) => void;
}

export interface TocPanelHandle {
	readonly element: HTMLElement;
	update(update: TocPanelUpdate): void;
	setCurrentTokenIndex(tokenIndex: number): void;
	getEntries(): readonly TocEntry[];
}

const SNIPPET_MAX = 48;

function percentForToken(tokenIndex: number, total: number): number {
	if (total <= 0) return 0;
	return Math.min(100, Math.max(0, Math.round((tokenIndex / total) * 100)));
}

function snippet(text: string): string {
	const clean = text.replace(/\s+/g, " ").trim();
	return clean.length > SNIPPET_MAX
		? `${clean.slice(0, SNIPPET_MAX - 1)}…`
		: clean;
}

export function buildTocEntries(
	chapters: readonly Chapter[],
	paragraphs: readonly Paragraph[],
	tokens: readonly Token[],
): TocEntry[] {
	const firstByCfi = new Map<string, number>();
	const firstByPage = new Map<number, number>();
	const firstByWeb = new Map<string, number>();
	for (const token of tokens) {
		const loc = token.locator;
		if (loc.kind === "cfi") {
			if (!firstByCfi.has(loc.cfi)) firstByCfi.set(loc.cfi, token.index);
		} else if (loc.kind === "pdf") {
			if (!firstByPage.has(loc.page)) firstByPage.set(loc.page, token.index);
		} else {
			const key = `${loc.url}:${loc.charOffset}`;
			if (!firstByWeb.has(key)) firstByWeb.set(key, token.index);
		}
	}
	const pages = Array.from(firstByPage.keys()).sort((a, b) => a - b);

	const tokenForPage = (page: number): number | undefined => {
		const exact = firstByPage.get(page);
		if (exact !== undefined) return exact;
		let lo = 0;
		let hi = pages.length - 1;
		let found = -1;
		while (lo <= hi) {
			const mid = (lo + hi) >> 1;
			const p = pages[mid];
			if (p !== undefined && p >= page) {
				found = mid;
				hi = mid - 1;
			} else lo = mid + 1;
		}
		const key = found >= 0 ? pages[found] : pages[pages.length - 1];
		return key === undefined ? undefined : firstByPage.get(key);
	};

	const resolve = (loc: SourceLocator | undefined): number | undefined => {
		if (!loc) return undefined;
		if (loc.kind === "cfi") return firstByCfi.get(loc.cfi);
		if (loc.kind === "pdf") return tokenForPage(loc.page);
		return firstByWeb.get(`${loc.url}:${loc.charOffset}`);
	};

	const total = tokens.length;

	if (chapters.length > 1) {
		let prev = 0;
		return chapters.map((chapter, i) => {
			const tokenIndex =
				resolve(chapter.locator) ??
				resolve(chapter.paragraphs[0]?.locator) ??
				prev;
			prev = tokenIndex;
			const percent = percentForToken(tokenIndex, total);
			return {
				id: chapter.id || `chapter-${i}`,
				title: chapter.title.trim() || `Section ${i + 1}`,
				meta:
					chapter.locator.kind === "pdf"
						? `p. ${chapter.locator.page}`
						: `${percent}%`,
				level: chapter.level ?? 0,
				tokenIndex,
				percent,
			};
		});
	}

	if (pages.length > 1) {
		const firstTextByPage = new Map<number, string>();
		for (const p of paragraphs) {
			if (p.locator.kind === "pdf" && !firstTextByPage.has(p.locator.page)) {
				firstTextByPage.set(p.locator.page, p.text);
			}
		}
		return pages.map((page) => {
			const tokenIndex = firstByPage.get(page) ?? 0;
			const text = snippet(firstTextByPage.get(page) ?? "");
			return {
				id: `page-${page}`,
				title: text.length > 0 ? text : `Page ${page}`,
				meta: `p. ${page}`,
				level: 0,
				tokenIndex,
				percent: percentForToken(tokenIndex, total),
			};
		});
	}

	const headings: TocEntry[] = [];
	for (const p of paragraphs) {
		const m = /^(#{1,3})\s+(.+)$/.exec(p.text);
		if (!m?.[1] || !m[2]) continue;
		const tokenIndex = resolve(p.locator) ?? 0;
		const percent = percentForToken(tokenIndex, total);
		headings.push({
			id: `heading-${headings.length}`,
			title: m[2].trim(),
			meta: `${percent}%`,
			level: m[1].length - 1,
			tokenIndex,
			percent,
		});
	}
	if (headings.length >= 2) return headings;

	const only = chapters[0];
	if (only && total > 0) {
		return [
			{
				id: only.id || "chapter-0",
				title: only.title.trim() || "Start",
				meta: "0%",
				level: 0,
				tokenIndex: 0,
				percent: 0,
			},
		];
	}
	return [];
}

export function createTocPanel(
	doc: Document,
	options: TocPanelOptions,
): TocPanelHandle {
	const root = doc.createElement("div");
	root.className = "rsvp-toc-panel";

	const filter = doc.createElement("input");
	filter.type = "search";
	filter.className = "rsvp-toc-filter";
	filter.placeholder = "Filter chapters or pages…";
	filter.setAttribute("aria-label", "Filter table of contents");
	filter.style.display = "none";

	const list = doc.createElement("div");
	list.className = "rsvp-toc-list";
	list.setAttribute("role", "list");

	const empty = doc.createElement("div");
	empty.className = "rsvp-toc-empty";
	empty.textContent = "No table of contents available for this book.";

	root.append(filter, list, empty);

	let entries: TocEntry[] = [];
	let buttons: HTMLButtonElement[] = [];
	let currentToken = 0;

	function applyActive(): void {
		let activeIdx = -1;
		for (let i = 0; i < entries.length; i += 1) {
			const e = entries[i];
			if (e && e.tokenIndex <= currentToken) activeIdx = i;
		}
		const activeId = activeIdx >= 0 ? entries[activeIdx]?.id : undefined;
		for (const btn of buttons) {
			const isActive =
				activeId !== undefined && btn.dataset.entryId === activeId;
			btn.classList.toggle("is-active", isActive);
			if (isActive) {
				btn.setAttribute("aria-current", "true");
				if (typeof btn.scrollIntoView === "function") {
					try {
						btn.scrollIntoView({ block: "nearest" });
					} catch {
						// ignore
					}
				}
			} else btn.removeAttribute("aria-current");
		}
	}

	function renderList(): void {
		const q = filter.value.trim().toLowerCase();
		const visible =
			q.length === 0
				? entries
				: entries.filter(
						(e) =>
							e.title.toLowerCase().includes(q) ||
							e.meta.toLowerCase().includes(q),
					);
		buttons = visible.map((entry) => {
			const btn = doc.createElement("button");
			btn.type = "button";
			btn.className = "rsvp-toc-item";
			btn.dataset.tokenIndex = String(entry.tokenIndex);
			btn.dataset.entryId = entry.id;
			btn.style.paddingLeft = `${16 + Math.min(entry.level, 3) * 14}px`;
			const title = doc.createElement("span");
			title.className = "rsvp-toc-title";
			title.textContent = entry.title;
			const meta = doc.createElement("span");
			meta.className = "rsvp-toc-meta";
			meta.textContent = entry.meta;
			btn.append(title, meta);
			btn.addEventListener("click", () => options.onJump(entry.tokenIndex));
			return btn;
		});
		list.replaceChildren(...buttons);
		list.style.display = entries.length > 0 ? "" : "none";
		empty.style.display = entries.length > 0 ? "none" : "";
		filter.style.display = entries.length > 8 ? "" : "none";
		applyActive();
	}

	filter.addEventListener("input", renderList);
	renderList();

	return {
		element: root,
		update(u: TocPanelUpdate): void {
			entries = buildTocEntries(u.chapters, u.paragraphs, u.tokens);
			currentToken = u.currentTokenIndex;
			filter.value = "";
			renderList();
		},
		setCurrentTokenIndex(tokenIndex: number): void {
			currentToken = tokenIndex;
			applyActive();
		},
		getEntries: () => entries,
	};
}
