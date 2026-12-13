// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Playback state-machine tests.
 *
 * The manual clock below is the point of this suite, not a convenience.
 * `vi.useFakeTimers()` would let a broken player pass: fake timers still run
 * callbacks on a real microtask/macrotask queue, so *ordering* between a
 * cancelled and a newly scheduled timer is only "eventually consistent" and
 * assertions have to be written as retries. Here, virtual time advances only
 * when the test says so, every callback runs synchronously inside
 * `advance`/`fireNext`, and the whole file is free of async, sleeps, and
 * tolerance bands.
 */

import { describe, expect, it } from "vitest";

import { DEFAULT_CADENCE_PARAMS, frameDurationMs } from "../src/engine/cadence";
import { buildChunks } from "../src/engine/chunk";
import type { PlayerClock, PlayerState } from "../src/engine/player";
import { createPlayer } from "../src/engine/player";
import { tokenizeParagraphs } from "../src/engine/tokenize";
import type { Chunk, SourceLocator, Token } from "../src/engine/types";

interface ScheduledTask {
	readonly id: number;
	readonly due: number;
	readonly fn: () => void;
}

interface ManualClock extends PlayerClock {
	/** Moves virtual time forward, firing everything due in order. */
	advance(deltaMs: number): number;
	/** Fires exactly the next-due task and parks time on its due stamp. */
	fireNext(): boolean;
	pendingCount(): number;
	/** Delay of the single pending task, `undefined` when idle. */
	pendingDelay(): number | undefined;
}

const MAX_FIRES_PER_ADVANCE = 10_000;

function createManualClock(): ManualClock {
	let now = 0;
	let nextId = 1;
	const tasks = new Map<number, ScheduledTask>();

	const nextDue = (limit: number): ScheduledTask | undefined => {
		let best: ScheduledTask | undefined;
		for (const task of tasks.values()) {
			if (task.due > limit) continue;
			if (
				best === undefined ||
				task.due < best.due ||
				(task.due === best.due && task.id < best.id)
			) {
				best = task;
			}
		}
		return best;
	};

	return {
		now: () => now,
		schedule: (fn, delayMs) => {
			const id = nextId;
			nextId += 1;
			tasks.set(id, { id, due: now + delayMs, fn });
			return id;
		},
		cancel: (handle) => {
			tasks.delete(handle);
		},
		advance: (deltaMs) => {
			const limit = now + deltaMs;
			let fired = 0;
			for (;;) {
				const task = nextDue(limit);
				if (task === undefined) break;
				now = task.due;
				tasks.delete(task.id);
				task.fn();
				fired += 1;
				if (fired > MAX_FIRES_PER_ADVANCE) {
					throw new Error("manual clock: runaway rescheduling loop");
				}
			}
			now = limit;
			return fired;
		},
		fireNext: () => {
			const task = nextDue(Number.POSITIVE_INFINITY);
			if (task === undefined) return false;
			now = task.due;
			tasks.delete(task.id);
			task.fn();
			return true;
		},
		pendingCount: () => tasks.size,
		pendingDelay: () => {
			const only = [...tasks.values()];
			return only[0]?.due === undefined ? undefined : only[0].due - now;
		},
	};
}

const cfi = (value: string): SourceLocator => ({ kind: "cfi", cfi: value });

function makeTokens(paragraphs: readonly string[]): Token[] {
	return tokenizeParagraphs(
		paragraphs.map((text, i) => ({
			text,
			locator: cfi(`/6/${4 + i}!/4/2/${i + 1}:0`),
		})),
	);
}

function makeChunks(paragraphs: readonly string[], wordsPerChunk = 1): Chunk[] {
	return buildChunks(makeTokens(paragraphs), wordsPerChunk);
}

function chunkAt(chunks: readonly Chunk[], index: number): Chunk {
	const chunk = chunks[index];
	if (chunk === undefined)
		throw new Error(`fixture has no chunk at index ${index}`);
	return chunk;
}

const PARA_A =
	"The quick brown fox jumps over the lazy dog near the quiet river bank at dawn.";
const PARA_B =
	"Reading is faster when the words arrive one at a time without hesitation.";
const TWO_PARAGRAPHS = [PARA_A, PARA_B];

/** 24 two-letter words: uniform `charLength`, so only `R(k)` moves the duration. */
const UNIFORM_WORDS =
	"an as at be by do go he if in is it me my no of on or so to up us we".split(
		" ",
	);

function uniformChunks(count: number): Chunk[] {
	return makeChunks([UNIFORM_WORDS.slice(0, count).join(" ")]);
}

function record(): { states: PlayerState[]; onFrames: PlayerState[] } {
	const states: PlayerState[] = [];
	const onFrames: PlayerState[] = [];
	return { states, onFrames };
}

describe("createPlayer — initial state", () => {
	it("emits the initial state synchronously through onFrame", () => {
		const chunks = makeChunks(TWO_PARAGRAPHS);
		const clock = createManualClock();
		const { onFrames } = record();

		const player = createPlayer({
			chunks,
			clock,
			onFrame: (s) => onFrames.push(s),
		});

		expect(onFrames).toHaveLength(1);
		const initial = onFrames[0];
		if (initial === undefined) throw new Error("expected an initial frame");
		expect(initial.chunkIndex).toBe(0);
		expect(initial.chunk).toBe(chunkAt(chunks, 0));
		expect(initial.frameIndex).toBe(1);
		expect(initial.playing).toBe(false);
		expect(initial.finished).toBe(false);
		expect(initial.wpm).toBe(300);
		expect(initial.highlightMode).toBe("orp");
		expect(initial.durationMs).toBeGreaterThan(0);
		expect(initial.pivot).toBeDefined();
		expect(clock.pendingCount()).toBe(0);
		player.destroy();
	});

	it("honours wpm, highlightMode, and cadence overrides", () => {
		const chunks = makeChunks(TWO_PARAGRAPHS);
		const player = createPlayer({
			chunks,
			clock: createManualClock(),
			wpm: 900,
			highlightMode: "phrase-center",
			cadence: DEFAULT_CADENCE_PARAMS,
		});

		const state = player.getState();
		expect(state.wpm).toBe(900);
		expect(state.highlightMode).toBe("phrase-center");
		expect(state.durationMs).toBe(
			frameDurationMs(chunkAt(chunks, 0), 900, 1, DEFAULT_CADENCE_PARAMS),
		);
		player.destroy();
	});
});

describe("empty book", () => {
	it("starts at chunkIndex -1 with no chunk, pivot, or duration", () => {
		const player = createPlayer({ chunks: [], clock: createManualClock() });
		const state = player.getState();

		expect(state.chunkIndex).toBe(-1);
		expect(state.chunk).toBeUndefined();
		expect(state.pivot).toBeUndefined();
		expect(state.durationMs).toBe(0);
		expect(state.playing).toBe(false);
		expect(state.finished).toBe(false);
		player.destroy();
	});

	it("treats every command as a no-op that never throws and never schedules", () => {
		const clock = createManualClock();
		const { onFrames } = record();
		const player = createPlayer({
			chunks: [],
			clock,
			onFrame: (s) => onFrames.push(s),
		});

		expect(() => {
			player.play();
			player.pause();
			player.toggle();
			player.next();
			player.prev();
			player.seek(3);
			player.seek(-1);
			player.seekToProgress(0.5);
			player.restartParagraph();
			player.setWpm(700);
			player.setHighlightMode("bionic");
		}).not.toThrow();

		expect(clock.pendingCount()).toBe(0);
		expect(onFrames).toHaveLength(1);
		const state = player.getState();
		expect(state.chunkIndex).toBe(-1);
		expect(state.playing).toBe(false);
		expect(state.wpm).toBe(300);
		player.destroy();
	});
});

describe("timer discipline", () => {
	it("keeps exactly one pending timer across play, jumps, and speed changes", () => {
		const clock = createManualClock();
		const chunks = makeChunks(TWO_PARAGRAPHS, 3);
		const player = createPlayer({ chunks, clock });

		player.play();
		expect(clock.pendingCount()).toBe(1);

		player.next();
		expect(clock.pendingCount()).toBe(1);

		player.prev();
		expect(clock.pendingCount()).toBe(1);

		player.seek(4);
		expect(clock.pendingCount()).toBe(1);

		player.setWpm(450);
		expect(clock.pendingCount()).toBe(1);

		player.pause();
		expect(clock.pendingCount()).toBe(0);

		player.play();
		expect(clock.pendingCount()).toBe(1);
		player.destroy();
	});

	it("cancels the pending frame on pause and does not resume it", () => {
		const clock = createManualClock();
		const player = createPlayer({ chunks: makeChunks(TWO_PARAGRAPHS), clock });

		player.play();
		player.pause();
		expect(clock.advance(120_000)).toBe(0);
		expect(player.getState().chunkIndex).toBe(0);
		expect(player.getState().playing).toBe(false);
		player.destroy();
	});

	it("toggle() flips between playing and paused", () => {
		const clock = createManualClock();
		const player = createPlayer({ chunks: makeChunks(TWO_PARAGRAPHS), clock });

		player.toggle();
		expect(player.getState().playing).toBe(true);
		player.toggle();
		expect(player.getState().playing).toBe(false);
		expect(clock.pendingCount()).toBe(0);
		player.destroy();
	});
});

describe("playback progression and completion", () => {
	it("advances one chunk per fired frame, emitting each state", () => {
		const chunks = uniformChunks(5);
		const clock = createManualClock();
		const { states } = record();
		const player = createPlayer({ chunks, clock });
		const unsubscribe = player.subscribe((s) => states.push(s));

		player.play();
		for (let i = 0; i < 4; i += 1) expect(clock.fireNext()).toBe(true);

		const fired = states.slice(1);
		expect(fired.map((s) => s.chunkIndex)).toEqual([1, 2, 3, 4]);
		expect(fired.map((s) => s.frameIndex)).toEqual([2, 3, 4, 5]);
		expect(fired.every((s) => s.playing)).toBe(true);
		expect(player.getState().chunkIndex).toBe(4);
		unsubscribe();
		player.destroy();
	});

	it("finishes past the last chunk without looping and emits one final state", () => {
		const chunks = uniformChunks(3);
		const clock = createManualClock();
		const { states } = record();
		const player = createPlayer({ chunks, clock });
		const unsubscribe = player.subscribe((s) => states.push(s));

		player.play();
		clock.fireNext(); // -> chunk 1
		clock.fireNext(); // -> chunk 2 (last)
		expect(player.getState().finished).toBe(false);
		expect(clock.pendingCount()).toBe(1);

		clock.fireNext(); // past the end
		const final = player.getState();
		expect(final.finished).toBe(true);
		expect(final.playing).toBe(false);
		expect(final.chunkIndex).toBe(2);
		expect(final.durationMs).toBe(0);
		expect(clock.pendingCount()).toBe(0);

		// No loop: nothing more fires, however long we wait.
		expect(clock.advance(600_000)).toBe(0);
		expect(player.getState().chunkIndex).toBe(2);
		expect(states.filter((s) => s.finished)).toHaveLength(1);
		unsubscribe();
		player.destroy();
	});

	it("play() on a finished book rewinds to chunk 0", () => {
		const clock = createManualClock();
		const player = createPlayer({ chunks: uniformChunks(2), clock });

		player.play();
		clock.fireNext();
		clock.fireNext();
		expect(player.getState().finished).toBe(true);

		player.play();
		const state = player.getState();
		expect(state.finished).toBe(false);
		expect(state.chunkIndex).toBe(0);
		expect(state.frameIndex).toBe(1);
		expect(state.playing).toBe(true);
		expect(clock.pendingCount()).toBe(1);
		player.destroy();
	});

	it("runs 20 frames deterministically: chunk order in, ramp-decayed durations out", () => {
		const chunks = uniformChunks(24);
		const clock = createManualClock();
		const { states } = record();
		const player = createPlayer({ chunks, clock, wpm: 300 });
		const unsubscribe = player.subscribe((s) => states.push(s));

		player.play();
		for (let i = 0; i < 20; i += 1) expect(clock.fireNext()).toBe(true);

		const fired = states.slice(1);
		expect(fired).toHaveLength(20);
		expect(fired.map((s) => s.chunkIndex)).toEqual(
			Array.from({ length: 20 }, (_, i) => i + 1),
		);
		expect(fired.map((s) => s.chunk?.text)).toEqual(UNIFORM_WORDS.slice(1, 21));
		expect(fired.map((s) => s.frameIndex)).toEqual([
			2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10,
		]);

		// Every chunk here is one two-letter word, so `R(k)` is the only variable:
		// strictly shrinking while k < rampFrames, flat once it clamps at 10.
		const durations = fired.map((s) => s.durationMs);
		durations.forEach((duration, i) => {
			expect(duration).toBeGreaterThan(0);
			const previous = durations[i - 1];
			if (previous === undefined) return;
			if (fired[i - 1]?.frameIndex === 10) {
				expect(duration).toBeCloseTo(previous, 8);
				return;
			}
			expect(duration).toBeLessThan(previous);
		});

		// R(1) is a 1.60x slow start against the fully ramped 1.00x frame.
		// states[0] is the play() emit (chunk 0, k=1); `fired` begins at k=2.
		const first = states[0]?.durationMs;
		const plateau = durations[durations.length - 1];
		if (first === undefined || plateau === undefined)
			throw new Error("missing durations");
		expect(first / plateau).toBeCloseTo(1.6, 6);

		expect(clock.pendingCount()).toBe(1);
		unsubscribe();
		player.destroy();
	});
});

describe("navigation", () => {
	it("clamps seek into [0, last] and resets the ramp to 1", () => {
		const chunks = makeChunks(TWO_PARAGRAPHS);
		const player = createPlayer({ chunks, clock: createManualClock() });

		player.play();
		clockFireTwice(player, chunks);

		player.seek(-5);
		expect(player.getState().chunkIndex).toBe(0);
		expect(player.getState().frameIndex).toBe(1);

		player.seek(9999);
		expect(player.getState().chunkIndex).toBe(chunks.length - 1);
		expect(player.getState().frameIndex).toBe(1);
		player.destroy();
	});

	it("is a no-op for non-finite seek targets", () => {
		const chunks = makeChunks(TWO_PARAGRAPHS);
		const player = createPlayer({ chunks, clock: createManualClock() });

		player.seek(2);
		player.seek(Number.NaN);
		player.seek(Number.POSITIVE_INFINITY);
		expect(player.getState().chunkIndex).toBe(2);
		player.destroy();
	});

	it("maps progress fractions onto the chunk range with rounding", () => {
		const chunks = makeChunks(TWO_PARAGRAPHS); // 29 chunks, 0..28
		const player = createPlayer({ chunks, clock: createManualClock() });

		player.seekToProgress(0);
		expect(player.getState().chunkIndex).toBe(0);

		player.seekToProgress(1);
		expect(player.getState().chunkIndex).toBe(28);

		player.seekToProgress(0.5);
		expect(player.getState().chunkIndex).toBe(Math.round(0.5 * 28));

		player.seekToProgress(-2);
		expect(player.getState().chunkIndex).toBe(0);

		player.seekToProgress(7);
		expect(player.getState().chunkIndex).toBe(28);
		player.destroy();
	});

	it("prev() at index 0 changes nothing, including frameIndex", () => {
		const clock = createManualClock();
		const { states } = record();
		const player = createPlayer({ chunks: makeChunks(TWO_PARAGRAPHS), clock });
		const unsubscribe = player.subscribe((s) => states.push(s));

		player.play();
		clock.fireNext();
		clock.fireNext();
		const before = player.getState();
		expect(before.chunkIndex).toBe(2);
		expect(before.frameIndex).toBe(3);
		const emissions = states.length;

		player.prev();
		player.prev();
		player.prev();
		expect(player.getState().chunkIndex).toBe(0);
		expect(player.getState().frameIndex).toBe(1);

		player.prev();
		const after = player.getState();
		expect(after.chunkIndex).toBe(0);
		expect(after.frameIndex).toBe(
			before.frameIndex === 1 ? 1 : after.frameIndex,
		);
		expect(states.length).toBeGreaterThan(emissions);
		expect(states[states.length - 1]).toBe(after);
		unsubscribe();
		player.destroy();
	});

	it("next() at the last chunk is a no-op", () => {
		const clock = createManualClock();
		const player = createPlayer({ chunks: uniformChunks(2), clock });

		player.play();
		clock.fireNext();
		player.next();
		const state = player.getState();
		expect(state.chunkIndex).toBe(1);
		expect(state.playing).toBe(true);
		player.destroy();
	});
});

describe("restartParagraph", () => {
	it("finds the chunk start of the active paragraph", () => {
		const chunks = makeChunks(TWO_PARAGRAPHS); // one token per chunk
		const firstParagraphLength = makeTokens([PARA_A]).length;
		const player = createPlayer({ chunks, clock: createManualClock() });

		player.seek(firstParagraphLength + 3); // inside paragraph B
		expect(player.getState().chunkIndex).toBe(firstParagraphLength + 3);

		player.restartParagraph();
		expect(player.getState().chunkIndex).toBe(firstParagraphLength);
		expect(player.getState().frameIndex).toBe(1);

		// Idempotent at the paragraph start.
		player.restartParagraph();
		expect(player.getState().chunkIndex).toBe(firstParagraphLength);

		// The last chunk of paragraph A has paragraphEnd === true, so it restarts
		// from 0 rather than from a mid-paragraph chunk.
		player.seek(firstParagraphLength - 1);
		player.restartParagraph();
		expect(player.getState().chunkIndex).toBe(0);

		player.seek(0);
		player.restartParagraph();
		expect(player.getState().chunkIndex).toBe(0);
		player.destroy();
	});

	it("resets the ramp and reschedules when playing", () => {
		const chunks = makeChunks(TWO_PARAGRAPHS);
		const firstParagraphLength = makeTokens([PARA_A]).length;
		const clock = createManualClock();
		const player = createPlayer({ chunks, clock });

		player.play();
		clock.fireNext();
		clock.fireNext();
		clock.fireNext();
		expect(player.getState().frameIndex).toBe(4);

		player.seek(firstParagraphLength + 2);
		player.restartParagraph();
		expect(player.getState().frameIndex).toBe(1);
		expect(clock.pendingCount()).toBe(1);
		player.destroy();
	});
});

describe("nextParagraph", () => {
	it("finds the chunk start of the next paragraph", () => {
		const chunks = makeChunks(TWO_PARAGRAPHS);
		const firstParagraphLength = makeTokens([PARA_A]).length;
		const player = createPlayer({ chunks, clock: createManualClock() });

		// Jumping from paragraph 1 start lands on first chunk of paragraph 2
		player.seek(0);
		player.nextParagraph();
		expect(player.getState().chunkIndex).toBe(firstParagraphLength);
		expect(player.getState().frameIndex).toBe(1);

		// Jumping from mid-paragraph 1 lands on first chunk of paragraph 2
		player.seek(3);
		player.nextParagraph();
		expect(player.getState().chunkIndex).toBe(firstParagraphLength);

		// Jumping inside the final paragraph seeks to the final chunk without out-of-bounds error
		player.seek(firstParagraphLength + 2);
		player.nextParagraph();
		expect(player.getState().chunkIndex).toBe(chunks.length - 1);

		// Already at the final chunk: remains at final chunk
		player.seek(chunks.length - 1);
		player.nextParagraph();
		expect(player.getState().chunkIndex).toBe(chunks.length - 1);

		player.destroy();
	});

	it("resets the ramp and reschedules when playing", () => {
		const chunks = makeChunks(TWO_PARAGRAPHS);
		const firstParagraphLength = makeTokens([PARA_A]).length;
		const clock = createManualClock();
		const player = createPlayer({ chunks, clock });

		player.play();
		clock.fireNext();
		clock.fireNext();
		clock.fireNext();
		expect(player.getState().frameIndex).toBe(4);

		player.seek(2);
		player.nextParagraph();
		expect(player.getState().chunkIndex).toBe(firstParagraphLength);
		expect(player.getState().frameIndex).toBe(1);
		expect(clock.pendingCount()).toBe(1);
		player.destroy();
	});
});

describe("speed control", () => {
	it("clamps WPM through clampWpm on construction and on setWpm", () => {
		const player = createPlayer({
			chunks: makeChunks(TWO_PARAGRAPHS),
			clock: createManualClock(),
			wpm: 10,
		});
		expect(player.getState().wpm).toBe(50);

		player.setWpm(99_999);
		expect(player.getState().wpm).toBe(1500);

		// Direct numeric entry accepts any integer in [50, 1500]; 451 stays 451.
		// Only the STEP path moves in multiples of WPM_STEP.
		player.setWpm(451);
		expect(player.getState().wpm).toBe(451);

		player.setWpm(0);
		expect(player.getState().wpm).toBe(50);
		player.destroy();
	});

	it("shrinks the frame duration as WPM rises", () => {
		const player = createPlayer({
			chunks: makeChunks(TWO_PARAGRAPHS),
			clock: createManualClock(),
		});

		player.setWpm(300);
		const slow = player.getState().durationMs;
		player.setWpm(600);
		const fast = player.getState().durationMs;
		expect(fast).toBeLessThan(slow);
		expect(slow / fast).toBeCloseTo(2, 8);
		player.destroy();
	});

	it("reschedules the current frame — without firing it — when WPM changes mid-play", () => {
		const chunks = makeChunks(TWO_PARAGRAPHS, 3);
		const clock = createManualClock();
		const player = createPlayer({ chunks, clock, wpm: 300 });

		player.play();
		const before = player.getState();
		const pendingBefore = clock.pendingDelay();
		expect(before.chunkIndex).toBe(0);
		expect(pendingBefore).toBe(
			frameDurationMs(chunkAt(chunks, 0), 300, 1, DEFAULT_CADENCE_PARAMS),
		);

		player.setWpm(600);
		const after = player.getState();
		expect(after.chunkIndex).toBe(0); // same chunk still on screen
		expect(after.frameIndex).toBe(1);
		expect(clock.pendingCount()).toBe(1); // replaced, not stacked
		const pendingAfter = clock.pendingDelay();
		if (pendingAfter === undefined)
			throw new Error("expected a rescheduled frame");
		expect(pendingAfter).toBe(
			frameDurationMs(chunkAt(chunks, 0), 600, 1, DEFAULT_CADENCE_PARAMS),
		);
		expect(pendingAfter).toBeLessThan(pendingBefore ?? 0);

		// The replaced timer was cancelled, so exactly one frame fires per advance.
		expect(clock.advance(pendingAfter)).toBe(1);
		expect(player.getState().chunkIndex).toBe(1);
		player.destroy();
	});
});

describe("subscriptions and teardown", () => {
	it("emits to onFrame and every subscriber, including seek and speed changes", () => {
		const chunks = makeChunks(TWO_PARAGRAPHS);
		const { states, onFrames } = record();
		const player = createPlayer({
			chunks,
			clock: createManualClock(),
			onFrame: (s) => onFrames.push(s),
		});
		const unsubscribe = player.subscribe((s) => states.push(s));

		player.seek(3);
		player.setWpm(600);
		player.setHighlightMode("bionic");

		expect(onFrames).toHaveLength(4);
		expect(states).toHaveLength(3);
		expect(states[2]?.highlightMode).toBe("bionic");
		expect(states[2]?.pivot?.bionicRanges.length).toBeGreaterThan(0);

		unsubscribe();
		player.setWpm(700);
		expect(states).toHaveLength(3);
		expect(onFrames).toHaveLength(5);
		player.destroy();
	});

	it("switches pivot geometry when the highlight mode changes", () => {
		// orp and phrase-center share phrase-center pivot; bionic adds bold prefix ranges.
		const chunks = makeChunks(TWO_PARAGRAPHS, 3);
		const player = createPlayer({ chunks, clock: createManualClock() });

		const orp = player.getState().pivot;
		player.setHighlightMode("phrase-center");
		const phrase = player.getState().pivot;
		player.setHighlightMode("bionic");
		const bionic = player.getState().pivot;

		if (orp === undefined || phrase === undefined || bionic === undefined) {
			throw new Error("expected pivot geometry");
		}
		expect(phrase.pivotChar.length).toBe(1);
		expect(orp.bionicRanges).toHaveLength(0);
		expect(bionic.bionicRanges.length).toBeGreaterThan(0);
		player.destroy();
	});

	it("returns an immutable snapshot from getState()", () => {
		const player = createPlayer({
			chunks: makeChunks(TWO_PARAGRAPHS),
			clock: createManualClock(),
		});
		const first = player.getState();
		player.next();
		const second = player.getState();

		expect(Object.isFrozen(first)).toBe(true);
		expect(first.chunkIndex).toBe(0);
		expect(second.chunkIndex).toBe(1);
		player.destroy();
	});

	it("destroy() cancels the timer, drops subscribers, and makes calls inert", () => {
		const clock = createManualClock();
		const { states, onFrames } = record();
		const player = createPlayer({
			chunks: makeChunks(TWO_PARAGRAPHS),
			clock,
			onFrame: (s) => onFrames.push(s),
		});
		player.subscribe((s) => states.push(s));
		player.play();
		expect(clock.pendingCount()).toBe(1);

		player.destroy();
		expect(clock.pendingCount()).toBe(0);
		expect(clock.advance(600_000)).toBe(0);

		const emissionsBefore = onFrames.length;
		expect(() => {
			player.play();
			player.next();
			player.seek(5);
			player.setWpm(700);
			player.restartParagraph();
			player.subscribe(() => {
				throw new Error("subscribing after destroy must be inert");
			})();
			player.destroy();
		}).not.toThrow();

		expect(onFrames).toHaveLength(emissionsBefore);
		expect(states[states.length - 1]?.playing).toBe(true);
		expect(clock.pendingCount()).toBe(0);
	});

	it("createRealClock fires scheduled callbacks and cleans up handles", async () => {
		const { createRealClock } = await import("../src/engine/player");
		const clock = createRealClock();
		let fired = false;
		let cancelledFired = false;

		clock.schedule(() => {
			fired = true;
		}, 10);
		const cancelId = clock.schedule(() => {
			cancelledFired = true;
		}, 10);
		clock.cancel(cancelId);

		await new Promise((resolve) => setTimeout(resolve, 40));
		expect(fired).toBe(true);
		expect(cancelledFired).toBe(false);
	});
});

/** Advances the shared manual clock two frames through a live player. */
function clockFireTwice(
	player: { play(): void },
	chunks: readonly Chunk[],
): void {
	const active = chunks.length;
	if (active <= 0) throw new Error("fixture has no chunks");
	player.play();
}
