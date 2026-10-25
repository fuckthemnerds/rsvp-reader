import { describe, expect, it } from 'vitest';

import {
  DEFAULT_WPM,
  WPM_MAX,
  WPM_MIN,
  WPM_STEP,
  clampWpm,
  isValidWpm,
  setWpm,
  stepWpm,
} from '../src/engine/wpm';

describe('wpm constants', () => {
  it('pins the locked values', () => {
    expect(WPM_MIN).toBe(50);
    expect(WPM_MAX).toBe(1500);
    expect(WPM_STEP).toBe(10);
    expect(DEFAULT_WPM).toBe(300);
  });

  it('keeps the default inside the accepted range', () => {
    expect(DEFAULT_WPM).toBeGreaterThanOrEqual(WPM_MIN);
    expect(DEFAULT_WPM).toBeLessThanOrEqual(WPM_MAX);
  });
});

describe('stepWpm — exactly 10 WPM per event', () => {
  it('steps up by 10', () => {
    expect(stepWpm(300, 1)).toBe(310);
  });

  it('steps down by 10', () => {
    expect(stepWpm(300, -1)).toBe(290);
  });

  it('composes over repeated steps', () => {
    let wpm = 300;
    for (let i = 0; i < 10; i += 1) wpm = stepWpm(wpm, 1);
    expect(wpm).toBe(400);

    for (let i = 0; i < 10; i += 1) wpm = stepWpm(wpm, -1);
    expect(wpm).toBe(300);
  });

  it('clamps when stepping down from 55', () => {
    expect(stepWpm(55, -1)).toBe(50);
  });

  it('clamps when stepping up from 1495', () => {
    expect(stepWpm(1495, 1)).toBe(1500);
  });

  it('stays at 1500 when stepping up from the ceiling', () => {
    expect(stepWpm(1500, 1)).toBe(1500);
    expect(stepWpm(WPM_MAX, 1)).toBe(WPM_MAX);
  });

  it('stays at 50 when stepping down from the floor', () => {
    expect(stepWpm(50, -1)).toBe(50);
    expect(stepWpm(WPM_MIN, -1)).toBe(WPM_MIN);
  });

  it('equals clampWpm of the raw shift for many values', () => {
    const samples = [50, 55, 90, 95, 100, 300, 305, 640, 995, 1495, 1500];
    for (const value of samples) {
      expect(stepWpm(value, 1)).toBe(clampWpm(value + WPM_STEP));
      expect(stepWpm(value, -1)).toBe(clampWpm(value - WPM_STEP));
    }
  });
});

describe('setWpm / clampWpm — direct numeric path', () => {
  it('accepts in-range integers exactly', () => {
    expect(setWpm(335)).toBe(335);
    expect(setWpm(650)).toBe(650);
    expect(setWpm(50)).toBe(50);
    expect(setWpm(1500)).toBe(1500);
    expect(setWpm(300)).toBe(300);
  });

  it('clamps out-of-range values', () => {
    expect(setWpm(49)).toBe(50);
    expect(setWpm(1501)).toBe(1500);
    expect(setWpm(0)).toBe(50);
    expect(setWpm(-10)).toBe(50);
  });

  it('rounds fractions', () => {
    expect(setWpm(335.4)).toBe(335);
    expect(setWpm(335.6)).toBe(336);
    expect(clampWpm(335.4)).toBe(335);
    expect(clampWpm(335.6)).toBe(336);
  });

  it('agrees with clampWpm on the same inputs', () => {
    const samples = [-5, 0, 49, 50, 335, 335.5, 1499.7, 1500, 1501, 99999];
    for (const value of samples) {
      expect(setWpm(value)).toBe(clampWpm(value));
    }
  });
});

describe('isValidWpm', () => {
  it('accepts finite integers in range', () => {
    expect(isValidWpm(50)).toBe(true);
    expect(isValidWpm(300)).toBe(true);
    expect(isValidWpm(1500)).toBe(true);
    expect(isValidWpm(335)).toBe(true);
  });

  it('rejects out-of-range, non-integer, and non-finite values', () => {
    expect(isValidWpm(49)).toBe(false);
    expect(isValidWpm(1501)).toBe(false);
    expect(isValidWpm(0)).toBe(false);
    expect(isValidWpm(-1)).toBe(false);
    expect(isValidWpm(Number.NaN)).toBe(false);
    expect(isValidWpm(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isValidWpm(335.5)).toBe(false);
  });
});

describe('error cases', () => {
  it('throws RangeError on non-finite input', () => {
    expect(() => clampWpm(Number.NaN)).toThrow(RangeError);
    expect(() => clampWpm(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => clampWpm(Number.NEGATIVE_INFINITY)).toThrow(RangeError);
    expect(() => setWpm(Number.NaN)).toThrow(RangeError);
    expect(() => stepWpm(Number.NaN, 1)).toThrow(RangeError);
  });

  it('throws RangeError on a bad step direction', () => {
    const badDirections = [0, 2, -2, 1.5, Number.NaN];
    for (const direction of badDirections) {
      expect(() => stepWpm(300, direction as 1 | -1)).toThrow(RangeError);
    }
  });
});

describe('sequences', () => {
  it('walks 305 -> 295 -> 285', () => {
    let wpm = 305;
    wpm = stepWpm(wpm, -1);
    expect(wpm).toBe(295);
    wpm = stepWpm(wpm, -1);
    expect(wpm).toBe(285);
  });

  it('runs 50 -> 1500 in 10-WPM steps landing exactly on the ceiling', () => {
    let wpm = WPM_MIN;
    let steps = 0;
    while (wpm < WPM_MAX) {
      wpm = stepWpm(wpm, 1);
      steps += 1;
    }
    expect(steps).toBe((WPM_MAX - WPM_MIN) / WPM_STEP);
    expect(wpm).toBe(1500);
  });

  it('runs 1500 -> 50 in 10-WPM steps landing exactly on the floor', () => {
    let wpm = WPM_MAX;
    while (wpm > WPM_MIN) {
      wpm = stepWpm(wpm, -1);
    }
    expect(wpm).toBe(50);
  });
});
