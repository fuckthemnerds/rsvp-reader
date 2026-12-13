// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * WPM speed controller — pure functions over numbers only.
 *
 * Locked product decision #5: three input paths, all landing on the same range.
 *
 * 1. Step path — `+`/`-` buttons, `Up`/`Down` arrow keys, mouse wheel. EXACTLY
 *    {@link WPM_STEP} (10) WPM per event. Identical on Linux Wayland and the
 *    laptop browser.
 * 2. Direct numeric path — tapping/clicking the WPM readout opens a numeric box
 *    (Android badge tap, browser readout click) that accepts any integer in
 *    `[50, 1500]`.
 * 3. Configurable default — the "Default Starting WPM" setting, initialised to
 *    {@link DEFAULT_WPM} (300).
 *
 * Vertical Android swipes ride the step path; every platform shares the same
 * 10-WPM step size and the same 50–1500 range.
 *
 * WPM is a SPEED. The renderer needs a frame DURATION in milliseconds; that
 * conversion, `(wpm / 60000) * n_chunk`, lives in `src/engine/cadence.ts` and is
 * deliberately NOT duplicated here (nor is that module imported — it also owns
 * the R(k) ramp and the punctuation/paragraph pause terms).
 *
 * No module state lives here: the engine is pure, the current speed belongs to
 * the future controller.
 */

/** Lowest accepted speed, WPM. */
export const WPM_MIN = 50;

/** Highest accepted speed, WPM. */
export const WPM_MAX = 1500;

/** Exact increment applied by one step event. */
export const WPM_STEP = 10;

/** "Default Starting WPM" setting value, out of the box. */
export const DEFAULT_WPM = 300;

/**
 * Round then clamp a candidate speed into `[WPM_MIN, WPM_MAX]`.
 *
 * Non-finite input throws instead of falling back to a default: a `NaN` here
 * means the numeric input path is broken, and silently substituting 300 would
 * hide that bug.
 *
 * @param value Candidate speed; fractions are rounded to the nearest integer.
 * @returns The rounded speed clamped into the accepted range.
 * @throws {RangeError} If `value` is `NaN`, `Infinity`, or `-Infinity`.
 */
export function clampWpm(value: number): number {
	if (!Number.isFinite(value)) {
		throw new RangeError(
			`clampWpm: expected a finite WPM, received ${String(value)}`,
		);
	}
	return Math.min(WPM_MAX, Math.max(WPM_MIN, Math.round(value)));
}

/**
 * Apply one step event from a speed control.
 *
 * Adds or subtracts EXACTLY {@link WPM_STEP} then clamps, so a step off either
 * limit is a no-op rather than an overshoot: `stepWpm(1500, 1) === 1500`.
 *
 * @param current Speed the step is applied to.
 * @param direction `1` to speed up, `-1` to slow down.
 * @returns The stepped speed, clamped into `[WPM_MIN, WPM_MAX]`.
 * @throws {RangeError} If `direction` is anything other than `1` or `-1`, or if
 * `current` is not finite.
 */
export function stepWpm(current: number, direction: 1 | -1): number {
	if (direction !== 1 && direction !== -1) {
		throw new RangeError(
			`stepWpm: direction must be 1 or -1, received ${String(direction)}`,
		);
	}
	return clampWpm(current + direction * WPM_STEP);
}

/**
 * Direct numeric-entry path: adopt a speed the user typed into the WPM box.
 *
 * Same rounding and clamping as {@link clampWpm}, but a genuinely separate
 * export because the two call sites are different: a typed `335` versus a wheel
 * tick. `stepWpm` composes from a current value; `setWpm` replaces it.
 *
 * @param value Speed typed by the user.
 * @returns The rounded speed clamped into `[WPM_MIN, WPM_MAX]`.
 * @throws {RangeError} If `value` is not finite.
 */
export function setWpm(value: number): number {
	return clampWpm(value);
}

/**
 * Test whether typed input may be accepted as-is.
 *
 * Strict: a finite INTEGER inside `[WPM_MIN, WPM_MAX]`. No rounding and no
 * clamping — `335.5` is a bad entry, whereas `setWpm(335.5)` would quietly
 * become `336`.
 *
 * @param value Candidate speed from an input field.
 * @returns True when the value is acceptable without modification.
 */
export function isValidWpm(value: number): boolean {
	return Number.isInteger(value) && value >= WPM_MIN && value <= WPM_MAX;
}
