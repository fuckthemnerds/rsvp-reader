/**
 * Table of Contents panel for the navigation sidebar.
 *
 * Shows real chapters/bookmarks (EPUB spine, PDF outline bookmarks, or
 * markdown-style headings) plus a compact "Go to page" jump bar for PDFs.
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

interface PdfPageIndex {
	readonly firstByPage: Map<number, number>;
	readonly pages: number[];
	tokenForPage(page: number): number | undefined;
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
const TOC_PAGE_MARKER =
	/^(?:(?:\d+\s+)?(?:table of contents|contents|spis treści|inhaltsverzeichnis|sommaire|índice)(?:\s+\d+)?)$/i;

function detectHeadingEntries(
	paragraphs: readonly Paragraph[],
	totalTokens: number,
	resolve: (loc: SourceLocator | undefined) => number | undefined,
): TocEntry[] {
	const tocPages = new Set<number>();
	const pageLabelSets = new Map<number, Set<string>>();
	for (const p of paragraphs) {
		if (p.locator.kind !== "pdf") continue;
		const text = p.text.replace(/\s+/g, " ").trim();
		if (TOC_PAGE_MARKER.test(text)) tocPages.add(p.locator.page);
		const m = NUMBERED_CHAPTER.exec(text);
		if (m?.[1] && m[2]) {
			let set = pageLabelSets.get(p.locator.page);
			if (!set) {
				set = new Set();
				pageLabelSets.set(p.locator.page, set);
			}
			set.add(`${m[1]} ${m[2]}`.toLowerCase());
		}
	}
	for (const [pg, set] of pageLabelSets) {
		if (set.size >= 2) tocPages.add(pg);
	}

	const seenPages = new Set<number>();
	const seenLabels = new Set<string>();
	const entries: TocEntry[] = [];

	for (let i = 0; i < paragraphs.length; i += 1) {
		const p = paragraphs[i];
		if (!p) continue;
		const text = p.text.replace(/\s+/g, " ").trim();
		if (text.length === 0 || text.length > 100) continue;

		const page = p.locator.kind === "pdf" ? p.locator.page : -1;
		if (page >= 0 && (tocPages.has(page) || seenPages.has(page))) continue;
		const isBareNumbered = BARE_NUMBERED.test(text);
		if (!isBareNumbered && /\s\d{1,4}$/.test(text)) continue;

		const nm = NUMBERED_CHAPTER.exec(text);
		const sm = nm ? null : STANDALONE_SECTION.exec(text);
		if (!nm && !sm) continue;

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
		if (page >= 0) seenPages.add(page);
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
	filter.placeholder = "Filter chapters…";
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
		empty.textContent =
			pdfIndex.pages.length > 1 && entries.length === 0
				? "No bookmarks in this PDF. Jump to a page above, or re-import if the PDF has bookmarks."
				: "No table of contents available for this book.";
		filter.style.display = entries.length > 8 ? "" : "none";
		applyActive();
	}

	filter.addEventListener("input", renderList);
	renderList();

	return {
		element: root,
		update(u: TocPanelUpdate): void {
			entries = buildTocEntries(u.chapters, u.paragraphs, u.tokens);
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
		getEntries: () => entries,
	};
}
