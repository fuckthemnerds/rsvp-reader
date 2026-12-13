// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import type { HighlightMode } from "../engine/types";
import { DEFAULT_WPM } from "../engine/wpm";
import { createBadgeControls } from "./controls";
import {
	iconAdd,
	iconArrowLeft,
	iconArrowRight,
	iconContext,
	iconSubtract,
} from "./icons";

export interface ControlsBarOptions {
	initialWpm: number;
	initialChunkSize: number;
	initialHighlightMode: HighlightMode;
	onStepWpm: (delta: -1 | 1) => void;
	onSetWpm: (wpm: number) => void;
	onChunkSizeChange: (chunkSize: number) => void;
	onHighlightModeChange: (mode: HighlightMode) => void;
	getCurrentWpm?: () => number;
	onPrevChunk?: () => void;
	onNextChunk?: () => void;
	onOpenContext?: () => void;
}

export interface ControlsBar {
	element: HTMLElement;
	setWpm(wpm: number): void;
	setWordsPerChunk(wordsPerChunk: number): void;
	setHighlightMode(mode: HighlightMode): void;
	setPlaying(playing: boolean): void;
	updateProgress(
		chunkIndex: number,
		totalChunks: number,
		wordsPerChunk: number,
		wpm: number,
		remainingTokens?: number,
	): void;
	isHighlightMenuOpen(): boolean;
	closeHighlightMenu(): void;
}

export function createControlsBar(
	doc: Document,
	options: ControlsBarOptions,
): ControlsBar {
	let currentWpm = options.initialWpm;

	const controlsWrapper = doc.createElement("div");
	controlsWrapper.className = "controls-wrapper";

	const controls = doc.createElement("div");
	controls.className = "controls";

	const controlsLeft = doc.createElement("div");
	controlsLeft.className = "controls-left";

	const controlsWpmRow = doc.createElement("div");
	controlsWpmRow.className = "controls-wpm-row";

	// Speed Stepper Group (±10 WPM)
	const wpmControlGroup = doc.createElement("div");
	wpmControlGroup.className = "wpm-control-group";

	const wpmMinusBtn = doc.createElement("button");
	wpmMinusBtn.type = "button";
	wpmMinusBtn.className = "wpm-step-btn";
	wpmMinusBtn.title = "Decrease speed by 10 WPM (Down Arrow)";
	wpmMinusBtn.append(iconSubtract());
	wpmMinusBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		options.onStepWpm(-1);
	});

	const wpmLabel = doc.createElement("button");
	wpmLabel.className = "wpm-readout";
	wpmLabel.type = "button";
	wpmLabel.title = "Click to type exact WPM (50-1500)";
	wpmLabel.textContent = `${currentWpm} WPM`;

	const wpmPlusBtn = doc.createElement("button");
	wpmPlusBtn.type = "button";
	wpmPlusBtn.className = "wpm-step-btn";
	wpmPlusBtn.title = "Increase speed by 10 WPM (Up Arrow)";
	wpmPlusBtn.append(iconAdd());
	wpmPlusBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		options.onStepWpm(1);
	});

	wpmControlGroup.append(wpmMinusBtn, wpmLabel, wpmPlusBtn);

	controlsWpmRow.append(wpmControlGroup);

	// Badge controls (Chunk size numeric input & Highlight mode popover)
	const badgeControls = createBadgeControls(doc, {
		initialChunkSize: options.initialChunkSize,
		initialHighlightMode: options.initialHighlightMode,
		onChunkSizeChange: options.onChunkSizeChange,
		onHighlightModeChange: options.onHighlightModeChange,
	});

	controlsLeft.append(controlsWpmRow, badgeControls.element);

	// Progress section
	const progressSection = doc.createElement("div");
	progressSection.className = "progress-section";

	const progressLabel = doc.createElement("div");
	progressLabel.className = "progress";

	const progressTrack = doc.createElement("div");
	progressTrack.className = "progress-track";
	const progressFill = doc.createElement("div");
	progressFill.className = "progress-fill";
	progressTrack.append(progressFill);
	progressSection.append(progressLabel, progressTrack);

	// Transport Bar: previous / next chunk arrows + one full-text button
	const transportBar = doc.createElement("div");
	transportBar.className = "transport-bar";

	const prevChunkBtn = doc.createElement("button");
	prevChunkBtn.type = "button";
	prevChunkBtn.className = "rsvp-transport-btn";
	prevChunkBtn.dataset.action = "prev-chunk";
	prevChunkBtn.title = "Previous Chunk (Left Arrow / H)";
	prevChunkBtn.setAttribute("aria-label", "Previous Chunk");
	prevChunkBtn.append(iconArrowLeft());
	prevChunkBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		options.onPrevChunk?.();
	});

	const nextChunkBtn = doc.createElement("button");
	nextChunkBtn.type = "button";
	nextChunkBtn.className = "rsvp-transport-btn";
	nextChunkBtn.dataset.action = "next-chunk";
	nextChunkBtn.title = "Next Chunk (Right Arrow / L)";
	nextChunkBtn.setAttribute("aria-label", "Next Chunk");
	nextChunkBtn.append(iconArrowRight());
	nextChunkBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		options.onNextChunk?.();
	});

	const contextBtn = doc.createElement("button");
	contextBtn.type = "button";
	contextBtn.className = "rsvp-transport-btn rsvp-transport-context";
	contextBtn.dataset.action = "open-context";
	contextBtn.title = "Show full text (V)";
	contextBtn.setAttribute("aria-label", "Show full text");
	contextBtn.append(iconContext());
	contextBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		options.onOpenContext?.();
	});

	transportBar.append(prevChunkBtn, contextBtn, nextChunkBtn);

	controls.append(controlsLeft, progressSection, transportBar);
	controlsWrapper.append(controls);

	let isEditingWpm = false;

	wpmLabel.addEventListener("click", () => {
		if (isEditingWpm) return;
		isEditingWpm = true;

		const current = options.getCurrentWpm
			? options.getCurrentWpm()
			: currentWpm;
		const input = doc.createElement("input");
		input.type = "number";
		input.min = "50";
		input.max = "1500";
		input.value = String(current);
		input.className = "wpm-inline-input";
		input.setAttribute("aria-label", "Words per minute");

		let committed = false;

		const finish = (save: boolean) => {
			if (committed) return;
			committed = true;
			let clamped: number | undefined;
			if (save) {
				const parsed = Number.parseInt(input.value, 10);
				if (!Number.isNaN(parsed)) {
					clamped = Math.max(50, Math.min(1500, parsed));
					currentWpm = clamped;
				}
			}
			if (input.parentNode) {
				input.replaceWith(wpmLabel);
			}
			isEditingWpm = false;
			if (clamped !== undefined) {
				wpmLabel.textContent = `${clamped} WPM`;
				options.onSetWpm(clamped);
			}
		};

		input.addEventListener("keydown", (e) => {
			if (e.key === "Enter") {
				e.preventDefault();
				if (e.isComposing || e.keyCode === 229) return;
				finish(true);
			} else if (e.key === "Escape") {
				e.preventDefault();
				finish(false);
			}
		});

		input.addEventListener("blur", () => {
			finish(true);
		});

		wpmLabel.replaceWith(input);
		input.focus();
		input.select();
	});

	return {
		element: controlsWrapper,
		setWpm(wpm: number): void {
			currentWpm = wpm;
			wpmLabel.textContent = `${wpm} WPM`;
		},
		setWordsPerChunk(wordsPerChunk: number): void {
			badgeControls.chunkControl.setWordsPerChunk(wordsPerChunk);
		},
		setHighlightMode(mode: HighlightMode): void {
			badgeControls.highlightControl.setMode(mode);
		},
		setPlaying(playing: boolean): void {
			controlsWrapper.classList.toggle("is-playing", playing);
		},
		updateProgress(
			chunkIndex: number,
			totalChunks: number,
			wordsPerChunk: number,
			wpm: number,
			remainingTokens?: number,
		): void {
			const pct =
				totalChunks > 0 && chunkIndex >= 0
					? Math.round(((chunkIndex + 1) / totalChunks) * 100)
					: 0;
			progressFill.style.width = `${pct}%`;

			const remainingWords =
				remainingTokens !== undefined
					? Math.max(0, remainingTokens)
					: Math.max(0, totalChunks - (chunkIndex + 1)) * wordsPerChunk;
			const speed = wpm > 0 ? wpm : DEFAULT_WPM;
			const remainingMinutes = remainingWords / speed;
			let timeLeftStr: string;
			if (remainingMinutes < 1) {
				timeLeftStr = "< 1 min left";
			} else if (remainingMinutes < 60) {
				timeLeftStr = `${Math.ceil(remainingMinutes)} min left`;
			} else {
				timeLeftStr = `${Math.floor(remainingMinutes / 60)}h ${Math.round(remainingMinutes % 60)}m left`;
			}

			progressLabel.textContent =
				chunkIndex < 0
					? "0 / 0"
					: `${pct}% • ${timeLeftStr} (${chunkIndex + 1}/${totalChunks})`;
		},
		isHighlightMenuOpen(): boolean {
			return badgeControls.highlightControl.isOpen();
		},
		closeHighlightMenu(): void {
			badgeControls.highlightControl.close();
		},
	};
}
