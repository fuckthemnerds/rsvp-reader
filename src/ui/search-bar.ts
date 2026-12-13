// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import {
	type BookSearchIndex,
	type BookSearchMatch,
	createBookSearchIndex,
	findInitialMatchIndex,
	stepMatchIndex,
} from "../engine/search";
import type { Token } from "../engine/types";
import { iconClose } from "./icons";

export interface SearchBarOptions {
	readonly getCurrentTokenIndex: () => number;
	readonly onJump: (tokenIndex: number, match: BookSearchMatch) => void;
	readonly onMatchChange?: (match: BookSearchMatch | null) => void;
	readonly onClose?: () => void;
}

export interface SearchBarHandle {
	readonly element: HTMLElement;
	open(): void;
	close(): void;
	isOpen(): boolean;
	setTokens(tokens: readonly Token[]): void;
	next(): boolean;
	prev(): boolean;
	isRegex(): boolean;
	setRegex(enabled: boolean): void;
	getActiveMatch(): BookSearchMatch | null;
	destroy(): void;
}

export function createSearchBar(
	doc: Document,
	options: SearchBarOptions,
): SearchBarHandle {
	let searchIndex: BookSearchIndex = createBookSearchIndex([]);
	let matches: readonly BookSearchMatch[] = [];
	let truncated = false;
	let activeMatchIndex = -1;
	let originTokenIndex = 0;
	let openState = false;
	let regexEnabled = false;
	let searchError: string | undefined;
	let debounceTimer: ReturnType<typeof setTimeout> | null = null;
	let regexDirty = false;

	const container = doc.createElement("div");
	container.className = "rsvp-search-bar";
	container.setAttribute("role", "search");
	container.setAttribute("aria-label", "Search in book");

	const prefix = doc.createElement("span");
	prefix.className = "rsvp-search-prefix";
	prefix.setAttribute("aria-hidden", "true");
	prefix.textContent = "/";

	const input = doc.createElement("input");
	input.type = "search";
	input.className = "rsvp-search-input";
	input.placeholder = "Search in book\u2026";
	input.setAttribute("aria-label", "Search in book");
	input.spellcheck = false;
	input.autocomplete = "off";

	const regexBtn = doc.createElement("button");
	regexBtn.type = "button";
	regexBtn.className = "rsvp-search-btn rsvp-search-regex";
	regexBtn.textContent = ".*";
	regexBtn.title = "Toggle regular expression (Alt+R)";
	regexBtn.setAttribute("aria-label", "Use regular expression");
	regexBtn.setAttribute("aria-pressed", "false");

	const countSpan = doc.createElement("span");
	countSpan.className = "rsvp-search-count";
	countSpan.setAttribute("aria-live", "polite");

	const prevBtn = doc.createElement("button");
	prevBtn.type = "button";
	prevBtn.className = "rsvp-search-btn rsvp-search-prev";
	prevBtn.textContent = "\u2191";
	prevBtn.title = "Previous match (Shift+N)";
	prevBtn.setAttribute("aria-label", "Previous match");
	prevBtn.disabled = true;

	const nextBtn = doc.createElement("button");
	nextBtn.type = "button";
	nextBtn.className = "rsvp-search-btn rsvp-search-next";
	nextBtn.textContent = "\u2193";
	nextBtn.title = "Next match (n)";
	nextBtn.setAttribute("aria-label", "Next match");
	nextBtn.disabled = true;

	const closeBtn = doc.createElement("button");
	closeBtn.type = "button";
	closeBtn.className = "rsvp-search-btn rsvp-search-close";
	closeBtn.title = "Close search (Esc)";
	closeBtn.setAttribute("aria-label", "Close search");
	closeBtn.append(iconClose());

	container.append(
		prefix,
		input,
		regexBtn,
		countSpan,
		prevBtn,
		nextBtn,
		closeBtn,
	);

	const stopStageEvent = (e: Event) => {
		e.stopPropagation();
	};
	for (const eventName of [
		"pointerdown",
		"mousedown",
		"touchstart",
		"click",
	] as const) {
		container.addEventListener(eventName, stopStageEvent);
	}

	function updateUi(): void {
		const hasQuery = input.value.trim().length > 0;
		const hasMatches = matches.length > 0;
		prevBtn.disabled = !hasMatches;
		nextBtn.disabled = !hasMatches;

		if (searchError !== undefined) {
			countSpan.textContent = "Invalid regex";
			countSpan.title = searchError;
			countSpan.classList.add("is-empty");
			return;
		}
		countSpan.title = "";

		if (!hasQuery) {
			countSpan.textContent = "";
			countSpan.classList.remove("is-empty");
			return;
		}

		if (!hasMatches) {
			countSpan.textContent = "0 / 0";
			countSpan.classList.add("is-empty");
			return;
		}

		countSpan.classList.remove("is-empty");
		const displayIndex = activeMatchIndex >= 0 ? activeMatchIndex + 1 : 1;
		countSpan.textContent = `${displayIndex} / ${matches.length.toLocaleString()}${truncated ? "+" : ""}`;
	}

	function notifyActiveMatch(jump: boolean): void {
		const match =
			activeMatchIndex >= 0 ? (matches[activeMatchIndex] ?? null) : null;
		if (jump && match !== null) {
			options.onJump(match.startTokenIndex, match);
		}
		options.onMatchChange?.(match);
	}

	function clearDebounce(): void {
		if (debounceTimer !== null) {
			clearTimeout(debounceTimer);
			debounceTimer = null;
		}
	}

	function runSearch(jumpOnMatch: boolean): void {
		clearDebounce();
		regexDirty = false;
		const result = searchIndex.search(input.value, { regex: regexEnabled });
		matches = result.matches;
		truncated = result.truncated;
		searchError = result.error;
		activeMatchIndex = findInitialMatchIndex(matches, originTokenIndex);
		updateUi();
		notifyActiveMatch(jumpOnMatch && activeMatchIndex >= 0);
	}

	function setRegex(enabled: boolean): void {
		clearDebounce();
		regexEnabled = enabled;
		regexBtn.setAttribute("aria-pressed", String(regexEnabled));
		regexBtn.classList.toggle("is-active", regexEnabled);
		input.placeholder = regexEnabled
			? "Regex search (Enter to run)\u2026"
			: "Search in book\u2026";
		if (input.value.trim().length > 0) {
			runSearch(true);
		}
	}

	function step(delta: 1 | -1): boolean {
		if (matches.length === 0) return false;
		activeMatchIndex = stepMatchIndex(activeMatchIndex, matches.length, delta);
		updateUi();
		notifyActiveMatch(true);
		return true;
	}

	function open(): void {
		openState = true;
		container.classList.add("is-open");
		originTokenIndex = options.getCurrentTokenIndex();
		if (input.value.trim().length > 0 && matches.length === 0) {
			runSearch(false);
		}
		input.focus();
		input.select();
	}

	function close(): void {
		if (!openState) return;
		clearDebounce();
		openState = false;
		container.classList.remove("is-open");
		if (doc.activeElement === input) {
			input.blur();
		}
		options.onMatchChange?.(null);
		options.onClose?.();
	}

	function setTokens(tokens: readonly Token[]): void {
		clearDebounce();
		regexDirty = false;
		searchIndex = createBookSearchIndex(tokens);
		matches = [];
		truncated = false;
		searchError = undefined;
		activeMatchIndex = -1;
		input.value = "";
		updateUi();
		options.onMatchChange?.(null);
	}

	input.addEventListener("input", () => {
		if (regexEnabled) {
			regexDirty = true;
			if (input.value.trim().length === 0) {
				matches = [];
				truncated = false;
				searchError = undefined;
				activeMatchIndex = -1;
				updateUi();
				options.onMatchChange?.(null);
			}
			return;
		}
		clearDebounce();
		if (input.value.trim().length === 0) {
			runSearch(false);
			return;
		}
		debounceTimer = setTimeout(() => {
			debounceTimer = null;
			runSearch(true);
		}, 120);
	});

	input.addEventListener("keydown", (e: KeyboardEvent) => {
		if (e.altKey && (e.key === "r" || e.key === "R")) {
			e.preventDefault();
			e.stopPropagation();
			setRegex(!regexEnabled);
			return;
		}
		if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			close();
			return;
		}
		if (e.key === "Enter") {
			e.preventDefault();
			e.stopPropagation();
			if (regexEnabled && regexDirty) {
				runSearch(true);
				return;
			}
			if (!regexEnabled && debounceTimer !== null) {
				runSearch(true);
				return;
			}
			if (e.shiftKey) {
				step(-1);
			} else if (matches.length > 0) {
				input.blur();
			}
		}
	});

	regexBtn.addEventListener("click", () => {
		setRegex(!regexEnabled);
		input.focus();
	});
	prevBtn.addEventListener("click", () => {
		step(-1);
	});
	nextBtn.addEventListener("click", () => {
		step(1);
	});
	closeBtn.addEventListener("click", () => {
		close();
	});

	return {
		element: container,
		open,
		close,
		isOpen: () => openState,
		setTokens,
		next: () => step(1),
		prev: () => step(-1),
		isRegex: () => regexEnabled,
		setRegex,
		getActiveMatch: () =>
			activeMatchIndex >= 0 ? (matches[activeMatchIndex] ?? null) : null,
		destroy: () => {
			clearDebounce();
			container.remove();
		},
	};
}
