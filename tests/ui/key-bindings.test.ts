// @vitest-environment jsdom
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	attachKeyboardControls,
	type KeyBindingsActions,
	type KeyBindingsHandle,
} from "../../src/ui/key-bindings";

describe("attachKeyboardControls", () => {
	let actions: KeyBindingsActions;
	let handle: KeyBindingsHandle | undefined;

	beforeEach(() => {
		handle?.destroy();
		actions = {
			onTogglePlay: vi.fn(),
			onStepWpm: vi.fn(),
			onPrev: vi.fn(),
			onNext: vi.fn(),
			onStepChunk: vi.fn(),
			onRestartParagraph: vi.fn(),
			onTogglePauseView: vi.fn(),
			onToggleSidebar: vi.fn(),
			onQuickHighlight: vi.fn(),
			onQuickNote: vi.fn(),
			onEscape: vi.fn(),
		};
	});

	function fireKey(
		key: string,
		options: Partial<KeyboardEventInit> = {},
		target: EventTarget = window,
	): void {
		const event = new KeyboardEvent("keydown", {
			key,
			bubbles: true,
			cancelable: true,
			...options,
		});
		target.dispatchEvent(event);
	}

	it("toggles playback on Space key press and ignores repeat events", () => {
		handle = attachKeyboardControls(actions);

		fireKey(" ");
		expect(actions.onTogglePlay).toHaveBeenCalledTimes(1);

		// Repeat key events should be ignored
		fireKey(" ", { repeat: true });
		expect(actions.onTogglePlay).toHaveBeenCalledTimes(1);
	});

	it("steps WPM on Up / Down arrows and vim/wasd keys", () => {
		handle = attachKeyboardControls(actions);

		fireKey("ArrowUp");
		expect(actions.onStepWpm).toHaveBeenLastCalledWith(1);

		fireKey("w");
		expect(actions.onStepWpm).toHaveBeenLastCalledWith(1);

		fireKey("W");
		expect(actions.onStepWpm).toHaveBeenLastCalledWith(1);

		fireKey("k");
		expect(actions.onStepWpm).toHaveBeenLastCalledWith(1);

		fireKey("K");
		expect(actions.onStepWpm).toHaveBeenLastCalledWith(1);

		fireKey("ArrowDown");
		expect(actions.onStepWpm).toHaveBeenLastCalledWith(-1);

		fireKey("s");
		expect(actions.onStepWpm).toHaveBeenLastCalledWith(-1);

		fireKey("S");
		expect(actions.onStepWpm).toHaveBeenLastCalledWith(-1);

		fireKey("j");
		expect(actions.onStepWpm).toHaveBeenLastCalledWith(-1);

		fireKey("J");
		expect(actions.onStepWpm).toHaveBeenLastCalledWith(-1);

		expect(actions.onStepWpm).toHaveBeenCalledTimes(10);
	});

	it("scrubs prev and next chunk on Left / Right arrows and vim/wasd keys", () => {
		handle = attachKeyboardControls(actions);

		fireKey("ArrowLeft");
		fireKey("a");
		fireKey("A");
		fireKey("h");
		fireKey("H");
		expect(actions.onPrev).toHaveBeenCalledTimes(5);

		fireKey("ArrowRight");
		fireKey("d");
		fireKey("D");
		fireKey("l");
		fireKey("L");
		expect(actions.onNext).toHaveBeenCalledTimes(5);
	});

	it("adjusts chunk size with [ and ] brackets", () => {
		handle = attachKeyboardControls(actions);

		fireKey("[");
		expect(actions.onStepChunk).toHaveBeenLastCalledWith(-1);

		fireKey("]");
		expect(actions.onStepChunk).toHaveBeenLastCalledWith(1);
	});

	it("restarts paragraph on r / R key", () => {
		handle = attachKeyboardControls(actions);

		fireKey("r");
		fireKey("R");
		expect(actions.onRestartParagraph).toHaveBeenCalledTimes(2);
	});

	it("toggles pause view on f / F / v / V keys", () => {
		handle = attachKeyboardControls(actions);

		fireKey("f");
		fireKey("F");
		fireKey("v");
		fireKey("V");
		expect(actions.onTogglePauseView).toHaveBeenCalledTimes(4);
	});

	it("toggles sidebar on m / M key", () => {
		handle = attachKeyboardControls(actions);

		fireKey("m");
		fireKey("M");
		expect(actions.onToggleSidebar).toHaveBeenCalledTimes(2);
	});

	it("triggers quick highlight on b / B key", () => {
		handle = attachKeyboardControls(actions);

		fireKey("b");
		fireKey("B");
		expect(actions.onQuickHighlight).toHaveBeenCalledTimes(2);
	});

	it("triggers quick note on n / N key", () => {
		handle = attachKeyboardControls(actions);

		fireKey("n");
		fireKey("N");
		expect(actions.onQuickNote).toHaveBeenCalledTimes(2);
	});

	it("triggers escape handler on Escape key", () => {
		handle = attachKeyboardControls(actions);

		fireKey("Escape");
		expect(actions.onEscape).toHaveBeenCalledTimes(1);
	});

	it("ignores shortcuts when target is an input, textarea, or contentEditable", () => {
		handle = attachKeyboardControls(actions);

		const input = document.createElement("input");
		document.body.append(input);
		input.dispatchEvent(
			new KeyboardEvent("keydown", { key: " ", bubbles: true }),
		);
		input.dispatchEvent(
			new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }),
		);
		input.dispatchEvent(
			new KeyboardEvent("keydown", { key: "m", bubbles: true }),
		);

		const textarea = document.createElement("textarea");
		document.body.append(textarea);
		textarea.dispatchEvent(
			new KeyboardEvent("keydown", { key: "b", bubbles: true }),
		);

		const editable = document.createElement("div");
		editable.contentEditable = "true";
		document.body.append(editable);
		editable.dispatchEvent(
			new KeyboardEvent("keydown", { key: "n", bubbles: true }),
		);

		expect(actions.onTogglePlay).not.toHaveBeenCalled();
		expect(actions.onStepWpm).not.toHaveBeenCalled();
		expect(actions.onToggleSidebar).not.toHaveBeenCalled();
		expect(actions.onQuickHighlight).not.toHaveBeenCalled();
		expect(actions.onQuickNote).not.toHaveBeenCalled();

		input.remove();
		textarea.remove();
		editable.remove();
	});

	it("supports custom event target and unregisters listener on destroy", () => {
		const customTarget = new EventTarget();
		handle = attachKeyboardControls(customTarget, actions);

		fireKey(" ", {}, customTarget);
		expect(actions.onTogglePlay).toHaveBeenCalledTimes(1);

		handle.destroy();
		fireKey(" ", {}, customTarget);
		expect(actions.onTogglePlay).toHaveBeenCalledTimes(1);
	});

	it("ignores shortcuts with Ctrl, Meta, or Alt modifiers", () => {
		handle = attachKeyboardControls(actions);

		fireKey("r", { ctrlKey: true });
		fireKey("f", { metaKey: true });
		fireKey("ArrowLeft", { altKey: true });
		fireKey(" ", { ctrlKey: true });

		expect(actions.onRestartParagraph).not.toHaveBeenCalled();
		expect(actions.onTogglePauseView).not.toHaveBeenCalled();
		expect(actions.onPrev).not.toHaveBeenCalled();
		expect(actions.onTogglePlay).not.toHaveBeenCalled();
	});

	it("suppresses reader shortcuts while a Carbon confirm or conflict modal is open", () => {
		handle = attachKeyboardControls(actions);

		const modal = document.createElement("div");
		modal.className = "rsvp-confirm-dialog-backdrop";
		document.body.append(modal);

		fireKey(" ");
		fireKey("ArrowUp");
		fireKey("Escape");
		fireKey("m");

		expect(actions.onTogglePlay).not.toHaveBeenCalled();
		expect(actions.onStepWpm).not.toHaveBeenCalled();
		expect(actions.onEscape).not.toHaveBeenCalled();
		expect(actions.onToggleSidebar).not.toHaveBeenCalled();

		modal.className = "rsvp-conflict-modal";
		fireKey(" ");
		expect(actions.onTogglePlay).not.toHaveBeenCalled();

		modal.remove();

		const nativeDialog = document.createElement("dialog");
		nativeDialog.setAttribute("open", "");
		document.body.append(nativeDialog);
		fireKey(" ");
		expect(actions.onTogglePlay).not.toHaveBeenCalled();

		nativeDialog.remove();
		fireKey(" ");
		expect(actions.onTogglePlay).toHaveBeenCalledTimes(1);
	});

	it("suppresses reader-only shortcuts when isReaderActive returns false while still forwarding Escape", () => {
		let readerActive = false;
		handle = attachKeyboardControls({
			...actions,
			isReaderActive: () => readerActive,
		});

		const spaceEv = new KeyboardEvent("keydown", {
			key: " ",
			bubbles: true,
			cancelable: true,
		});
		window.dispatchEvent(spaceEv);
		const arrowUpEv = new KeyboardEvent("keydown", {
			key: "ArrowUp",
			bubbles: true,
			cancelable: true,
		});
		window.dispatchEvent(arrowUpEv);
		fireKey("v");
		fireKey("m");

		expect(spaceEv.defaultPrevented).toBe(false);
		expect(arrowUpEv.defaultPrevented).toBe(false);
		expect(actions.onTogglePlay).not.toHaveBeenCalled();
		expect(actions.onStepWpm).not.toHaveBeenCalled();
		expect(actions.onTogglePauseView).not.toHaveBeenCalled();
		expect(actions.onToggleSidebar).not.toHaveBeenCalled();

		fireKey("Escape");
		expect(actions.onEscape).toHaveBeenCalledTimes(1);

		readerActive = true;
		fireKey(" ");
		expect(actions.onTogglePlay).toHaveBeenCalledTimes(1);
	});
});

describe("attachKeyboardControls table of contents", () => {
	it("invokes onOpenToc on T when the reader is active", () => {
		const onOpenToc = vi.fn();
		const handle = attachKeyboardControls({
			onTogglePlay: vi.fn(),
			onStepWpm: vi.fn(),
			onPrev: vi.fn(),
			onNext: vi.fn(),
			onStepChunk: vi.fn(),
			onRestartParagraph: vi.fn(),
			onTogglePauseView: vi.fn(),
			onToggleSidebar: vi.fn(),
			onQuickHighlight: vi.fn(),
			onQuickNote: vi.fn(),
			onEscape: vi.fn(),
			onOpenToc,
			isReaderActive: () => true,
		});
		window.dispatchEvent(
			new KeyboardEvent("keydown", { key: "t", bubbles: true }),
		);
		window.dispatchEvent(
			new KeyboardEvent("keydown", { key: "T", bubbles: true }),
		);
		expect(onOpenToc).toHaveBeenCalledTimes(2);
		handle.destroy();
	});
});

describe("attachKeyboardControls book search", () => {
	it("invokes onOpenSearch on / and routes n / Shift+N to search when active", () => {
		let searchActive = false;
		const onOpenSearch = vi.fn(() => {
			searchActive = true;
		});
		const onSearchNext = vi.fn();
		const onSearchPrev = vi.fn();
		const onQuickNote = vi.fn();

		const handle = attachKeyboardControls({
			onTogglePlay: vi.fn(),
			onStepWpm: vi.fn(),
			onPrev: vi.fn(),
			onNext: vi.fn(),
			onStepChunk: vi.fn(),
			onRestartParagraph: vi.fn(),
			onTogglePauseView: vi.fn(),
			onToggleSidebar: vi.fn(),
			onQuickHighlight: vi.fn(),
			onQuickNote,
			onEscape: vi.fn(),
			onOpenSearch,
			onSearchNext,
			onSearchPrev,
			isSearchActive: () => searchActive,
			isReaderActive: () => true,
		});

		window.dispatchEvent(
			new KeyboardEvent("keydown", { key: "n", bubbles: true }),
		);
		window.dispatchEvent(
			new KeyboardEvent("keydown", { key: "N", shiftKey: true, bubbles: true }),
		);
		expect(onQuickNote).toHaveBeenCalledTimes(2);
		expect(onSearchNext).not.toHaveBeenCalled();
		expect(onSearchPrev).not.toHaveBeenCalled();

		window.dispatchEvent(
			new KeyboardEvent("keydown", { key: "/", bubbles: true }),
		);
		expect(onOpenSearch).toHaveBeenCalledTimes(1);

		window.dispatchEvent(
			new KeyboardEvent("keydown", { key: "n", bubbles: true }),
		);
		window.dispatchEvent(
			new KeyboardEvent("keydown", { key: "N", shiftKey: true, bubbles: true }),
		);
		expect(onSearchNext).toHaveBeenCalledTimes(1);
		expect(onSearchPrev).toHaveBeenCalledTimes(1);
		expect(onQuickNote).toHaveBeenCalledTimes(2);

		handle.destroy();
	});
});
