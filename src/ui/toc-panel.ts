// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Table of Contents panel for the navigation sidebar.
 *
 * Sioyek-style collapsible hierarchical tree (collapsed by default, instant
 * search across all levels) supporting EPUB spine chapters, PDF bookmarks,
 * markdown headings, and numbered chapters/sub-chapters, plus a compact
 * "Go to page" jump bar for PDFs.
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
	focusFilter(): void;
	getEntries(): readonly TocEntry[];
}

interface PdfPageIndex {
	readonly firstByPage: Map<number, number>;
	readonly pages: number[];
	tokenForPage(page: number): number | undefined;
}

interface TreeMeta {
	readonly parentById: Map<string, string | null>;
	readonly hasChildren: Set<string>;
}

function percentForToken(tokenIndex: number, total: number): number {
	if (total <= 0) return 0;
	return Math.min(100, Math.max(0, Math.round((tokenIndex / total) * 100)));
}

function buildPdfPageIndex(tokens: readonly Token[]): PdfPageIndex {
	const firstByPage = new Map<number, number>();
	for (const token of tokens) {
		const loc = token.locator;
		if (loc.kind === "pdf" && !firstByPage.has(loc.page)) {
			firstByPage.set(loc.page, token.index);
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
			} else {
				lo = mid + 1;
			}
		}
		const key = found >= 0 ? pages[found] : pages[pages.length - 1];
		return key === undefined ? undefined : firstByPage.get(key);
	};

	return { firstByPage, pages, tokenForPage };
}

function buildTreeMeta(entries: readonly TocEntry[]): TreeMeta {
	const parentById = new Map<string, string | null>();
	const hasChildren = new Set<string>();
	const stack: { id: string; level: number }[] = [];
	for (const entry of entries) {
		while (stack.length > 0) {
			const top = stack[stack.length - 1];
			if (top && top.level >= entry.level) stack.pop();
			else break;
		}
		const parent = stack[stack.length - 1]?.id ?? null;
		parentById.set(entry.id, parent);
		if (parent !== null) hasChildren.add(parent);
		stack.push({ id: entry.id, level: entry.level });
	}
	return { parentById, hasChildren };
}

export function buildTocEntries(
	chapters: readonly Chapter[],
	paragraphs: readonly Paragraph[],
	tokens: readonly Token[],
): TocEntry[] {
	const firstByCfi = new Map<string, number>();
	const firstByWeb = new Map<string, number>();
	for (const token of tokens) {
		const loc = token.locator;
		if (loc.kind === "cfi") {
			if (!firstByCfi.has(loc.cfi)) firstByCfi.set(loc.cfi, token.index);
		} else if (loc.kind === "web-clip") {
			const key = `${loc.url}:${loc.charOffset}`;
			if (!firstByWeb.has(key)) firstByWeb.set(key, token.index);
		}
	}
	const pdfIndex = buildPdfPageIndex(tokens);

	const resolve = (loc: SourceLocator | undefined): number | undefined => {
		if (!loc) return undefined;
		if (loc.kind === "cfi") return firstByCfi.get(loc.cfi);
		if (loc.kind === "pdf") return pdfIndex.tokenForPage(loc.page);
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

	return detectHeadingEntries(paragraphs, total, resolve);
}

const NUMBERED_CHAPTER =
	/^(chapter|part|section|book|rozdział|część|kapitel|teil|chapitre|partie|capítulo|parte)\s+([0-9]+|[ivxlcdm]+)(?:[\s.:–—-]|$)/i;
const BARE_NUMBERED =
	/^(chapter|part|section|book|rozdział|część|kapitel|teil|chapitre|partie|capítulo|parte)\s+([0-9]+|[ivxlcdm]+)[.:]?$/i;
const STANDALONE_SECTION =
	/^(appendix|aneks|prologue|epilogue|preface|introduction|wstęp|zakończenie|bibliography|bibliografia)(?:[\s.:–—-]|$)/i;
const BARE_STANDALONE =
	/^(appendix|aneks|prologue|epilogue|preface|introduction|wstęp|zakończenie|bibliography|bibliografia)[.:]?$/i;
const NUMBERED_SUBSECTION = /^(\d+(?:\.\d+){1,3})\.?\s+([^\d\s].*)$/;
const TOC_PAGE_MARKER =
	/^(?:(?:\d+\s+)?(?:table of contents|contents|spis treści|inhaltsverzeichnis|sommaire|índice)(?:\s+\d+)?)$/i;

function detectHeadingEntries(
	paragraphs: readonly Paragraph[],
	totalTokens: number,
	resolve: (loc: SourceLocator | undefined) => number | undefined,
): TocEntry[] {
	const tocPages = new Set<number>();
	const pageChapterSets = new Map<number, Set<string>>();
	const pageSubCounts = new Map<number, number>();
	const pageHasInlineToc = new Set<number>();

	for (const p of paragraphs) {
		if (p.locator.kind !== "pdf") continue;
		const pg = p.locator.page;
		const text = p.text.replace(/\s+/g, " ").trim();
		if (TOC_PAGE_MARKER.test(text)) tocPages.add(pg);
		const inlineSubs = text.match(/\b\d+\.\d+(?:\.\d+)*\./g);
		if (inlineSubs && inlineSubs.length >= 3) pageHasInlineToc.add(pg);
		const cm = NUMBERED_CHAPTER.exec(text);
		if (cm?.[1] && cm[2]) {
			let set = pageChapterSets.get(pg);
			if (!set) {
				set = new Set();
				pageChapterSets.set(pg, set);
			}
			set.add(`${cm[1]} ${cm[2]}`.toLowerCase());
		}
		if (NUMBERED_SUBSECTION.test(text)) {
			pageSubCounts.set(pg, (pageSubCounts.get(pg) ?? 0) + 1);
		}
	}
	for (const [pg, set] of pageChapterSets) {
		if (set.size >= 2) tocPages.add(pg);
	}
	const sortedPages = Array.from(
		new Set([...pageHasInlineToc, ...pageSubCounts.keys()]),
	).sort((a, b) => a - b);
	for (const pg of sortedPages) {
		if (
			tocPages.has(pg - 1) &&
			(pageHasInlineToc.has(pg) || (pageSubCounts.get(pg) ?? 0) >= 5)
		) {
			tocPages.add(pg);
		}
	}

	const seenChapterPages = new Set<number>();
	const seenLabels = new Set<string>();
	const entries: TocEntry[] = [];

	for (let i = 0; i < paragraphs.length; i += 1) {
		const p = paragraphs[i];
		if (!p) continue;
		const text = p.text.replace(/\s+/g, " ").trim();
		if (text.length === 0 || text.length > 110) continue;

		const page = p.locator.kind === "pdf" ? p.locator.page : -1;
		if (page >= 0 && tocPages.has(page)) continue;
		const isBareNumbered = BARE_NUMBERED.test(text);
		if (!isBareNumbered && /\s\d{1,4}$/.test(text)) continue;

		const nm = NUMBERED_CHAPTER.exec(text);
		const sm = nm ? null : STANDALONE_SECTION.exec(text);
		if (nm || sm) {
			if (page >= 0 && seenChapterPages.has(page)) continue;
			const labelKey =
				nm?.[1] && nm[2]
					? `${nm[1]} ${nm[2]}`.toLowerCase()
					: (sm?.[1]?.toLowerCase() ?? "");
			if (!labelKey || seenLabels.has(labelKey)) continue;

			let title = text;
			if ((nm && isBareNumbered) || (sm && BARE_STANDALONE.test(text))) {
				const next = paragraphs[i + 1];
				if (
					next &&
					(page < 0 ||
						(next.locator.kind === "pdf" && next.locator.page === page))
				) {
					const nextText = next.text.replace(/\s+/g, " ").trim();
					if (
						nextText.length > 0 &&
						nextText.length < 90 &&
						!nextText.toLowerCase().startsWith(labelKey)
					) {
						title = `${text} — ${nextText}`;
					}
				}
			} else {
				const half = Math.floor(text.length / 2);
				if (
					text.length > 10 &&
					text.slice(0, half).trim() === text.slice(half).trim()
				) {
					title = text.slice(0, half).trim();
				}
			}

			seenLabels.add(labelKey);
			if (page >= 0) seenChapterPages.add(page);
			const tokenIndex = resolve(p.locator) ?? 0;
			const percent = percentForToken(tokenIndex, totalTokens);
			entries.push({
				id: `heading-${entries.length}`,
				title,
				meta: p.locator.kind === "pdf" ? `p. ${p.locator.page}` : `${percent}%`,
				level: 0,
				tokenIndex,
				percent,
			});
			continue;
		}

		const sub = NUMBERED_SUBSECTION.exec(text);
		if (!sub?.[1]) continue;
		if (text.endsWith(".") && text.length > 70) continue;
		const subKey = `sub:${sub[1]}`;
		if (seenLabels.has(subKey)) continue;
		seenLabels.add(subKey);
		const depth = Math.min(3, sub[1].split(".").length - 1);
		const tokenIndex = resolve(p.locator) ?? 0;
		const percent = percentForToken(tokenIndex, totalTokens);
		entries.push({
			id: `heading-${entries.length}`,
			title: text,
			meta: p.locator.kind === "pdf" ? `p. ${p.locator.page}` : `${percent}%`,
			level: depth,
			tokenIndex,
			percent,
		});
	}

	return entries.length >= 2 ? entries : [];
}

export function createTocPanel(
	doc: Document,
	options: TocPanelOptions,
): TocPanelHandle {
	const root = doc.createElement("div");
	root.className = "rsvp-toc-panel";

	const pageJump = doc.createElement("div");
	pageJump.className = "rsvp-toc-page-jump";
	pageJump.style.display = "none";

	const pageLabel = doc.createElement("span");
	pageLabel.className = "rsvp-toc-page-label";
	pageLabel.textContent = "Page";

	const pageInput = doc.createElement("input");
	pageInput.type = "number";
	pageInput.className = "rsvp-toc-page-input";
	pageInput.setAttribute("aria-label", "Go to page");

	const pageTotal = doc.createElement("span");
	pageTotal.className = "rsvp-toc-page-total";

	const pageGoBtn = doc.createElement("button");
	pageGoBtn.type = "button";
	pageGoBtn.className = "rsvp-toc-page-go";
	pageGoBtn.textContent = "Go";

	pageJump.append(pageLabel, pageInput, pageTotal, pageGoBtn);

	const filter = doc.createElement("input");
	filter.type = "search";
	filter.className = "rsvp-toc-filter";
	filter.placeholder = "Filter chapters & sections…";
	filter.setAttribute("aria-label", "Filter table of contents");
	filter.style.display = "none";

	const list = doc.createElement("div");
	list.className = "rsvp-toc-list";
	list.setAttribute("role", "list");

	const empty = doc.createElement("div");
	empty.className = "rsvp-toc-empty";
	empty.textContent = "No table of contents available for this book.";

	root.append(pageJump, filter, list, empty);

	let entries: TocEntry[] = [];
	let treeMeta: TreeMeta = { parentById: new Map(), hasChildren: new Set() };
	const expandedIds = new Set<string>();
	let buttons: HTMLButtonElement[] = [];
	let currentToken = 0;
	let pdfIndex: PdfPageIndex = {
		firstByPage: new Map(),
		pages: [],
		tokenForPage: () => undefined,
	};

	function handlePageJump(): void {
		const pages = pdfIndex.pages;
		const minPage = pages[0];
		const maxPage = pages[pages.length - 1];
		if (minPage === undefined || maxPage === undefined) return;
		const parsed = Number.parseInt(pageInput.value, 10);
		if (!Number.isFinite(parsed)) return;
		const clamped = Math.min(maxPage, Math.max(minPage, parsed));
		const tokenIndex = pdfIndex.tokenForPage(clamped);
		if (tokenIndex !== undefined) {
			options.onJump(tokenIndex);
		}
	}

	pageGoBtn.addEventListener("click", handlePageJump);
	pageInput.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			handlePageJump();
		}
	});

	function isVisibleInTree(entryId: string): boolean {
		let cur = treeMeta.parentById.get(entryId) ?? null;
		while (cur !== null) {
			if (!expandedIds.has(cur)) return false;
			cur = treeMeta.parentById.get(cur) ?? null;
		}
		return true;
	}

	function applyActive(): void {
		let activeIdx = -1;
		for (let i = 0; i < entries.length; i += 1) {
			const e = entries[i];
			if (e && e.tokenIndex <= currentToken) activeIdx = i;
		}
		let targetId: string | undefined =
			activeIdx >= 0 ? entries[activeIdx]?.id : undefined;
		if (targetId !== undefined && filter.value.trim().length === 0) {
			while (targetId !== undefined && !isVisibleInTree(targetId)) {
				targetId = treeMeta.parentById.get(targetId) ?? undefined;
			}
		}
		for (const btn of buttons) {
			const isActive =
				targetId !== undefined && btn.dataset.entryId === targetId;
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
		const isFiltering = q.length > 0;
		const visible = isFiltering
			? entries.filter(
					(e) =>
						e.title.toLowerCase().includes(q) ||
						e.meta.toLowerCase().includes(q),
				)
			: entries.filter((e) => isVisibleInTree(e.id));
		const showToggleCol = !isFiltering && treeMeta.hasChildren.size > 0;
		buttons = [];
		const rows = visible.map((entry) => {
			const row = doc.createElement("div");
			row.className = "rsvp-toc-row";
			row.style.paddingLeft = `${8 + Math.min(entry.level, 3) * 14}px`;

			if (showToggleCol) {
				if (treeMeta.hasChildren.has(entry.id)) {
					const expanded = expandedIds.has(entry.id);
					const toggle = doc.createElement("button");
					toggle.type = "button";
					toggle.className = "rsvp-toc-toggle";
					toggle.setAttribute("aria-expanded", String(expanded));
					toggle.setAttribute("aria-label", "Toggle subsections");
					toggle.textContent = expanded ? "▾" : "▸";
					toggle.addEventListener("click", (e) => {
						e.stopPropagation();
						if (expandedIds.has(entry.id)) expandedIds.delete(entry.id);
						else expandedIds.add(entry.id);
						renderList();
					});
					row.append(toggle);
				} else {
					const spacer = doc.createElement("span");
					spacer.className = "rsvp-toc-toggle-spacer";
					spacer.setAttribute("aria-hidden", "true");
					row.append(spacer);
				}
			}

			const btn = doc.createElement("button");
			btn.type = "button";
			btn.className = "rsvp-toc-item";
			btn.dataset.tokenIndex = String(entry.tokenIndex);
			btn.dataset.entryId = entry.id;
			const title = doc.createElement("span");
			title.className = "rsvp-toc-title";
			title.textContent = entry.title;
			const meta = doc.createElement("span");
			meta.className = "rsvp-toc-meta";
			meta.textContent = entry.meta;
			btn.append(title, meta);
			btn.addEventListener("click", () => options.onJump(entry.tokenIndex));
			buttons.push(btn);
			row.append(btn);
			return row;
		});
		list.replaceChildren(...rows);
		list.style.display = entries.length > 0 ? "" : "none";
		empty.style.display = entries.length > 0 ? "none" : "";
		empty.textContent =
			pdfIndex.pages.length > 1 && entries.length === 0
				? "No bookmarks in this PDF. Jump to a page above, or re-import if the PDF has bookmarks."
				: "No table of contents available for this book.";
		filter.style.display = entries.length > 5 ? "" : "none";
		applyActive();
	}

	filter.addEventListener("input", renderList);
	renderList();

	return {
		element: root,
		update(u: TocPanelUpdate): void {
			entries = buildTocEntries(u.chapters, u.paragraphs, u.tokens);
			treeMeta = buildTreeMeta(entries);
			expandedIds.clear();
			pdfIndex = buildPdfPageIndex(u.tokens);
			currentToken = u.currentTokenIndex;
			filter.value = "";
			const minPage = pdfIndex.pages[0];
			const maxPage = pdfIndex.pages[pdfIndex.pages.length - 1];
			if (
				pdfIndex.pages.length > 1 &&
				minPage !== undefined &&
				maxPage !== undefined
			) {
				pageJump.style.display = "";
				pageInput.min = String(minPage);
				pageInput.max = String(maxPage);
				pageInput.placeholder = String(minPage);
				pageInput.value = "";
				pageTotal.textContent = `/ ${maxPage}`;
			} else {
				pageJump.style.display = "none";
				pageInput.value = "";
				pageTotal.textContent = "";
			}
			renderList();
		},
		setCurrentTokenIndex(tokenIndex: number): void {
			currentToken = tokenIndex;
			applyActive();
		},
		focusFilter(): void {
			if (filter.style.display !== "none") filter.focus();
		},
		getEntries: () => entries,
	};
}
