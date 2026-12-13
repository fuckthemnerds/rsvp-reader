// @vitest-environment jsdom
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Token } from "../../src/engine/types";
import { createSearchBar } from "../../src/ui/search-bar";

function makeTokens(words: readonly string[]): Token[] {
	return words.map((text, index) => ({
		text,
		charLength: [...text].length,
		syllableCount: 1,
		punctuation: "none",
		endsLine: false,
		paragraphEnd: false,
		index,
		locator: { kind: "pdf", page: 1, charOffset: index * 8 },
	}));
}

describe("createSearchBar", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("opens, focuses input, searches from current token, and steps with wrap-around", () => {
		let currentToken = 3;
		const onJump = vi.fn();
		const onMatchChange = vi.fn();

		const bar = createSearchBar(document, {
			getCurrentTokenIndex: () => currentToken,
			onJump: (tokenIndex) => {
				currentToken = tokenIndex;
				onJump(tokenIndex);
			},
			onMatchChange,
		});
		document.body.append(bar.element);

		bar.setTokens(
			makeTokens([
				"alpha",
				"beta",
				"gamma",
				"delta",
				"alpha",
				"omega",
				"alpha",
			]),
		);
		bar.open();

		expect(bar.isOpen()).toBe(true);
		expect(bar.element.classList.contains("is-open")).toBe(true);

		const input =
			bar.element.querySelector<HTMLInputElement>(".rsvp-search-input");
		const count = bar.element.querySelector<HTMLElement>(".rsvp-search-count");
		expect(input).not.toBeNull();
		expect(document.activeElement).toBe(input);
		if (!input || !count) return;

		input.value = "alpha";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		vi.advanceTimersByTime(150);

		expect(count.textContent).toBe("2 / 3");
		expect(onJump).toHaveBeenLastCalledWith(4);
		expect(onMatchChange).toHaveBeenLastCalledWith({
			startTokenIndex: 4,
			endTokenIndex: 4,
		});

		expect(bar.next()).toBe(true);
		expect(count.textContent).toBe("3 / 3");
		expect(onJump).toHaveBeenLastCalledWith(6);

		expect(bar.next()).toBe(true);
		expect(count.textContent).toBe("1 / 3");
		expect(onJump).toHaveBeenLastCalledWith(0);

		expect(bar.prev()).toBe(true);
		expect(count.textContent).toBe("3 / 3");
		expect(onJump).toHaveBeenLastCalledWith(6);

		bar.destroy();
	});

	it("handles Enter to blur, Shift+Enter to step back, and Escape to close", () => {
		const onJump = vi.fn();
		const onMatchChange = vi.fn();
		const bar = createSearchBar(document, {
			getCurrentTokenIndex: () => 0,
			onJump,
			onMatchChange,
		});
		document.body.append(bar.element);
		bar.setTokens(makeTokens(["one", "two", "one", "three"]));
		bar.open();

		const input =
			bar.element.querySelector<HTMLInputElement>(".rsvp-search-input");
		expect(input).not.toBeNull();
		if (!input) return;

		input.value = "one";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		vi.advanceTimersByTime(150);

		input.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Enter",
				shiftKey: true,
				bubbles: true,
			}),
		);
		expect(onJump).toHaveBeenLastCalledWith(2, {
			startTokenIndex: 2,
			endTokenIndex: 2,
		});

		input.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
		);
		expect(document.activeElement).not.toBe(input);

		input.focus();
		input.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);
		expect(bar.isOpen()).toBe(false);
		expect(onMatchChange).toHaveBeenLastCalledWith(null);

		bar.destroy();
	});

	it("shows 0 / 0 on no matches and stops pointer/click propagation to parent stage", () => {
		const stage = document.createElement("div");
		const stageClick = vi.fn();
		const stagePointerDown = vi.fn();
		stage.addEventListener("click", stageClick);
		stage.addEventListener("pointerdown", stagePointerDown);

		const bar = createSearchBar(document, {
			getCurrentTokenIndex: () => 0,
			onJump: vi.fn(),
		});
		stage.append(bar.element);
		document.body.append(stage);

		bar.setTokens(makeTokens(["lorem", "ipsum"]));
		bar.open();

		const input =
			bar.element.querySelector<HTMLInputElement>(".rsvp-search-input");
		const count = bar.element.querySelector<HTMLElement>(".rsvp-search-count");
		const nextBtn =
			bar.element.querySelector<HTMLButtonElement>(".rsvp-search-next");
		expect(input && count && nextBtn).toBeTruthy();
		if (!input || !count || !nextBtn) return;

		input.value = "missing";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		vi.advanceTimersByTime(150);

		expect(count.textContent).toBe("0 / 0");
		expect(count.classList.contains("is-empty")).toBe(true);
		expect(nextBtn.disabled).toBe(true);

		input.dispatchEvent(new Event("pointerdown", { bubbles: true }));
		nextBtn.click();
		expect(stagePointerDown).not.toHaveBeenCalled();
		expect(stageClick).not.toHaveBeenCalled();

		stage.remove();
	});

	it("toggles regex mode via button and Alt+R and reports invalid regex syntax", () => {
		const onJump = vi.fn();
		const bar = createSearchBar(document, {
			getCurrentTokenIndex: () => 0,
			onJump,
		});
		document.body.append(bar.element);
		bar.setTokens(makeTokens(["section", "1.2", "text", "3.4"]));
		bar.open();

		const input =
			bar.element.querySelector<HTMLInputElement>(".rsvp-search-input");
		const regexBtn =
			bar.element.querySelector<HTMLButtonElement>(".rsvp-search-regex");
		const count = bar.element.querySelector<HTMLElement>(".rsvp-search-count");
		const nextBtn =
			bar.element.querySelector<HTMLButtonElement>(".rsvp-search-next");
		expect(input && regexBtn && count && nextBtn).toBeTruthy();
		if (!input || !regexBtn || !count || !nextBtn) return;

		input.value = "\\d+\\.\\d+";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		vi.advanceTimersByTime(150);
		expect(count.textContent).toBe("0 / 0");

		regexBtn.click();
		expect(bar.isRegex()).toBe(true);
		expect(regexBtn.classList.contains("is-active")).toBe(true);
		expect(regexBtn.getAttribute("aria-pressed")).toBe("true");
		expect(count.textContent).toBe("1 / 2");
		expect(onJump).toHaveBeenLastCalledWith(1, {
			startTokenIndex: 1,
			endTokenIndex: 1,
		});

		input.value = "(unclosed";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		// Regex mode does not execute on keystroke
		expect(count.textContent).toBe("1 / 2");
		input.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
		);
		expect(count.textContent).toBe("Invalid regex");
		expect(count.classList.contains("is-empty")).toBe(true);
		expect(nextBtn.disabled).toBe(true);

		input.dispatchEvent(
			new KeyboardEvent("keydown", { key: "r", altKey: true, bubbles: true }),
		);
		expect(bar.isRegex()).toBe(false);
		expect(regexBtn.classList.contains("is-active")).toBe(false);

		bar.destroy();
	});
});
