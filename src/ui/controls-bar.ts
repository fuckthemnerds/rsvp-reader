import type { HighlightMode } from "../engine/types";
import { DEFAULT_WPM } from "../engine/wpm";
import { createBadgeControls } from "./controls";
import {
	iconAdd,
	iconFastForward,
	iconPause,
	iconPlay,
	iconRewind,
	iconSkipBack,
	iconSkipForward,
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
	onTogglePlay?: () => void;
	onPrevChunk?: () => void;
	onNextChunk?: () => void;
	onRestartParagraph?: () => void;
	onNextParagraph?: () => void;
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

	// WPM Range Slider (50-1500)
	const wpmSliderWrap = doc.createElement("div");
	wpmSliderWrap.className = "wpm-slider-wrap";

	const wpmSlider = doc.createElement("input");
	wpmSlider.type = "range";
	wpmSlider.className = "wpm-slider";
	wpmSlider.min = "50";
	wpmSlider.max = "1500";
	wpmSlider.step = "10";
	wpmSlider.value = String(currentWpm);
	wpmSlider.setAttribute("aria-label", "Reading speed in words per minute");

	wpmSlider.addEventListener("input", () => {
		const parsed = Number.parseInt(wpmSlider.value, 10);
		if (!Number.isNaN(parsed)) {
			const clamped = Math.max(50, Math.min(1500, parsed));
			currentWpm = clamped;
			wpmLabel.textContent = `${clamped} WPM`;
			options.onSetWpm(clamped);
		}
	});

	wpmSliderWrap.append(wpmSlider);
	controlsWpmRow.append(wpmControlGroup, wpmSliderWrap);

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

	// Transport Bar (5 action buttons)
	const transportBar = doc.createElement("div");
	transportBar.className = "transport-bar";

	// 1: Restart paragraph (|<)
	const restartBtn = doc.createElement("button");
	restartBtn.type = "button";
	restartBtn.className = "rsvp-transport-btn";
	restartBtn.dataset.action = "restart-paragraph";
	restartBtn.title = "Restart Paragraph (R)";
	restartBtn.setAttribute("aria-label", "Restart Paragraph");
	restartBtn.append(iconSkipBack());
	restartBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		options.onRestartParagraph?.();
	});

	// 2: Previous chunk (<<)
	const prevChunkBtn = doc.createElement("button");
	prevChunkBtn.type = "button";
	prevChunkBtn.className = "rsvp-transport-btn";
	prevChunkBtn.dataset.action = "prev-chunk";
	prevChunkBtn.title = "Previous Chunk (Left Arrow / H)";
	prevChunkBtn.setAttribute("aria-label", "Previous Chunk");
	prevChunkBtn.append(iconRewind());
	prevChunkBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		options.onPrevChunk?.();
	});

	// 3: Play/Pause (▶/⏸)
	const playBtn = doc.createElement("button");
	playBtn.type = "button";
	playBtn.className = "rsvp-transport-btn rsvp-transport-play";
	playBtn.dataset.action = "toggle-play";
	playBtn.title = "Play/Pause (Space)";
	playBtn.setAttribute("aria-label", "Play");
	playBtn.append(iconPlay());
	playBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		options.onTogglePlay?.();
	});

	// 4: Next chunk (>>)
	const nextChunkBtn = doc.createElement("button");
	nextChunkBtn.type = "button";
	nextChunkBtn.className = "rsvp-transport-btn";
	nextChunkBtn.dataset.action = "next-chunk";
	nextChunkBtn.title = "Next Chunk (Right Arrow / L)";
	nextChunkBtn.setAttribute("aria-label", "Next Chunk");
	nextChunkBtn.append(iconFastForward());
	nextChunkBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		options.onNextChunk?.();
	});

	// 5: Next paragraph (>|)
	const nextParagraphBtn = doc.createElement("button");
	nextParagraphBtn.type = "button";
	nextParagraphBtn.className = "rsvp-transport-btn";
	nextParagraphBtn.dataset.action = "next-paragraph";
	nextParagraphBtn.title = "Next Paragraph";
	nextParagraphBtn.setAttribute("aria-label", "Next Paragraph");
	nextParagraphBtn.append(iconSkipForward());
	nextParagraphBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		options.onNextParagraph?.();
	});

	transportBar.append(
		restartBtn,
		prevChunkBtn,
		playBtn,
		nextChunkBtn,
		nextParagraphBtn,
	);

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
				wpmSlider.value = String(clamped);
				options.onSetWpm(clamped);
			}
		};

		input.addEventListener("keydown", (e) => {
			if (e.key === "Enter") {
				e.preventDefault();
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
			wpmSlider.value = String(wpm);
		},
		setWordsPerChunk(wordsPerChunk: number): void {
			badgeControls.chunkControl.setWordsPerChunk(wordsPerChunk);
		},
		setHighlightMode(mode: HighlightMode): void {
			badgeControls.highlightControl.setMode(mode);
		},
		setPlaying(playing: boolean): void {
			playBtn.textContent = "";
			playBtn.append(playing ? iconPause() : iconPlay());
			playBtn.setAttribute("aria-label", playing ? "Pause" : "Play");
			playBtn.classList.toggle("is-playing", playing);
		},
		updateProgress(
			chunkIndex: number,
			totalChunks: number,
			wordsPerChunk: number,
			wpm: number,
		): void {
			const pct =
				totalChunks > 0 && chunkIndex >= 0
					? Math.round(((chunkIndex + 1) / totalChunks) * 100)
					: 0;
			progressFill.style.width = `${pct}%`;

			const remainingWords =
				Math.max(0, totalChunks - (chunkIndex + 1)) * wordsPerChunk;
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
