// @vitest-environment jsdom
/**
 * Tests for ControlsBar Component.
 *
 * Verifies WPM range slider synchronization, 5-button transport deck,
 * player state syncing (setPlaying), progress updates, and steppers.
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

		const slider = bar.element.querySelector<HTMLInputElement>(".wpm-slider");
		expect(slider).not.toBeNull();
		expect(slider?.value).toBe("350");
		expect(slider?.min).toBe("50");
		expect(slider?.max).toBe("1500");
		expect(slider?.step).toBe("10");

		const transportBar = bar.element.querySelector(".transport-bar");
		expect(transportBar).not.toBeNull();
		expect(transportBar?.children.length).toBe(5);
	});

	it("synchronizes WPM slider dragging with readout and calls onSetWpm", () => {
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

		const slider = bar.element.querySelector<HTMLInputElement>(".wpm-slider");
		const readout = bar.element.querySelector(".wpm-readout");

		if (!slider) throw new Error("Slider not found");

		// Simulate slider change
		slider.value = "520";
		slider.dispatchEvent(new Event("input", { bubbles: true }));

		expect(onSetWpm).toHaveBeenCalledWith(520);
		expect(readout?.textContent).toBe("520 WPM");
	});

	it("clamps out-of-range slider input between 50 and 1500", () => {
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

		const slider = bar.element.querySelector<HTMLInputElement>(".wpm-slider");
		const readout = bar.element.querySelector(".wpm-readout");

		if (!slider) throw new Error("Slider not found");

		slider.value = "2000";
		slider.dispatchEvent(new Event("input", { bubbles: true }));
		expect(onSetWpm).toHaveBeenCalledWith(1500);
		expect(readout?.textContent).toBe("1500 WPM");

		slider.value = "20";
		slider.dispatchEvent(new Event("input", { bubbles: true }));
		expect(onSetWpm).toHaveBeenCalledWith(50);
		expect(readout?.textContent).toBe("50 WPM");
	});

	it("updates both readout and slider when calling setWpm programmatically", () => {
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

		const readout = bar.element.querySelector(".wpm-readout");
		const slider = bar.element.querySelector<HTMLInputElement>(".wpm-slider");

		expect(readout?.textContent).toBe("480 WPM");
		expect(slider?.value).toBe("480");
	});

	it("triggers transport callbacks on transport button clicks", () => {
		const onRestartParagraph = vi.fn();
		const onPrevChunk = vi.fn();
		const onTogglePlay = vi.fn();
		const onNextChunk = vi.fn();
		const onNextParagraph = vi.fn();

		const bar = createControlsBar(document, {
			initialWpm: 300,
			initialChunkSize: 3,
			initialHighlightMode: "orp",
			onStepWpm: vi.fn(),
			onSetWpm: vi.fn(),
			onChunkSizeChange: vi.fn(),
			onHighlightModeChange: vi.fn(),
			onRestartParagraph,
			onPrevChunk,
			onTogglePlay,
			onNextChunk,
			onNextParagraph,
		});

		const restartBtn = bar.element.querySelector<HTMLButtonElement>(
			'[data-action="restart-paragraph"]',
		);
		const prevBtn = bar.element.querySelector<HTMLButtonElement>(
			'[data-action="prev-chunk"]',
		);
		const playBtn = bar.element.querySelector<HTMLButtonElement>(
			'[data-action="toggle-play"]',
		);
		const nextBtn = bar.element.querySelector<HTMLButtonElement>(
			'[data-action="next-chunk"]',
		);
		const nextParaBtn = bar.element.querySelector<HTMLButtonElement>(
			'[data-action="next-paragraph"]',
		);

		restartBtn?.click();
		expect(onRestartParagraph).toHaveBeenCalledTimes(1);

		prevBtn?.click();
		expect(onPrevChunk).toHaveBeenCalledTimes(1);

		playBtn?.click();
		expect(onTogglePlay).toHaveBeenCalledTimes(1);

		nextBtn?.click();
		expect(onNextChunk).toHaveBeenCalledTimes(1);

		nextParaBtn?.click();
		expect(onNextParagraph).toHaveBeenCalledTimes(1);
	});

	it("updates play button icon, aria-label, and styling via setPlaying", () => {
		const bar = createControlsBar(document, {
			initialWpm: 300,
			initialChunkSize: 3,
			initialHighlightMode: "orp",
			onStepWpm: vi.fn(),
			onSetWpm: vi.fn(),
			onChunkSizeChange: vi.fn(),
			onHighlightModeChange: vi.fn(),
		});

		const playBtn = bar.element.querySelector<HTMLButtonElement>(
			".rsvp-transport-play",
		);
		expect(playBtn?.getAttribute("aria-label")).toBe("Play");
		expect(playBtn?.classList.contains("is-playing")).toBe(false);

		// Switch to playing
		bar.setPlaying(true);
		expect(playBtn?.getAttribute("aria-label")).toBe("Pause");
		expect(playBtn?.classList.contains("is-playing")).toBe(true);
		expect(playBtn?.querySelector("svg")).not.toBeNull();

		// Switch back to paused
		bar.setPlaying(false);
		expect(playBtn?.getAttribute("aria-label")).toBe("Play");
		expect(playBtn?.classList.contains("is-playing")).toBe(false);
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

	it("allows inline editing of WPM and syncs with slider", () => {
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
		input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));

		expect(onSetWpm).toHaveBeenCalledWith(600);

		const updatedReadout = bar.element.querySelector(".wpm-readout");
		expect(updatedReadout?.textContent).toBe("600 WPM");

		const slider = bar.element.querySelector<HTMLInputElement>(".wpm-slider");
		expect(slider?.value).toBe("600");
	});
});
