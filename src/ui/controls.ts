// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * RSVP Controls Component (Carbon v11).
 *
 * Provides:
 * 1. Chunk size control group with popover picker & cycling pill.
 * 2. Highlight mode dropdown popover with mode descriptions & active checkmarks.
 */

import type { HighlightMode } from "../engine/types";
import { iconCheckmark } from "./icons";

export interface HighlightModeDef {
	readonly id: HighlightMode;
	readonly title: string;
	readonly desc: string;
}

export const HIGHLIGHT_MODE_DEFS: readonly HighlightModeDef[] = [
	{
		id: "orp",
		title: "ORP",
		desc: "Optical Recognition Point (phrase-center balanced)",
	},
	{
		id: "bionic",
		title: "Bionic + ORP",
		desc: "Bionic bold prefix with phrase-center ORP",
	},
];

export function clampChunkSize(val: number): number {
	if (!Number.isFinite(val)) return 3;
	return Math.max(1, Math.min(4, Math.trunc(val)));
}

export interface ChunkOptionDef {
	readonly words: number;
	readonly label: string;
}

export const CHUNK_SIZE_OPTIONS: readonly ChunkOptionDef[] = [
	{ words: 1, label: "1 Word" },
	{ words: 2, label: "2 Words" },
	{ words: 3, label: "3 Words" },
	{ words: 4, label: "4 Words" },
];

export interface ChunkControlOptions {
	readonly initialWordsPerChunk?: number | undefined;
	readonly onChange: (wordsPerChunk: number) => void;
}

export interface ChunkControlHandle {
	readonly element: HTMLElement;
	readonly btn: HTMLButtonElement;
	readonly readout: HTMLButtonElement;
	readonly menu: HTMLElement;
	open(): void;
	close(): void;
	toggle(): void;
	isOpen(): boolean;
	getWordsPerChunk(): number;
	setWordsPerChunk(n: number, triggerChange?: boolean): void;
	step(delta: number): void;
	destroy(): void;
}

let popoverIdSeq = 0;

function supportsNativePopover(): boolean {
	return (
		typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype
	);
}

export function createChunkPicker(
	doc: Document,
	options: ChunkControlOptions,
): ChunkControlHandle {
	let wordsPerChunk = clampChunkSize(options.initialWordsPerChunk ?? 3);
	let isOpen = false;
	const hasPopover = supportsNativePopover();
	const menuId = `rsvp-chunk-popover-${++popoverIdSeq}`;

	const container = doc.createElement("div");
	container.className = "rsvp-chunk-container";

	const btn = doc.createElement("button");
	btn.type = "button";
	btn.className = "rsvp-pill-badge rsvp-chunk-btn";
	btn.setAttribute("popovertarget", menuId);
	btn.setAttribute("aria-expanded", "false");
	btn.title = "Chunk size: click to choose words per chunk (or [ / ])";

	function updateButtonLabel(): void {
		btn.textContent = `${wordsPerChunk} ${wordsPerChunk === 1 ? "WORD" : "WORDS"} ▼`;
		btn.setAttribute(
			"aria-label",
			`Chunk size: ${wordsPerChunk} ${wordsPerChunk === 1 ? "word" : "words"}`,
		);
	}
	updateButtonLabel();

	const menu = doc.createElement("div");
	menu.id = menuId;
	menu.className = "rsvp-chunk-menu";
	menu.setAttribute("popover", "auto");
	menu.setAttribute("aria-label", "Chunk Sizes");
	if (!hasPopover) {
		menu.style.display = "none";
	}

	function renderMenu(): void {
		const items: HTMLButtonElement[] = [];
		for (const opt of CHUNK_SIZE_OPTIONS) {
			const item = doc.createElement("button");
			item.type = "button";
			item.className = "rsvp-chunk-item";
			item.setAttribute("data-words", String(opt.words));
			if (opt.words === wordsPerChunk) {
				item.classList.add("is-active");
			}

			const labelEl = doc.createElement("span");
			labelEl.className = "rsvp-chunk-item-label";
			labelEl.textContent = opt.label;

			const checkCol = doc.createElement("div");
			checkCol.className = "rsvp-chunk-item-check";
			if (opt.words === wordsPerChunk) {
				checkCol.append(iconCheckmark());
			}

			item.append(labelEl, checkCol);

			item.addEventListener("click", (e) => {
				e.stopPropagation();
				applyValue(opt.words, true);
				close();
			});

			items.push(item);
		}
		menu.replaceChildren(...items);
	}

	function applyValue(newVal: number, trigger: boolean): void {
		const clamped = clampChunkSize(newVal);
		const changed = clamped !== wordsPerChunk;
		wordsPerChunk = clamped;
		updateButtonLabel();
		if (isOpen) {
			renderMenu();
		}
		if (changed && trigger) {
			options.onChange(wordsPerChunk);
		}
	}

	function syncOpenState(nextOpen: boolean): void {
		isOpen = nextOpen;
		btn.setAttribute("aria-expanded", String(isOpen));
		if (isOpen) {
			renderMenu();
		}
	}

	function open(): void {
		if (hasPopover && menu.isConnected) {
			if (!menu.matches(":popover-open")) {
				menu.showPopover();
			}
			return;
		}
		menu.style.display = "flex";
		syncOpenState(true);
	}

	function close(): void {
		if (hasPopover && menu.isConnected) {
			if (menu.matches(":popover-open")) {
				menu.hidePopover();
			}
			return;
		}
		if (!hasPopover) {
			menu.style.display = "none";
		}
		syncOpenState(false);
	}

	function toggle(): void {
		if (isOpen) {
			close();
		} else {
			open();
		}
	}

	if (hasPopover) {
		menu.addEventListener("toggle", (ev) => {
			const nextOpen =
				(ev as ToggleEvent).newState === "open" ||
				menu.matches(":popover-open");
			syncOpenState(nextOpen);
		});
	} else {
		btn.addEventListener("click", (e) => {
			e.stopPropagation();
			toggle();
		});
	}

	const onDocClick = (e: MouseEvent) => {
		if (!hasPopover && isOpen && !container.contains(e.target as Node)) {
			close();
		}
	};

	const onDocKeydown = (e: KeyboardEvent) => {
		if (!hasPopover && e.key === "Escape" && isOpen) {
			e.stopPropagation();
			close();
		} else if (isOpen && (e.key === "[" || e.key === "]")) {
			e.stopPropagation();
			const delta = e.key === "[" ? -1 : 1;
			applyValue(wordsPerChunk + delta, true);
		}
	};

	if (!hasPopover) {
		doc.addEventListener("click", onDocClick);
	}
	doc.addEventListener("keydown", onDocKeydown);

	container.append(btn, menu);

	return {
		element: container,
		btn,
		readout: btn,
		menu,
		open,
		close,
		toggle,
		isOpen: () => isOpen,
		getWordsPerChunk: () => wordsPerChunk,
		setWordsPerChunk: (n: number, triggerChange = false) => {
			applyValue(n, triggerChange);
		},
		step: (delta: number) => {
			applyValue(wordsPerChunk + delta, true);
		},
		destroy: () => {
			if (!hasPopover) {
				doc.removeEventListener("click", onDocClick);
			}
			doc.removeEventListener("keydown", onDocKeydown);
			container.remove();
		},
	};
}

export const createChunkControl = createChunkPicker;

export interface HighlightMenuOptions {
	readonly initialMode?: HighlightMode | undefined;
	readonly onSelectMode: (mode: HighlightMode) => void;
}

export interface HighlightMenuHandle {
	readonly element: HTMLElement;
	readonly pill: HTMLButtonElement;
	readonly menu: HTMLElement;
	open(): void;
	close(): void;
	toggle(): void;
	isOpen(): boolean;
	getMode(): HighlightMode;
	setMode(mode: HighlightMode): void;
	destroy(): void;
}

export function createHighlightControl(
	doc: Document,
	options: HighlightMenuOptions,
): HighlightMenuHandle {
	let currentMode: HighlightMode = options.initialMode ?? "orp";
	let isOpen = false;
	const hasPopover = supportsNativePopover();
	const menuId = `rsvp-highlight-popover-${++popoverIdSeq}`;

	const container = doc.createElement("div");
	container.className = "rsvp-highlight-container";

	const pill = doc.createElement("button");
	pill.type = "button";
	pill.className = "rsvp-pill-badge rsvp-mode-pill";
	pill.textContent = currentMode.toUpperCase();
	pill.title = "Highlight mode: click to choose mode";
	pill.setAttribute("popovertarget", menuId);
	pill.setAttribute("aria-expanded", "false");

	const menu = doc.createElement("div");
	menu.id = menuId;
	menu.className = "rsvp-highlight-menu";
	menu.setAttribute("popover", "auto");
	menu.setAttribute("aria-label", "Highlight Modes");
	if (!hasPopover) {
		menu.style.display = "none";
	}

	function renderMenu(): void {
		const items: HTMLButtonElement[] = [];
		for (const opt of HIGHLIGHT_MODE_DEFS) {
			const item = doc.createElement("button");
			item.type = "button";
			item.className = "rsvp-highlight-item";
			item.setAttribute("data-mode", opt.id);
			if (opt.id === currentMode) {
				item.classList.add("is-active");
			}

			const textCol = doc.createElement("div");
			textCol.className = "rsvp-highlight-item-text";

			const titleEl = doc.createElement("div");
			titleEl.className = "rsvp-highlight-item-title";
			titleEl.textContent = opt.title;

			const descEl = doc.createElement("div");
			descEl.className = "rsvp-highlight-item-desc";
			descEl.textContent = opt.desc;

			textCol.append(titleEl, descEl);

			const checkCol = doc.createElement("div");
			checkCol.className = "rsvp-highlight-item-check";
			if (opt.id === currentMode) {
				checkCol.append(iconCheckmark());
			}

			item.append(textCol, checkCol);

			item.addEventListener("click", (e) => {
				e.stopPropagation();
				setMode(opt.id);
				options.onSelectMode(opt.id);
				close();
			});

			items.push(item);
		}
		menu.replaceChildren(...items);
	}

	function syncOpenState(nextOpen: boolean): void {
		isOpen = nextOpen;
		pill.setAttribute("aria-expanded", String(isOpen));
		if (isOpen) {
			renderMenu();
		}
	}

	function open(): void {
		if (hasPopover && menu.isConnected) {
			if (!menu.matches(":popover-open")) {
				menu.showPopover();
			}
			return;
		}
		menu.style.display = "flex";
		syncOpenState(true);
	}

	function close(): void {
		if (hasPopover && menu.isConnected) {
			if (menu.matches(":popover-open")) {
				menu.hidePopover();
			}
			return;
		}
		if (!hasPopover) {
			menu.style.display = "none";
		}
		syncOpenState(false);
	}

	function toggle(): void {
		if (isOpen) {
			close();
		} else {
			open();
		}
	}

	function setMode(mode: HighlightMode): void {
		currentMode = mode;
		pill.textContent = mode.toUpperCase();
		if (isOpen) {
			renderMenu();
		}
	}

	if (hasPopover) {
		menu.addEventListener("toggle", (ev) => {
			const nextOpen =
				(ev as ToggleEvent).newState === "open" ||
				menu.matches(":popover-open");
			syncOpenState(nextOpen);
		});
	} else {
		pill.addEventListener("click", (e) => {
			e.stopPropagation();
			toggle();
		});
	}

	const onDocClick = (e: MouseEvent) => {
		if (!hasPopover && isOpen && !container.contains(e.target as Node)) {
			close();
		}
	};

	const onDocKeydown = (e: KeyboardEvent) => {
		if (!hasPopover && e.key === "Escape" && isOpen) {
			e.stopPropagation();
			close();
		}
	};

	if (!hasPopover) {
		doc.addEventListener("click", onDocClick);
		doc.addEventListener("keydown", onDocKeydown);
	}

	container.append(pill, menu);

	return {
		element: container,
		pill,
		menu,
		open,
		close,
		toggle,
		isOpen: () => isOpen,
		getMode: () => currentMode,
		setMode,
		destroy: () => {
			if (!hasPopover) {
				doc.removeEventListener("click", onDocClick);
				doc.removeEventListener("keydown", onDocKeydown);
			}
			container.remove();
		},
	};
}

export interface BadgeControlsOptions {
	readonly initialChunkSize?: number | undefined;
	readonly initialHighlightMode?: HighlightMode | undefined;
	readonly onChunkSizeChange: (chunkSize: number) => void;
	readonly onHighlightModeChange: (mode: HighlightMode) => void;
}

export interface BadgeControlsHandle {
	readonly element: HTMLElement;
	readonly chunkControl: ChunkControlHandle;
	readonly highlightControl: HighlightMenuHandle;
	destroy(): void;
}

export function createBadgeControls(
	doc: Document,
	options: BadgeControlsOptions,
): BadgeControlsHandle {
	const container = doc.createElement("div");
	container.className = "badge-group";

	const chunkControl = createChunkControl(doc, {
		initialWordsPerChunk: options.initialChunkSize,
		onChange: options.onChunkSizeChange,
	});

	const highlightControl = createHighlightControl(doc, {
		initialMode: options.initialHighlightMode,
		onSelectMode: options.onHighlightModeChange,
	});

	container.append(chunkControl.element, highlightControl.element);

	return {
		element: container,
		chunkControl,
		highlightControl,
		destroy: () => {
			chunkControl.destroy();
			highlightControl.destroy();
			container.remove();
		},
	};
}
