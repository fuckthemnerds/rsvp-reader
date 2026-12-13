// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Keyboard shortcut manager and event router for RSVP reader.
 *
 * Implements desktop keyboard ergonomics:
 * - Space: toggle play/pause
 * - ArrowUp / W / K: +10 WPM
 * - ArrowDown / S / J: -10 WPM
 * - ArrowLeft / A / H: previous chunk
 * - ArrowRight / D / L: next chunk
 * - [ / ]: decrease / increase words per chunk (1-4)
 * - R: restart current paragraph
 * - F / V: toggle full-page pause view
 * - M: toggle sidebar navigation
 * - B: quick highlight current chunk
 * - N: quick note on current chunk (or previous search match when search is active via Shift+N)
 * - /: open across-book search
 * - n / Shift+N: next / previous search match when search is active
 * - Escape: hierarchical dismissal (search -> menus -> pause view -> sidebar -> hub/reader view)
 */

export interface KeyBindingsActions {
	onTogglePlay(): void;
	onStepWpm(delta: number): void;
	onPrev(): void;
	onNext(): void;
	onStepChunk(delta: number): void;
	onRestartParagraph(): void;
	onTogglePauseView(): void;
	onToggleSidebar(): void;
	onQuickHighlight(): void;
	onQuickNote(): void;
	onEscape(): void;
	onOpenToc?(): void;
	onOpenSearch?(): void;
	onSearchNext?(): void;
	onSearchPrev?(): void;
	readonly isSearchActive?: () => boolean;
	readonly isReaderActive?: () => boolean;
}

export interface KeyBindingsHandle {
	destroy(): void;
}

function isInteractiveInput(target: EventTarget | null): boolean {
	if (!target || !(target instanceof Element)) return false;
	if (
		(typeof HTMLInputElement !== "undefined" &&
			target instanceof HTMLInputElement) ||
		(typeof HTMLTextAreaElement !== "undefined" &&
			target instanceof HTMLTextAreaElement)
	) {
		return true;
	}
	const contentEditableAttr = target.getAttribute("contenteditable");
	if (contentEditableAttr !== null && contentEditableAttr !== "false")
		return true;
	if (
		"isContentEditable" in target &&
		(target as HTMLElement).isContentEditable
	)
		return true;
	if (
		"contentEditable" in target &&
		(target as HTMLElement).contentEditable === "true"
	)
		return true;
	if (typeof target.closest === "function") {
		return (
			target.closest(
				'input, textarea, [contenteditable="true"], [contenteditable=""]',
			) !== null
		);
	}
	return false;
}

export function attachKeyboardControls(
	actionsOrTarget: KeyBindingsActions | EventTarget,
	maybeActions?: KeyBindingsActions,
): KeyBindingsHandle {
	let target: EventTarget;
	let actions: KeyBindingsActions;

	if (
		typeof actionsOrTarget === "object" &&
		actionsOrTarget !== null &&
		"onTogglePlay" in actionsOrTarget
	) {
		actions = actionsOrTarget as KeyBindingsActions;
		target =
			typeof window !== "undefined"
				? window
				: (globalThis as unknown as EventTarget);
	} else {
		target = actionsOrTarget as EventTarget;
		if (!maybeActions) {
			throw new Error(
				"KeyBindingsActions must be provided when target is specified.",
			);
		}
		actions = maybeActions;
	}

	const handleKeyDown = (event: Event) => {
		const keyboardEvent = event as KeyboardEvent;
		if (
			keyboardEvent.ctrlKey ||
			keyboardEvent.metaKey ||
			keyboardEvent.altKey
		) {
			return;
		}
		if (isInteractiveInput(keyboardEvent.target)) {
			return;
		}
		if (
			typeof document !== "undefined" &&
			document.querySelector(
				"dialog[open], .rsvp-confirm-dialog-backdrop, .rsvp-conflict-modal:not(dialog)",
			) !== null
		) {
			return;
		}

		if (keyboardEvent.key === "Escape") {
			actions.onEscape();
			return;
		}

		if (actions.isReaderActive && !actions.isReaderActive()) {
			return;
		}

		if (keyboardEvent.key === " ") {
			keyboardEvent.preventDefault();
			if (keyboardEvent.repeat) return;
			actions.onTogglePlay();
			return;
		}

		switch (keyboardEvent.key) {
			case "w":
			case "W":
			case "k":
			case "K":
			case "ArrowUp":
				keyboardEvent.preventDefault();
				actions.onStepWpm(1);
				break;
			case "s":
			case "S":
			case "j":
			case "J":
			case "ArrowDown":
				keyboardEvent.preventDefault();
				actions.onStepWpm(-1);
				break;
			case "a":
			case "A":
			case "h":
			case "H":
			case "ArrowLeft":
				keyboardEvent.preventDefault();
				actions.onPrev();
				break;
			case "d":
			case "D":
			case "l":
			case "L":
			case "ArrowRight":
				keyboardEvent.preventDefault();
				actions.onNext();
				break;
			case "[":
				actions.onStepChunk(-1);
				break;
			case "]":
				actions.onStepChunk(1);
				break;
			case "r":
			case "R":
				actions.onRestartParagraph();
				break;
			case "f":
			case "F":
			case "v":
			case "V":
				keyboardEvent.preventDefault();
				actions.onTogglePauseView();
				break;
			case "m":
			case "M":
				keyboardEvent.preventDefault();
				actions.onToggleSidebar();
				break;
			case "t":
			case "T":
				keyboardEvent.preventDefault();
				actions.onOpenToc?.();
				break;
			case "/":
				keyboardEvent.preventDefault();
				actions.onOpenSearch?.();
				break;
			case "b":
			case "B":
				actions.onQuickHighlight();
				break;
			case "n":
				if (actions.isSearchActive?.()) {
					keyboardEvent.preventDefault();
					actions.onSearchNext?.();
				} else {
					actions.onQuickNote();
				}
				break;
			case "N":
				if (actions.isSearchActive?.()) {
					keyboardEvent.preventDefault();
					actions.onSearchPrev?.();
				} else {
					actions.onQuickNote();
				}
				break;
			default:
				break;
		}
	};

	target.addEventListener("keydown", handleKeyDown);

	return {
		destroy: () => {
			target.removeEventListener("keydown", handleKeyDown);
		},
	};
}
