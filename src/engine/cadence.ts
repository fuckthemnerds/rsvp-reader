// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Cadence controller — pure timing math for the RSVP playback loop.
 *
 * This module computes *how long* a frame should stay on screen. It never
 * schedules anything: no `setTimeout`, no `requestAnimationFrame`, no loop.
 * The playback controller owns timing and owns the decision to reset the
 * startup ramp to frame 1 after every pause; that reset is deliberately not
 * modelled here, because a pure function cannot observe pauses.
 *
 * The locked model:
 *
 * ```
 * T_base  = (60000 / W) * n_chunk                                  // ms
 * T_frame = T_base * R(k) * (1 + alpha*max(0, L_avg - 6) + beta_punct + gamma_para)
 * ```
 *
 * Read `T_base` as "milliseconds per word at W words per minute, times how many
 * words the chunk holds": one minute is 60000 ms and holds W words, so each word
 * gets `60000 / W` ms and the chunk gets that times `n_chunk`. `W` is in the
 * denominator because it is a *rate* — more words per minute must mean fewer
 * milliseconds on screen.
 *
 * Every weight below is a perceptual decision, not a fudge factor. They are
 * documented so nobody "simplifies" them away:
 *
 * - `alpha` (long word) — multi-syllable and technical terms need extra
 *   milliseconds for the visual cortex to decode them; a fixed per-word
 *   interval makes long words flash past unreadably fast.
 * - `betaClause` — the reader needs a micro-pause to register the clause
 *   boundary and start building the next phrase.
 * - `betaSentence` — working memory needs a consolidation pause to commit the
 *   finished idea before the next one starts.
 * - `gammaParagraph` — simulates a natural breath at the paragraph break and
 *   pairs with the optional auto-pause every N sentences.
 * - `rampStart`/`rampEnd` — playback restarts 37% slower after every pause and
 *   accelerates smoothly, which stops the reader from being thrown straight
 *   back into full speed mid-thought.
 *
 * All pauses stack *additively inside the parentheses*; they are not
 * multiplicative.
 */

import type { Chunk, PunctuationKind, Token } from "./types";

/**
 * Tunable weights of the cadence model. All values are dimensionless except
 * none — they all multiply a millisecond duration.
 */
export interface CadenceParams {
	/**
	 * Extra decode time per character beyond `LONG_WORD_THRESHOLD` average
	 * chunk characters. Default `0.08`.
	 */
	readonly alpha: number;
	/**
	 * Clause pause for chunks whose last token ends with `,` `;` or `—`.
	 * Default `0.5` (1.5x).
	 */
	readonly betaClause: number;
	/**
	 * Sentence pause for chunks whose last token ends with `.` `!` or `?`.
	 * Default `1.1` (2.1x).
	 */
	readonly betaSentence: number;
	/**
	 * Paragraph breath for chunks whose last token is a paragraph end.
	 * Default `1.5` (2.5x).
	 */
	readonly gammaParagraph: number;
	/**
	 * Multiplier for the first frame after a pause. Default `1.6`.
	 */
	readonly rampStart: number;
	/**
	 * Multiplier the ramp has decayed to by frame `rampFrames`. Default `1`
	 * (i.e. full speed).
	 */
	readonly rampEnd: number;
	/**
	 * Number of ramp frames, 1-based. Default `10`.
	 */
	readonly rampFrames: number;
}

/**
 * Locked default weights. Frozen so no caller can mutate the shared engine
 * constants at runtime.
 */
export const DEFAULT_CADENCE_PARAMS: CadenceParams = Object.freeze({
	alpha: 0.08,
	betaClause: 0.5,
	betaSentence: 1.1,
	gammaParagraph: 1.5,
	rampStart: 1.6,
	rampEnd: 1,
	rampFrames: 10,
});

/** Average chunk length, in characters, at which no long-word penalty applies. */
const LONG_WORD_THRESHOLD = 6;

/** Words per minute → milliseconds per word. */
const MS_PER_MINUTE = 60_000;

/**
 * Reads the punctuation pause weight for a trailing punctuation class.
 *
 * @param kind - Trailing punctuation of the chunk's last token.
 * @param params - Weight set in use.
 * @returns `betaClause`, `betaSentence`, or `0` for `'none'`.
 */
function punctuationWeight(
	kind: PunctuationKind,
	params: CadenceParams,
): number {
	switch (kind) {
		case "clause":
			return params.betaClause;
		case "sentence":
			return params.betaSentence;
		case "none":
			return 0;
	}
}

/**
 * Milliseconds a chunk would take at steady full speed, before any ramp and
 * before any pause weight.
 *
 * `T_base = (60000 / wpm) * wordCount`: the frame is milliseconds *per word*, so
 * WPM divides. Multiplying by `wpm` would invert the dimension and make raising
 * the speed slow the reader down instead of speeding them up.
 *
 * @param wpm - Reading speed in words per minute; must be finite and `> 0`.
 * @param wordCount - Words in the chunk; `0` yields `0`.
 * @param params - Accepted for call-site symmetry with {@link frameDurationMs}.
 *   `T_base` depends on no weight, so it is not read here.
 * @returns `(60000 / wpm) * wordCount` in milliseconds — 200 ms for one word at
 *   300 WPM, 40 ms for one word at 1500 WPM.
 * @throws RangeError If `wpm` is not finite or `<= 0`, or `wordCount` is not
 *   finite or negative.
 */
export function baseDurationMs(
	wpm: number,
	wordCount: number,
	params: CadenceParams = DEFAULT_CADENCE_PARAMS,
): number {
	void params;
	if (!Number.isFinite(wpm) || wpm <= 0) {
		throw new RangeError(
			`baseDurationMs: wpm must be a finite number > 0, received ${String(wpm)}`,
		);
	}
	if (!Number.isFinite(wordCount) || wordCount < 0) {
		throw new RangeError(
			`baseDurationMs: wordCount must be a finite number >= 0, received ${String(wordCount)}`,
		);
	}
	if (wordCount === 0) return 0;
	// T_base is milliseconds PER FRAME, so WPM must divide: one minute is
	// 60000 ms and holds `wpm` words. Multiplying here inverts the dimension and
	// makes the reader slower the faster you set it.
	return (MS_PER_MINUTE / wpm) * wordCount;
}

/**
 * Startup ramp multiplier `R(k)` for a 1-based frame counter.
 *
 * Linear from `rampStart` at frame 1 to `rampEnd` at frame `rampFrames`.
 * Frames below 1 clamp to `rampStart`; frames beyond `rampFrames` clamp to
 * `rampEnd`.
 *
 * @param frame - 1-based frame index since the last pause.
 * @param params - Weight set in use.
 * @returns The ramp multiplier for that frame.
 * @throws RangeError If `frame` is not a finite integer.
 */
export function rampFactor(
	frame: number,
	params: CadenceParams = DEFAULT_CADENCE_PARAMS,
): number {
	const { rampStart, rampEnd, rampFrames } = params;
	if (!Number.isFinite(frame) || !Number.isInteger(frame)) {
		throw new RangeError(
			`rampFactor: frame must be a finite integer, received ${String(frame)}`,
		);
	}
	if (frame < 1) return rampStart;
	if (frame > rampFrames) return rampEnd;
	// Normalised progress first, so frame 1 gives exactly `rampStart` and frame
	// `rampFrames` exactly `rampEnd` with no accumulated float drift.
	const progress = (frame - 1) / (rampFrames - 1);
	return rampStart + (rampEnd - rampStart) * progress;
}

/**
 * Mean character length of a token list, used for the long-word penalty.
 *
 * @param tokens - Tokens of the chunk being timed.
 * @returns Arithmetic mean of `token.charLength`, or `0` for an empty list.
 */
export function averageCharLength(tokens: readonly Token[]): number {
	if (tokens.length === 0) return 0;
	let total = 0;
	for (const t of tokens) total += t.charLength;
	return total / tokens.length;
}

/**
 * Milliseconds the given chunk should stay on screen.
 *
 * `T_frame = T_base * R(frame) * (1 + alpha*max(0, L_avg - 6) + beta_punct + gamma_para)`
 *
 * `beta_punct` and `gamma_para` are read from the chunk's **last** token, since
 * that is the token that carries the trailing punctuation and the paragraph
 * boundary. They stack additively inside the parentheses.
 *
 * @param chunk - Chunk to time.
 * @param wpm - Reading speed in words per minute; must be finite and `> 0`.
 * @param frame - 1-based frame index since the last pause.
 * @param params - Weight set in use.
 * @returns Frame duration in milliseconds.
 * @throws RangeError If the chunk has no tokens (an invariant violation, not
 *   a zero-length frame), or if `wpm` / `frame` are invalid.
 */
export function frameDurationMs(
	chunk: Chunk,
	wpm: number,
	frame: number,
	params: CadenceParams = DEFAULT_CADENCE_PARAMS,
): number {
	const tokens = chunk.tokens;
	if (tokens.length === 0) {
		throw new RangeError(
			"frameDurationMs: chunk must contain at least one token",
		);
	}
	const last = tokens[tokens.length - 1];
	if (last === undefined) {
		throw new RangeError("frameDurationMs: chunk is missing its final token");
	}

	const longWord =
		params.alpha * Math.max(0, averageCharLength(tokens) - LONG_WORD_THRESHOLD);
	const betaPunct = punctuationWeight(last.punctuation, params);
	const gammaPara = last.paragraphEnd ? params.gammaParagraph : 0;
	const multiplier = 1 + longWord + betaPunct + gammaPara;

	const tBase = baseDurationMs(wpm, chunk.wordCount, params);
	return tBase * rampFactor(frame, params) * multiplier;
}
