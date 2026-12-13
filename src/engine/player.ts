// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * RSVP playback state machine.
 *
 * Owns *when* the active chunk advances and *how long* the next frame lasts.
 * It knows nothing about how text is rendered, how a document was parsed, or
 * where the words came from: chunks arrive already built by `buildChunks`.
 *
 * ## Why the clock is injected
 *
 * A previous session shipped a dimensionally inverted cadence formula
 * (`W / 60000` instead of `60000 / W`) that every unit suite happily accepted,
 * because each suite was self-consistent while the cross-module math was
 * wrong. The bug could only be seen in an integration test. The same failure
 * mode hides *ordering* bugs: a player driven by real time fires callbacks at
 * whatever instant the event loop chooses, so frame order, single-pending-timer
 * invariants, and `R(k)` ramp decay can only be asserted with sleeps and
 * tolerance bands — i.e. never reliably.
 *
 * Every time source therefore goes through {@link PlayerClock}. `player.ts`
 * itself touches no global timer and no global clock; only
 * {@link createRealClock} does, and only through `globalThis`.
 *
 * ## Invariants
 *
 * - At most one pending timer exists at any moment. `scheduleFrame` cancels
 *   before scheduling, so the invariant holds even if a listener re-enters the
 *   player mid-emit.
 * - A fired frame advances the chunk index, then the `R(k)` ramp, then emits,
 *   then schedules the next timer with the duration computed from the *new*
 *   frame index. There is deliberately no drift compensation: the frame clock
 *   is authoritative and any correction would double-count elapsed time.
 * - Position commands (`next`, `prev`, `seek`, `seekToProgress`,
 *   `restartParagraph`) always reset the ramp to 1, so a jump re-reads its
 *   opening phrase at the 37% slow-start rate instead of starting cold.
 * - Nothing here throws for an empty book or a destroyed player. Playback is a
 *   background activity: an exception thrown inside a timer callback would
 *   silently kill the loop with no diagnostic.
 */

import type { CadenceParams } from "./cadence";
import { DEFAULT_CADENCE_PARAMS, frameDurationMs } from "./cadence";
import { resolvePivot } from "./orp";
import type { Chunk, HighlightMode, PivotGeometry } from "./types";
import { HIGHLIGHT_MODES } from "./types";
import { clampWpm, DEFAULT_WPM } from "./wpm";

/**
 * Highlight mode used when `options.highlightMode` is omitted.
 *
 * Product decision 1: basic RSVP ORP is the default pivot highlight.
 */
const DEFAULT_HIGHLIGHT_MODE: HighlightMode = "orp";

/** Immutable snapshot handed to `onFrame` and to every subscriber. */
export interface PlayerState {
	/** Index of the active chunk, or `-1` when the book has no chunks. */
	readonly chunkIndex: number;
	/** Active chunk, `undefined` when the book has no chunks. */
	readonly chunk: Chunk | undefined;
	/** Ramp counter `k` in `[1, rampFrames]`; drives `R(k)`. Reset to 1 by any jump. */
	readonly frameIndex: number;
	readonly playing: boolean;
	/** True once the timer fired past the last chunk. Never looped back into. */
	readonly finished: boolean;
	readonly wpm: number;
	readonly highlightMode: HighlightMode;
	/** `frameDurationMs` of the current frame, or `0` when there is no frame to show. */
	readonly durationMs: number;
	/** Pivot geometry for the current chunk and mode, `undefined` when empty. */
	readonly pivot: PivotGeometry | undefined;
}

/**
 * Injected time source.
 *
 * Deliberately tiny: a millisecond reading and one-shot scheduling. A real
 * implementation is {@link createRealClock}; tests supply a manual clock that
 * advances virtual time explicitly.
 */
export interface PlayerClock {
	now(): number;
	/** Fire `fn` once after `delayMs`. Returns a handle for {@link PlayerClock.cancel}. */
	schedule(fn: () => void, delayMs: number): number;
	cancel(handle: number): void;
}

export interface PlayerOptions {
	readonly chunks: readonly Chunk[];
	readonly clock: PlayerClock;
	/** Starting speed, clamped through `clampWpm`. Defaults to `DEFAULT_WPM` (300). */
	readonly wpm?: number;
	/** Defaults to `'orp'`. */
	readonly highlightMode?: HighlightMode;
	/** Defaults to `DEFAULT_CADENCE_PARAMS`. */
	readonly cadence?: CadenceParams;
	/** Called on the initial state and on every transition, including seeks. */
	readonly onFrame?: (state: PlayerState) => void;
}

export interface Player {
	play(): void;
	pause(): void;
	toggle(): void;
	next(): void;
	prev(): void;
	/** Jumps to `chunkIndex`, clamped into `[0, chunks.length - 1]`. */
	seek(chunkIndex: number): void;
	/** Jumps to a chunk derived from a 0..1 progress fraction. */
	seekToProgress(fraction: number): void;
	/** Jumps to the first chunk of the paragraph containing the active chunk. */
	restartParagraph(): void;
	/** Jumps to the start of the next paragraph. */
	nextParagraph(): void;
	/** Sets speed through `clampWpm`; reschedules the live frame when playing. */
	setWpm(wpm: number): void;
	setHighlightMode(mode: HighlightMode): void;
	getState(): PlayerState;
	subscribe(fn: (state: PlayerState) => void): () => void;
	/** Cancels the pending timer, drops subscribers, and makes calls inert. */
	destroy(): void;
}

export function createPlayer(options: PlayerOptions): Player {
	const chunks: readonly Chunk[] = options.chunks;
	const clock: PlayerClock = options.clock;
	const cadence: CadenceParams = options.cadence ?? DEFAULT_CADENCE_PARAMS;
	const onFrame: ((state: PlayerState) => void) | undefined = options.onFrame;
	const isEmpty = chunks.length === 0;
	/**
	 * `rampFrames` is caller-supplied configuration; a zero or negative value
	 * would divide the ramp range by zero, so it is floored at 1 here.
	 */
	const rampFrames = Math.max(1, Math.trunc(cadence.rampFrames));

	const listeners = new Set<(state: PlayerState) => void>();

	let chunkIndex = isEmpty ? -1 : 0;
	let frameIndex = 1;
	let playing = false;
	/** Starts `false` even for an empty book: "finished" means a timer fired past the end. */
	let finished = false;
	let wpm = options.wpm === undefined ? DEFAULT_WPM : clampWpm(options.wpm);
	let highlightMode = options.highlightMode ?? DEFAULT_HIGHLIGHT_MODE;
	let pending: number | undefined;
	let destroyed = false;
	// Memoized: getState() must return the same reference across no-op calls.
	let lastSnapshot: PlayerState | undefined;

	function currentChunk(): Chunk | undefined {
		if (chunkIndex < 0) return undefined;
		return chunks[chunkIndex];
	}

	/**
	 * `frameDurationMs` throws on a chunk with no tokens. That is a real engine
	 * invariant violation, but this code runs inside timer callbacks where a
	 * throw kills playback silently, so the guard degrades to a zero-length
	 * frame instead.
	 */
	function isRenderable(chunk: Chunk | undefined): chunk is Chunk {
		return chunk !== undefined && chunk.tokens.length > 0;
	}

	function currentDurationMs(): number {
		const chunk = currentChunk();
		if (finished || !isRenderable(chunk)) return 0;
		return frameDurationMs(chunk, wpm, frameIndex, cadence);
	}

	function snapshot(): PlayerState {
		const chunk = currentChunk();
		return Object.freeze({
			chunkIndex,
			chunk,
			frameIndex,
			playing,
			finished,
			wpm,
			highlightMode,
			durationMs: currentDurationMs(),
			pivot:
				chunk === undefined ? undefined : resolvePivot(chunk, highlightMode),
		});
	}

	function emit(): void {
		const state = snapshot();
		lastSnapshot = state;
		if (onFrame !== undefined) onFrame(state);
		// Copy first: a listener may unsubscribe (or destroy the player) mid-emit.
		for (const listener of [...listeners]) listener(state);
	}

	function cancelPendingTimer(): void {
		if (pending !== undefined) {
			clock.cancel(pending);
			pending = undefined;
		}
	}

	function scheduleFrame(): void {
		cancelPendingTimer();
		if (destroyed || !playing || finished) return;
		const chunk = currentChunk();
		if (!isRenderable(chunk)) return;
		pending = clock.schedule(
			handleFire,
			frameDurationMs(chunk, wpm, frameIndex, cadence),
		);
	}

	function handleFire(): void {
		// The timer has fired, so there is nothing pending any more.
		pending = undefined;
		if (destroyed) return;

		const nextIndex = chunkIndex + 1;
		if (nextIndex >= chunks.length) {
			// Past the last chunk: stop on the last frame instead of looping.
			playing = false;
			finished = true;
			emit();
			return;
		}

		chunkIndex = nextIndex;
		frameIndex = Math.min(frameIndex + 1, rampFrames);
		emit();

		// A listener may have paused or destroyed the player during `emit`.
		if (destroyed || !playing) return;
		scheduleFrame();
	}

	function play(): void {
		if (destroyed || isEmpty || playing) return;
		if (finished) {
			// Replaying a finished book restarts from the top.
			chunkIndex = 0;
			finished = false;
		}
		frameIndex = 1;
		playing = true;
		emit();
		if (destroyed || !playing) return;
		scheduleFrame();
	}

	function pause(): void {
		if (destroyed || !playing) return;
		playing = false;
		cancelPendingTimer();
		emit();
	}

	function toggle(): void {
		if (playing) {
			pause();
			return;
		}
		play();
	}

	function jumpTo(target: number): void {
		chunkIndex = target;
		// Any explicit repositioning means the reader is no longer sitting at the
		// end, so a later `play()` must not rewind over the reader's choice.
		finished = false;
		frameIndex = 1;
		emit();
		if (destroyed || !playing) return;
		scheduleFrame();
	}

	function next(): void {
		if (destroyed || isEmpty) return;
		const target = chunkIndex + 1;
		// Past the end is a no-op, symmetric with `prev()` at index 0.
		if (target >= chunks.length) return;
		jumpTo(target);
	}

	function prev(): void {
		if (destroyed || isEmpty) return;
		// No-op at the start. `frameIndex` is deliberately untouched: nothing moved,
		// so the ramp must not restart.
		if (chunkIndex <= 0) return;
		jumpTo(chunkIndex - 1);
	}

	function clampIndex(value: number): number {
		const last = chunks.length - 1;
		if (value <= 0) return 0;
		if (value >= last) return last;
		return Math.trunc(value);
	}

	function seek(target: number): void {
		if (destroyed || isEmpty) return;
		// Non-finite input is a caller bug, not a navigation intent.
		if (!Number.isFinite(target)) return;
		jumpTo(clampIndex(target));
	}

	function seekToProgress(fraction: number): void {
		if (destroyed || isEmpty) return;
		if (!Number.isFinite(fraction)) return;
		const clamped = Math.min(1, Math.max(0, fraction));
		/**
		 * WHY `Math.round`, not `Math.floor`: a progress bar maps a *position*, and
		 * rounding makes the mapping symmetric about the middle. With `floor`, a
		 * bar dragged to 50% on a 4-chunk book lands on chunk 1 (off by one from the
		 * centre the reader sees), and the last few percent of the bar can never
		 * reach the final chunk. `round` keeps `0 -> 0` and `1 -> n - 1` exact and
		 * puts the midpoint on the middle chunk.
		 */
		seek(Math.round(clamped * (chunks.length - 1)));
	}

	function paragraphStartIndex(from: number): number {
		for (let j = from; j > 0; j -= 1) {
			const previous = chunks[j - 1];
			if (previous === undefined) continue;
			const lastToken = previous.tokens[previous.tokens.length - 1];
			// `noUncheckedIndexedAccess`: an empty previous chunk carries no evidence
			// of a paragraph break, so keep walking down to index 0.
			if (lastToken?.paragraphEnd) return j;
		}
		return 0;
	}

	function restartParagraph(): void {
		if (destroyed || isEmpty) return;
		jumpTo(paragraphStartIndex(chunkIndex));
	}

	function nextParagraph(): void {
		if (destroyed || isEmpty) return;
		for (let j = chunkIndex; j <= chunks.length - 2; j += 1) {
			const chunk = chunks[j];
			if (chunk?.tokens.some((t) => t.paragraphEnd)) {
				jumpTo(j + 1);
				return;
			}
		}
		if (chunkIndex < chunks.length - 1) {
			jumpTo(chunks.length - 1);
		}
	}

	function setWpm(value: number): void {
		if (destroyed || isEmpty) return;
		const nextWpm = clampWpm(value);
		if (nextWpm === wpm) return;
		wpm = nextWpm;
		emit();
		if (destroyed || !playing) return;
		// Reschedule the frame in progress at the new duration. It is deliberately
		// *not* fired immediately: the reader keeps the word already on screen for
		// the remainder of a now-longer (or shorter) frame.
		scheduleFrame();
	}

	function setHighlightMode(mode: HighlightMode): void {
		if (destroyed || isEmpty) return;
		// Type-level protection is gone once a JS caller or a cast-free `any`
		// sneaks past; `HIGHLIGHT_MODES` is the runtime source of truth.
		if (!HIGHLIGHT_MODES.includes(mode)) {
			throw new RangeError(
				`setHighlightMode: unknown highlight mode "${String(mode)}"`,
			);
		}
		if (mode === highlightMode) return;
		highlightMode = mode;
		emit();
	}

	function getState(): PlayerState {
		return lastSnapshot ?? snapshot();
	}

	function subscribe(fn: (state: PlayerState) => void): () => void {
		// Inert after destroy: return a no-op unsubscribe instead of registering.
		if (destroyed) return () => {};
		listeners.add(fn);
		return () => {
			listeners.delete(fn);
		};
	}

	function destroy(): void {
		if (destroyed) return;
		cancelPendingTimer();
		listeners.clear();
		destroyed = true;
	}

	// Initial state, emitted synchronously so a caller can render frame 0 without
	// waiting for the first timer. No subscriber can exist yet, so only `onFrame`
	// sees it.
	emit();

	return {
		play,
		pause,
		toggle,
		next,
		prev,
		seek,
		seekToProgress,
		restartParagraph,
		nextParagraph,
		setWpm,
		setHighlightMode,
		getState,
		subscribe,
		destroy,
	};
}

/**
 * Wall-clock {@link PlayerClock} backed by `performance.now()` and
 * `setTimeout`, read through `globalThis` so this module has no ambient
 * dependency on browser or Node globals.
 */
export function createRealClock(): PlayerClock {
	/**
	 * `setTimeout` is not uniformly typed: the DOM lib returns `number`, Node's
	 * globals return `Timeout`, and this package has both in scope. `PlayerClock`
	 * handles are plain numbers, so the opaque host handle is parked in a map and
	 * a generated id is handed back. `ReturnType<typeof globalThis.setTimeout>`
	 * adapts to whichever host wins overload resolution — no cast required.
	 */
	type HostHandle = ReturnType<typeof globalThis.setTimeout>;
	let nextId = 1;
	const handles = new Map<number, HostHandle>();

	return {
		now: () => globalThis.performance.now(),
		schedule: (fn, delayMs) => {
			const id = nextId;
			nextId += 1;
			handles.set(
				id,
				globalThis.setTimeout(() => {
					handles.delete(id);
					fn();
				}, delayMs),
			);
			return id;
		},
		cancel: (handle) => {
			const host = handles.get(handle);
			if (host !== undefined) {
				globalThis.clearTimeout(host);
				handles.delete(handle);
			}
		},
	};
}
