// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import type { Player, PlayerState } from "../engine/player";
import type { Chunk, SourceLocator } from "../engine/types";
import type { Annotation, HighlightColor } from "../storage/db";
import { iconClose, iconHighlight, iconNote } from "./icons";
import type { ViewportHandle } from "./viewport";

export interface StructuredParagraphInput {
	readonly text: string;
	readonly locator: unknown;
	readonly isHeading?: boolean;
	readonly headingLevel?: 1 | 2 | 3;
}

export interface PauseViewHandle {
	readonly element: HTMLElement;
	toggle(): boolean;
	open(): void;
	close(): void;
	isOpen(): boolean;
	setAutoMode(enabled: boolean, options?: { silent?: boolean }): void;
	setOnAutoModeChange?(cb: (enabled: boolean) => void): void;
	isAutoMode(): boolean;
	setParagraphs(paragraphs: readonly StructuredParagraphInput[]): void;
	setChunks(chunks: readonly Chunk[]): void;
	setDocument(
		paragraphs: readonly StructuredParagraphInput[],
		chunks: readonly Chunk[],
	): void;
	setAnnotations(annotations: readonly Annotation[]): void;
	setOnAddAnnotation(
		cb: (
			annotation: Omit<Annotation, "id" | "createdAt" | "updatedAt">,
		) => void,
	): void;
	setOnOpenNoteInSidebar?(
		cb: (draft: {
			startToken: number;
			endToken: number;
			locator: SourceLocator;
			selectedText: string;
		}) => void,
	): void;
	setPlayer(player: Player): void;
	setSearchMatch?(
		match: {
			readonly startTokenIndex: number;
			readonly endTokenIndex: number;
		} | null,
	): void;
	destroy(): void;
}

function locatorKey(locator: unknown): string | null {
	if (locator !== null && typeof locator === "object") {
		const rec = locator as Record<string, unknown>;
		if (rec.kind === "cfi" && typeof rec.cfi === "string") {
			return `cfi:${rec.cfi}`;
		}
		if (
			rec.kind === "pdf" &&
			typeof rec.page === "number" &&
			typeof rec.charOffset === "number"
		) {
			return `pdf:${rec.page}:${rec.charOffset}`;
		}
		if (
			rec.kind === "web-clip" &&
			typeof rec.url === "string" &&
			typeof rec.charOffset === "number"
		) {
			return `web-clip:${rec.url}:${rec.charOffset}`;
		}
		try {
			return `json:${JSON.stringify(locator)}`;
		} catch {
			return null;
		}
	}
	return `prim:${typeof locator}:${String(locator)}`;
}

function sameLocator(a: unknown, b: unknown): boolean {
	const ka = locatorKey(a);
	const kb = locatorKey(b);
	if (ka !== null && kb !== null) return ka === kb;
	return a === b;
}

function seekPlayer(player: Player, index: number): void {
	const candidate = player as Player & {
		seekToChunk?: (value: number) => void;
	};
	if (typeof candidate.seekToChunk === "function") {
		candidate.seekToChunk(index);
		return;
	}
	player.seek(index);
}

function normalizeParagraphs(value: readonly StructuredParagraphInput[]): {
	text: string;
	locator: unknown;
	isHeading?: boolean;
	headingLevel?: 1 | 2 | 3;
}[] {
	return value.map((paragraph) => {
		const item: {
			text: string;
			locator: unknown;
			isHeading?: boolean;
			headingLevel?: 1 | 2 | 3;
		} = {
			text: paragraph.text,
			locator: paragraph.locator,
		};
		if (paragraph.isHeading !== undefined) {
			item.isHeading = paragraph.isHeading;
		}
		if (paragraph.headingLevel !== undefined) {
			item.headingLevel = paragraph.headingLevel;
		}
		return item;
	});
}

function parseHeading(paragraph: {
	text: string;
	isHeading?: boolean;
	headingLevel?: 1 | 2 | 3;
}): {
	isHeading: boolean;
	level: 1 | 2 | 3;
	cleanText: string;
} {
	if (paragraph.isHeading) {
		return {
			isHeading: true,
			level: paragraph.headingLevel ?? 1,
			cleanText: paragraph.text,
		};
	}
	const match = paragraph.text.match(/^(#{1,3})\s+(.*)$/);
	if (match?.[1] && match[2]) {
		const level = match[1].length as 1 | 2 | 3;
		return {
			isHeading: true,
			level,
			cleanText: match[2],
		};
	}
	return {
		isHeading: false,
		level: 1,
		cleanText: paragraph.text,
	};
}

export function createPauseView(
	player: Player,
	viewport: ViewportHandle,
): PauseViewHandle {
	const doc = viewport.element.ownerDocument ?? document;

	let currentPlayer: Player = player;
	let autoMode = false;
	let open = false;
	let paragraphs: {
		text: string;
		locator: unknown;
		isHeading?: boolean;
		headingLevel?: 1 | 2 | 3;
	}[] = [];
	let chunks: Chunk[] = [];
	let mapsDirty = false;
	let chunkIndexByChunk = new Map<Chunk, number>();
	let chunksByLocatorKey = new Map<string, Chunk[]>();
	let paragraphIndexByLocatorKey = new Map<string, number>();
	let annotations: readonly Annotation[] = [];
	let searchMatch: {
		readonly startTokenIndex: number;
		readonly endTokenIndex: number;
	} | null = null;
	let onAddAnnotationCallback:
		| ((
				annotation: Omit<Annotation, "id" | "createdAt" | "updatedAt">,
		  ) => Promise<void> | void)
		| null = null;
	let onOpenNoteInSidebarCallback:
		| ((draft: {
				startToken: number;
				endToken: number;
				locator: SourceLocator;
				selectedText: string;
		  }) => void)
		| null = null;
	let unsubscribe: (() => void) | null = null;

	const element = doc.createElement("div");
	element.className = "rsvp-reader-context rsvp-pause-view";
	element.setAttribute("aria-label", "Chapter context view");

	const header = doc.createElement("div");
	header.className = "rsvp-context-header rsvp-pause-header";

	const titleGroup = doc.createElement("div");
	titleGroup.className = "rsvp-context-title-group rsvp-pause-title-group";

	const heading = doc.createElement("h2");
	heading.textContent = "Chapter Context";

	const switchBtn = doc.createElement("button");
	switchBtn.type = "button";
	switchBtn.setAttribute("role", "switch");
	switchBtn.className =
		"rsvp-toggle-switch rsvp-context-auto-toggle rsvp-pause-auto-toggle";
	switchBtn.setAttribute("aria-checked", String(autoMode));

	const switchTrack = doc.createElement("span");
	switchTrack.className = `rsvp-toggle-track ${autoMode ? "is-checked" : ""}`;

	const switchThumb = doc.createElement("span");
	switchThumb.className = "rsvp-toggle-thumb";
	switchTrack.append(switchThumb);

	const switchLabel = doc.createElement("span");
	switchLabel.className = "rsvp-toggle-label";
	switchLabel.textContent = "Show on Pause";

	switchBtn.append(switchTrack, switchLabel);

	function updateSwitchUI(checked: boolean): void {
		switchBtn.setAttribute("aria-checked", String(checked));
		if (checked) {
			switchTrack.classList.add("is-checked");
			switchBtn.classList.add("is-checked");
		} else {
			switchTrack.classList.remove("is-checked");
			switchBtn.classList.remove("is-checked");
		}
	}

	switchBtn.addEventListener("click", () => {
		setAutoMode(!autoMode);
	});

	switchBtn.addEventListener("keydown", (e: KeyboardEvent) => {
		if (e.key === " " || e.key === "Enter") {
			e.preventDefault();
			setAutoMode(!autoMode);
		}
	});

	titleGroup.append(heading, switchBtn);

	const headerActions = doc.createElement("div");
	headerActions.className = "rsvp-context-header-actions";

	const quickHighlightBtn = doc.createElement("button");
	quickHighlightBtn.type = "button";
	quickHighlightBtn.className =
		"rsvp-context-action-btn rsvp-context-highlight-btn";
	quickHighlightBtn.title = "Highlight selection or current chunk (B)";
	quickHighlightBtn.setAttribute(
		"aria-label",
		"Highlight selection or current chunk",
	);
	quickHighlightBtn.append(iconHighlight());
	const quickHighlightLabel = doc.createElement("span");
	quickHighlightLabel.textContent = "Highlight";
	quickHighlightBtn.append(quickHighlightLabel);

	const quickNoteBtn = doc.createElement("button");
	quickNoteBtn.type = "button";
	quickNoteBtn.className = "rsvp-context-action-btn rsvp-context-note-btn";
	quickNoteBtn.title = "Add note to selection or current chunk (N)";
	quickNoteBtn.setAttribute(
		"aria-label",
		"Add note to selection or current chunk",
	);
	const quickNoteIcon = iconNote();
	quickNoteIcon.setAttribute("width", "16");
	quickNoteIcon.setAttribute("height", "16");
	quickNoteBtn.append(quickNoteIcon);
	const quickNoteLabel = doc.createElement("span");
	quickNoteLabel.textContent = "Note";
	quickNoteBtn.append(quickNoteLabel);

	const closeButton = doc.createElement("button");
	closeButton.className = "rsvp-context-close rsvp-pause-close";
	closeButton.type = "button";
	closeButton.title = "Close context view (Esc or V)";
	closeButton.setAttribute("aria-label", "Close context view");
	closeButton.append(iconClose());
	closeButton.addEventListener("click", () => closeView());

	headerActions.append(quickHighlightBtn, quickNoteBtn, closeButton);
	header.append(titleGroup, headerActions);

	const content = doc.createElement("div");
	content.className = "rsvp-context-scroll rsvp-pause-content";
	element.append(header, content);

	let suppressNextClick = false;

	function getActiveChunkDraft(): {
		startToken: number;
		endToken: number;
		selectedText: string;
		locator: SourceLocator;
	} | null {
		const state = currentPlayer.getState();
		const activeChunk = state.chunk ?? chunks[state.chunkIndex];
		if (!activeChunk || activeChunk.tokens.length === 0) return null;
		const startToken = activeChunk.startIndex;
		const endToken =
			activeChunk.tokens[activeChunk.tokens.length - 1]?.index ?? startToken;
		const locator = activeChunk.tokens[0]?.locator ?? {
			kind: "cfi" as const,
			cfi: "",
		};
		return {
			startToken,
			endToken,
			selectedText: activeChunk.text,
			locator,
		};
	}

	quickHighlightBtn.addEventListener("click", async (e) => {
		e.stopPropagation();
		const target = currentSelectionRange
			? {
					startToken: currentSelectionRange.startToken,
					endToken: currentSelectionRange.endToken,
					selectedText: currentSelectionRange.selectedText,
					locator: (currentSelectionRange.locator as SourceLocator) ?? {
						kind: "cfi" as const,
						cfi: "",
					},
				}
			: getActiveChunkDraft();
		if (!target) return;
		try {
			await onAddAnnotationCallback?.({
				bookId: "",
				startToken: target.startToken,
				endToken: target.endToken,
				locator: target.locator,
				color: "yellow",
				selectedText: target.selectedText,
			});
		} catch (err) {
			console.error("Failed to add highlight from context header:", err);
		}
		hideToolbar();
		doc.getSelection()?.removeAllRanges();
	});

	quickNoteBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		const target = currentSelectionRange
			? {
					startToken: currentSelectionRange.startToken,
					endToken: currentSelectionRange.endToken,
					selectedText: currentSelectionRange.selectedText,
					locator: (currentSelectionRange.locator as SourceLocator) ?? {
						kind: "cfi" as const,
						cfi: "",
					},
				}
			: getActiveChunkDraft();
		if (!target) return;
		if (onOpenNoteInSidebarCallback) {
			onOpenNoteInSidebarCallback(target);
			hideToolbar();
			doc.getSelection()?.removeAllRanges();
		} else {
			currentSelectionRange = target;
			toolbar.style.display = "flex";
			toolbar.style.position = "absolute";
			toolbar.style.left = "10px";
			toolbar.style.top = "56px";
			noteInputContainer.style.display = "flex";
			noteInput.focus();
		}
	});

	function ensureMaps(): void {
		if (!mapsDirty) return;
		mapsDirty = false;
		chunkIndexByChunk = new Map();
		chunksByLocatorKey = new Map();
		paragraphIndexByLocatorKey = new Map();
		for (let index = 0; index < chunks.length; index += 1) {
			const chunk = chunks[index];
			if (chunk === undefined) continue;
			chunkIndexByChunk.set(chunk, index);
			let prevKey: string | null = null;
			let seen: Set<string> | null = null;
			for (const token of chunk.tokens) {
				const key = locatorKey(token.locator);
				if (key === null || key === prevKey) continue;
				if (prevKey !== null) {
					seen ??= new Set([prevKey]);
					if (seen.has(key)) {
						prevKey = key;
						continue;
					}
					seen.add(key);
				}
				prevKey = key;
				const list = chunksByLocatorKey.get(key);
				if (list) list.push(chunk);
				else chunksByLocatorKey.set(key, [chunk]);
			}
		}
		for (let index = 0; index < paragraphs.length; index += 1) {
			const key = locatorKey(paragraphs[index]?.locator);
			if (key !== null && !paragraphIndexByLocatorKey.has(key)) {
				paragraphIndexByLocatorKey.set(key, index);
			}
		}
	}

	function chunksForParagraph(paragraph: {
		text: string;
		locator: unknown;
		isHeading?: boolean;
		headingLevel?: 1 | 2 | 3;
	}): Chunk[] {
		const key = locatorKey(paragraph.locator);
		if (key !== null) return chunksByLocatorKey.get(key) ?? [];
		return chunks.filter((c) =>
			c.tokens.some((t) => sameLocator(t.locator, paragraph.locator)),
		);
	}

	function render(state: PlayerState): void {
		ensureMaps();
		content.textContent = "";
		let activeElementToScroll: HTMLElement | null = null;

		let renderedParagraphs = paragraphs;
		const activeChunkIndex = state.chunkIndex;
		let activeParagraphIndex = -1;
		const activeChunkForIndex = chunks[activeChunkIndex];
		if (activeChunkForIndex !== undefined) {
			for (const token of activeChunkForIndex.tokens) {
				const key = locatorKey(token.locator);
				const found =
					key === null ? undefined : paragraphIndexByLocatorKey.get(key);
				if (
					found !== undefined &&
					(activeParagraphIndex < 0 || found < activeParagraphIndex)
				) {
					activeParagraphIndex = found;
				}
			}
		}
		if (activeParagraphIndex !== lastAnchorParagraphIndex) {
			lastAnchorParagraphIndex = activeParagraphIndex;
			windowBefore = 2;
			windowAfter = 2;
		}
		let sliceStart = 0;
		let sliceEnd = paragraphs.length;
		if (activeParagraphIndex >= 0 && paragraphs.length > 6) {
			sliceStart = Math.max(0, activeParagraphIndex - windowBefore);
			sliceEnd = Math.min(
				paragraphs.length,
				activeParagraphIndex + windowAfter + 1,
			);
			renderedParagraphs = paragraphs.slice(sliceStart, sliceEnd);
		} else if (activeParagraphIndex < 0 && paragraphs.length > 5) {
			sliceStart = 0;
			sliceEnd = 5;
			renderedParagraphs = paragraphs.slice(0, 5);
		}

		if (sliceStart > 0) {
			const earlierBtn = doc.createElement("button");
			earlierBtn.type = "button";
			earlierBtn.className =
				"rsvp-pause-expand-btn rsvp-pause-expand-btn--earlier";
			earlierBtn.textContent = "Show earlier paragraphs";
			earlierBtn.addEventListener("click", (ev) => {
				ev.stopPropagation();
				windowBefore += 8;
				render(currentPlayer.getState());
			});
			content.append(earlierBtn);
		}

		for (const paragraph of renderedParagraphs) {
			const headingInfo = parseHeading(paragraph);
			let paragraphElement: HTMLElement;
			if (headingInfo.isHeading) {
				paragraphElement = doc.createElement(
					headingInfo.level === 1 ? "h2" : "h3",
				);
				paragraphElement.className = `rsvp-context-heading rsvp-context-h${headingInfo.level}`;
			} else {
				paragraphElement = doc.createElement("p");
				paragraphElement.className =
					"rsvp-context-paragraph rsvp-pause-paragraph";
			}

			const paragraphChunks = chunksForParagraph(paragraph);
			if (paragraphChunks.length === 0) {
				paragraphElement.textContent = headingInfo.cleanText;
				content.append(paragraphElement);
				continue;
			}

			for (const chunk of paragraphChunks) {
				const chunkIndex = chunkIndexByChunk.get(chunk) ?? -1;
				const isActive = chunkIndex === state.chunkIndex;

				const pKey = locatorKey(paragraph.locator);
				const tokensInParagraph = chunk.tokens.filter((token) =>
					pKey !== null
						? locatorKey(token.locator) === pKey
						: sameLocator(token.locator, paragraph.locator),
				);
				if (tokensInParagraph.length === 0) continue;

				const chunkSpan = doc.createElement("span");
				chunkSpan.className = `rsvp-context-chunk ${isActive ? "is-active is-active-chunk" : ""}`;
				chunkSpan.dataset.chunkIndex = String(chunkIndex);

				for (const token of tokensInParagraph) {
					const wordSpan = doc.createElement("span");
					wordSpan.className = `rsvp-context-word rsvp-pause-word ${isActive ? "is-active" : ""}`;
					wordSpan.textContent = token.text;
					wordSpan.dataset.tokenIndex = String(token.index);

					const activeAnno = annotations.find(
						(a) =>
							a.deletedAt === undefined &&
							token.index >= a.startToken &&
							token.index <= a.endToken,
					);
					if (activeAnno) {
						wordSpan.classList.add("rsvp-highlight");
						wordSpan.dataset.color = activeAnno.color;
						if (activeAnno.note) {
							wordSpan.title = activeAnno.note;
						}
					}
					if (
						searchMatch !== null &&
						token.index >= searchMatch.startTokenIndex &&
						token.index <= searchMatch.endTokenIndex
					) {
						wordSpan.classList.add("rsvp-search-match");
					}

					chunkSpan.append(wordSpan, doc.createTextNode(" "));
				}

				if (isActive) {
					activeElementToScroll = chunkSpan;
				}

				paragraphElement.append(chunkSpan);
			}

			content.append(paragraphElement);
		}

		if (sliceEnd < paragraphs.length) {
			const moreBtn = doc.createElement("button");
			moreBtn.type = "button";
			moreBtn.className = "rsvp-pause-expand-btn rsvp-pause-expand-btn--more";
			moreBtn.textContent = "Show more paragraphs";
			moreBtn.addEventListener("click", (ev) => {
				ev.stopPropagation();
				windowAfter += 8;
				render(currentPlayer.getState());
			});
			content.append(moreBtn);
		}

		if (activeElementToScroll) {
			try {
				if (typeof activeElementToScroll.scrollIntoView === "function") {
					activeElementToScroll.scrollIntoView({
						behavior: "smooth",
						block: "center",
					});
				}
			} catch {
				// Fallback for environments lacking full scrollIntoView
			}
		}
	}

	function openView(): void {
		if (currentPlayer.getState().playing) {
			currentPlayer.pause();
		}
		open = true;
		element.classList.add("is-open");
		viewport.element.classList.add("rsvp-context-hidden");
		const state = currentPlayer.getState();
		render(state);
	}

	function closeView(): void {
		open = false;
		element.classList.remove("is-open");
		viewport.element.classList.remove("rsvp-context-hidden");
	}

	function toggleView(): boolean {
		if (open) closeView();
		else openView();
		return open;
	}

	function handleState(state: PlayerState): void {
		if (autoMode && !state.playing) openView();
		if (state.playing) closeView();
		if (open) render(state);
	}

	function subscribe(playerInstance: Player): void {
		if (unsubscribe !== null) {
			unsubscribe();
			unsubscribe = null;
		}
		unsubscribe = playerInstance.subscribe(handleState);
	}

	function setPlayer(playerInstance: Player): void {
		currentPlayer = playerInstance;
		subscribe(playerInstance);
		if (open) render(playerInstance.getState());
	}

	const toolbar = doc.createElement("div");
	toolbar.className = "rsvp-selection-toolbar";
	toolbar.style.display = "none";

	const colorGroup = doc.createElement("div");
	colorGroup.className = "rsvp-selection-colors";

	const colors: { name: HighlightColor; hex: string }[] = [
		{ name: "yellow", hex: "#e6c60d" },
		{ name: "green", hex: "#42be65" },
		{ name: "blue", hex: "#4589ff" },
		{ name: "pink", hex: "#ff7eb6" },
		{ name: "purple", hex: "#be95ff" },
	];

	let currentSelectionRange: {
		startToken: number;
		endToken: number;
		selectedText: string;
		locator: unknown;
	} | null = null;

	for (const c of colors) {
		const btn = doc.createElement("button");
		btn.type = "button";
		btn.className = `rsvp-color-btn rsvp-color-${c.name}`;
		btn.setAttribute("aria-label", `Highlight ${c.name}`);
		btn.style.backgroundColor = c.hex;
		btn.addEventListener("click", async (e) => {
			e.stopPropagation();
			if (!currentSelectionRange) return;
			try {
				await onAddAnnotationCallback?.({
					bookId: "",
					startToken: currentSelectionRange.startToken,
					endToken: currentSelectionRange.endToken,
					locator: (currentSelectionRange.locator as SourceLocator) ?? {
						kind: "cfi",
						cfi: "",
					},
					color: c.name,
					selectedText: currentSelectionRange.selectedText,
				});
			} catch (err) {
				console.error("Failed to add highlight annotation:", err);
			}
			hideToolbar();
			doc.getSelection()?.removeAllRanges();
		});
		colorGroup.append(btn);
	}

	const noteBtn = doc.createElement("button");
	noteBtn.type = "button";
	noteBtn.className = "rsvp-note-btn";
	noteBtn.textContent = "Note";
	noteBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		if (currentSelectionRange && onOpenNoteInSidebarCallback) {
			onOpenNoteInSidebarCallback({
				startToken: currentSelectionRange.startToken,
				endToken: currentSelectionRange.endToken,
				locator: (currentSelectionRange.locator as SourceLocator) ?? {
					kind: "cfi",
					cfi: "",
				},
				selectedText: currentSelectionRange.selectedText,
			});
			hideToolbar();
			doc.getSelection()?.removeAllRanges();
			return;
		}
		noteInputContainer.style.display =
			noteInputContainer.style.display === "none" ? "flex" : "none";
		if (noteInputContainer.style.display === "flex") {
			noteInput.focus();
		}
	});

	const noteInputContainer = doc.createElement("div");
	noteInputContainer.className = "rsvp-selection-note-box";
	noteInputContainer.style.display = "none";

	const noteInput = doc.createElement("input");
	noteInput.type = "text";
	noteInput.placeholder = "Add a note...";
	noteInput.className = "rsvp-selection-note-input";
	noteInput.setAttribute("aria-label", "Annotation note");

	const saveNoteBtn = doc.createElement("button");
	saveNoteBtn.type = "button";
	saveNoteBtn.textContent = "Save";
	saveNoteBtn.className = "rsvp-selection-note-save";
	saveNoteBtn.addEventListener("click", async (e) => {
		e.stopPropagation();
		if (!currentSelectionRange) return;
		const noteText = noteInput.value.trim();
		try {
			await onAddAnnotationCallback?.({
				bookId: "",
				startToken: currentSelectionRange.startToken,
				endToken: currentSelectionRange.endToken,
				locator: (currentSelectionRange.locator as SourceLocator) ?? {
					kind: "cfi",
					cfi: "",
				},
				color: "yellow",
				selectedText: currentSelectionRange.selectedText,
				...(noteText.length > 0 ? { note: noteText } : {}),
			});
		} catch (err) {
			console.error("Failed to add note annotation from pause view:", err);
		}
		noteInput.value = "";
		hideToolbar();
		doc.getSelection()?.removeAllRanges();
	});

	noteInput.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			if (e.isComposing || e.keyCode === 229) return;
			saveNoteBtn.click();
		} else if (e.key === "Escape") {
			hideToolbar();
		}
	});

	noteInputContainer.append(noteInput, saveNoteBtn);
	toolbar.append(colorGroup, noteBtn, noteInputContainer);
	element.append(toolbar);

	function hideToolbar(): void {
		toolbar.style.display = "none";
		noteInputContainer.style.display = "none";
		currentSelectionRange = null;
	}

	function updateSelection(): void {
		if (!open) return;
		const sel = doc.getSelection();
		if (!sel || sel.isCollapsed) {
			if (doc.activeElement !== noteInput) {
				hideToolbar();
			}
			return;
		}
		const wordSpans = Array.from(
			content.querySelectorAll<HTMLElement>(
				".rsvp-context-word[data-token-index]",
			),
		);
		const range = sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
		if (!range) {
			hideToolbar();
			return;
		}

		const selected = wordSpans.filter((span) => {
			try {
				return range.intersectsNode(span);
			} catch {
				return false;
			}
		});

		if (selected.length === 0) {
			hideToolbar();
			return;
		}

		const tokenIndices = selected
			.map((s) => Number(s.dataset.tokenIndex))
			.filter((n) => !Number.isNaN(n))
			.sort((a, b) => a - b);
		if (tokenIndices.length === 0) {
			hideToolbar();
			return;
		}

		const startToken = tokenIndices[0] ?? 0;
		const endToken = tokenIndices[tokenIndices.length - 1] ?? startToken;
		const selectedText = selected.map((s) => s.textContent ?? "").join(" ");
		const firstSpan = selected[0];
		const chunkSpan = firstSpan?.closest(
			".rsvp-context-chunk",
		) as HTMLElement | null;
		const chunkIdx = chunkSpan ? Number(chunkSpan.dataset.chunkIndex) : 0;
		const locator = chunks[chunkIdx]?.tokens[0]?.locator ?? {
			kind: "cfi",
			cfi: "",
		};

		currentSelectionRange = {
			startToken,
			endToken,
			selectedText,
			locator,
		};

		const rect = range.getBoundingClientRect();
		const elemRect = element.getBoundingClientRect();
		toolbar.style.display = "flex";
		toolbar.style.position = "absolute";
		const rawLeft = rect.left - elemRect.left;
		const toolbarWidth = toolbar.offsetWidth || 240;
		const toolbarHeight = toolbar.offsetHeight || 48;
		const maxLeft = Math.max(10, elemRect.width - toolbarWidth - 10);
		const clampedLeft = Math.min(maxLeft, Math.max(10, rawLeft));
		toolbar.style.left = `${clampedLeft}px`;
		const belowTop = rect.bottom - elemRect.top + 10;
		const aboveTop = Math.max(10, rect.top - elemRect.top - toolbarHeight - 10);
		const topPos =
			belowTop + toolbarHeight + 10 <= elemRect.height ? belowTop : aboveTop;
		toolbar.style.top = `${Math.max(10, topPos)}px`;
	}

	let selectionTimer: ReturnType<typeof setTimeout> | null = null;
	const scheduleSelectionUpdate = (delay = 25): void => {
		if (selectionTimer !== null) clearTimeout(selectionTimer);
		selectionTimer = setTimeout(() => {
			selectionTimer = null;
			updateSelection();
		}, delay);
	};

	const onContentPointerDown = (): void => {
		const sel = doc.getSelection();
		suppressNextClick = Boolean(
			currentSelectionRange !== null ||
				(sel && !sel.isCollapsed && sel.toString().trim().length > 0),
		);
	};

	const onDocSelectionChange = (): void => {
		if (open) scheduleSelectionUpdate(25);
	};

	const onContentClick = (e: Event): void => {
		const target = e.target as HTMLElement | null;
		const chunkSpan = target?.closest?.(
			".rsvp-context-chunk",
		) as HTMLElement | null;
		if (!chunkSpan) return;
		const sel = doc.getSelection();
		if (suppressNextClick) {
			suppressNextClick = false;
			e.stopPropagation();
			return;
		}
		if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
			e.stopPropagation();
			return;
		}
		const idx = Number(chunkSpan.dataset.chunkIndex);
		if (!Number.isInteger(idx) || idx < 0 || idx >= chunks.length) return;
		const tokenEl = target?.closest?.(
			"[data-token-index]",
		) as HTMLElement | null;
		if (tokenEl?.dataset.tokenIndex !== undefined) {
			const tIdx = Number(tokenEl.dataset.tokenIndex);
			if (!Number.isInteger(tIdx) || tIdx < 0) return;
		}
		e.stopPropagation();
		seekPlayer(currentPlayer, idx);
		closeView();
		currentPlayer.play();
	};

	content.addEventListener("click", onContentClick);
	content.addEventListener("pointerdown", onContentPointerDown);
	content.addEventListener("mouseup", () => scheduleSelectionUpdate(10));
	content.addEventListener("touchend", () => scheduleSelectionUpdate(50));
	doc.addEventListener("selectionchange", onDocSelectionChange);

	const stopIfOpen = (e: Event): void => {
		if (open) e.stopPropagation();
	};
	element.addEventListener("pointerdown", stopIfOpen);
	element.addEventListener("pointermove", stopIfOpen);
	element.addEventListener("pointerup", stopIfOpen);
	element.addEventListener("wheel", stopIfOpen);
	element.addEventListener("contextmenu", stopIfOpen);

	let onAutoModeChangeCallback: ((enabled: boolean) => void) | null = null;

	function setAutoMode(enabled: boolean, options?: { silent?: boolean }): void {
		autoMode = enabled;
		updateSwitchUI(enabled);
		if (!options?.silent) {
			onAutoModeChangeCallback?.(enabled);
		}
		if (!enabled) return;
		const state = currentPlayer.getState();
		if (!state.playing) openView();
	}

	subscribe(currentPlayer);

	let lastAnchorParagraphIndex = -1;
	let windowBefore = 2;
	let windowAfter = 2;

	const setParagraphsImpl = (value: readonly StructuredParagraphInput[]) => {
		paragraphs = normalizeParagraphs(value);
		mapsDirty = true;
		windowBefore = 2;
		windowAfter = 2;
		if (open) render(currentPlayer.getState());
	};

	const setChunksImpl = (value: readonly Chunk[]) => {
		chunks = [...value];
		mapsDirty = true;
		windowBefore = 2;
		windowAfter = 2;
		if (open) render(currentPlayer.getState());
	};

	const setDocumentImpl = (
		nextParagraphs: readonly StructuredParagraphInput[],
		nextChunks: readonly Chunk[],
	) => {
		paragraphs = normalizeParagraphs(nextParagraphs);
		chunks = [...nextChunks];
		mapsDirty = true;
		lastAnchorParagraphIndex = -1;
		windowBefore = 2;
		windowAfter = 2;
		if (open) render(currentPlayer.getState());
	};

	return {
		element,
		toggle: toggleView,
		open: openView,
		close: closeView,
		isOpen: () => open,
		setAutoMode,
		setOnAutoModeChange: (cb) => {
			onAutoModeChangeCallback = cb;
		},
		isAutoMode: () => autoMode,
		setParagraphs: setParagraphsImpl,
		setChunks: setChunksImpl,
		setDocument: setDocumentImpl,
		setAnnotations: (annos: readonly Annotation[]) => {
			annotations = [...annos];
			if (open) render(currentPlayer.getState());
		},
		setOnAddAnnotation: (cb) => {
			onAddAnnotationCallback = cb;
		},
		setOnOpenNoteInSidebar: (cb) => {
			onOpenNoteInSidebarCallback = cb;
		},
		setPlayer,
		setSearchMatch: (match) => {
			searchMatch = match;
			if (open) render(currentPlayer.getState());
		},
		destroy: () => {
			if (unsubscribe !== null) unsubscribe();
			if (selectionTimer !== null) clearTimeout(selectionTimer);
			content.removeEventListener("click", onContentClick);
			content.removeEventListener("pointerdown", onContentPointerDown);
			doc.removeEventListener("selectionchange", onDocSelectionChange);
			element.removeEventListener("pointerdown", stopIfOpen);
			element.removeEventListener("pointermove", stopIfOpen);
			element.removeEventListener("pointerup", stopIfOpen);
			element.removeEventListener("wheel", stopIfOpen);
			element.removeEventListener("contextmenu", stopIfOpen);
			viewport.element.classList.remove("rsvp-context-hidden");
			element.remove();
		},
	};
}
