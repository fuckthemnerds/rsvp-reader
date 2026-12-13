// @vitest-environment jsdom
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

/**
 * Tests for ControlsBar Component.
 *
 * Verifies the compact inline bar: WPM steppers, prev/next arrows,
 * one full-text button, playing state class, and progress updates.
 */

import { describe, expect, it, vi } from "vitest";
import { createControlsBar } from "../../src/ui/controls-bar";

describe("createControlsBar", () => {
	it("initializes with provided WPM and chunk size and renders all control groups", () => {
		const onStepWpm = vi.fn();
		const onSetWpm = vi.fn();
		const onChunkSizeChange = vi.fn();
		const onHighlightModeChange = vi.fn();

		const bar = createControlsBar(document, {
			initialWpm: 350,
			initialChunkSize: 3,
			initialHighlightMode: "orp",
			onStepWpm,
			onSetWpm,
			onChunkSizeChange,
			onHighlightModeChange,
		});

		expect(bar.element.classList.contains("controls-wrapper")).toBe(true);

		const readout = bar.element.querySelector(".wpm-readout");
		expect(readout?.textContent).toBe("350 WPM");

		expect(bar.element.querySelector(".wpm-slider")).toBeNull();

		const transportBar = bar.element.querySelector(".transport-bar");
		expect(transportBar).not.toBeNull();
		expect(transportBar?.children.length).toBe(3);
	});

	it("updates the readout when calling setWpm programmatically", () => {
		const bar = createControlsBar(document, {
			initialWpm: 300,
			initialChunkSize: 3,
			initialHighlightMode: "orp",
			onStepWpm: vi.fn(),
			onSetWpm: vi.fn(),
			onChunkSizeChange: vi.fn(),
			onHighlightModeChange: vi.fn(),
		});

		bar.setWpm(480);
		expect(bar.element.querySelector(".wpm-readout")?.textContent).toBe(
			"480 WPM",
		);
	});

	it("triggers prev, next and full-text callbacks", () => {
		const onPrevChunk = vi.fn();
		const onNextChunk = vi.fn();
		const onOpenContext = vi.fn();

		const bar = createControlsBar(document, {
			initialWpm: 300,
			initialChunkSize: 3,
			initialHighlightMode: "orp",
			onStepWpm: vi.fn(),
			onSetWpm: vi.fn(),
			onChunkSizeChange: vi.fn(),
			onHighlightModeChange: vi.fn(),
			onPrevChunk,
			onNextChunk,
			onOpenContext,
		});

		const q = (a: string) =>
			bar.element.querySelector<HTMLButtonElement>(`[data-action="${a}"]`);

		q("prev-chunk")?.click();
		expect(onPrevChunk).toHaveBeenCalledTimes(1);
		q("next-chunk")?.click();
		expect(onNextChunk).toHaveBeenCalledTimes(1);
		q("open-context")?.click();
		expect(onOpenContext).toHaveBeenCalledTimes(1);

		// Removed redundant controls
		expect(q("restart-paragraph")).toBeNull();
		expect(q("next-paragraph")).toBeNull();
		expect(q("toggle-play")).toBeNull();
	});

	it("toggles is-playing class via setPlaying", () => {
		const bar = createControlsBar(document, {
			initialWpm: 300,
			initialChunkSize: 3,
			initialHighlightMode: "orp",
			onStepWpm: vi.fn(),
			onSetWpm: vi.fn(),
			onChunkSizeChange: vi.fn(),
			onHighlightModeChange: vi.fn(),
		});

		expect(bar.element.classList.contains("is-playing")).toBe(false);
		bar.setPlaying(true);
		expect(bar.element.classList.contains("is-playing")).toBe(true);
		bar.setPlaying(false);
		expect(bar.element.classList.contains("is-playing")).toBe(false);
	});

	it("formats progress correctly on updateProgress", () => {
		const bar = createControlsBar(document, {
			initialWpm: 300,
			initialChunkSize: 3,
			initialHighlightMode: "orp",
			onStepWpm: vi.fn(),
			onSetWpm: vi.fn(),
			onChunkSizeChange: vi.fn(),
			onHighlightModeChange: vi.fn(),
		});

		const progressLabel = bar.element.querySelector(".progress");
		const progressFill =
			bar.element.querySelector<HTMLElement>(".progress-fill");

		bar.updateProgress(49, 100, 3, 300);

		expect(progressFill?.style.width).toBe("50%");
		expect(progressLabel?.textContent).toContain("50%");
		expect(progressLabel?.textContent).toContain("50/100");

		// At start
		bar.updateProgress(-1, 0, 3, 300);
		expect(progressFill?.style.width).toBe("0%");
		expect(progressLabel?.textContent).toBe("0 / 0");

		// Explicit remainingTokens overrides chunk * wordsPerChunk estimate
		bar.updateProgress(0, 10, 4, 300, 600);
		expect(progressLabel?.textContent).toContain("2 min left");
	});

	it("triggers onStepWpm when stepper buttons are clicked", () => {
		const onStepWpm = vi.fn();
		const bar = createControlsBar(document, {
			initialWpm: 300,
			initialChunkSize: 3,
			initialHighlightMode: "orp",
			onStepWpm,
			onSetWpm: vi.fn(),
			onChunkSizeChange: vi.fn(),
			onHighlightModeChange: vi.fn(),
		});

		const stepButtons =
			bar.element.querySelectorAll<HTMLButtonElement>(".wpm-step-btn");
		expect(stepButtons.length).toBe(2);

		const minusBtn = stepButtons[0];
		const plusBtn = stepButtons[1];

		minusBtn?.click();
		expect(onStepWpm).toHaveBeenCalledWith(-1);

		plusBtn?.click();
		expect(onStepWpm).toHaveBeenCalledWith(1);
	});

	it("allows inline editing of WPM", () => {
		const onSetWpm = vi.fn();
		const bar = createControlsBar(document, {
			initialWpm: 300,
			initialChunkSize: 3,
			initialHighlightMode: "orp",
			onStepWpm: vi.fn(),
			onSetWpm,
			onChunkSizeChange: vi.fn(),
			onHighlightModeChange: vi.fn(),
		});

		const readout =
			bar.element.querySelector<HTMLButtonElement>(".wpm-readout");
		readout?.click();

		const input =
			bar.element.querySelector<HTMLInputElement>(".wpm-inline-input");
		expect(input).not.toBeNull();
		if (!input) throw new Error("Input not found");

		input.value = "600";
		// IME composition Enter must not commit early
		input.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", isComposing: true }),
		);
		expect(onSetWpm).not.toHaveBeenCalled();

		input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));

		expect(onSetWpm).toHaveBeenCalledWith(600);

		const updatedReadout = bar.element.querySelector(".wpm-readout");
		expect(updatedReadout?.textContent).toBe("600 WPM");
	});
});
