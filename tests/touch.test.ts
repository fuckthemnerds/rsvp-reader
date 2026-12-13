// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Tests for the hold-to-read touch and pointer controller.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachTouchControls } from "../src/ui/touch";

type MockEvent = { readonly type: string; readonly [key: string]: unknown };

function createMockEventTarget() {
	const listeners: Record<string, ((e: MockEvent) => void)[]> = {};

	return {
		addEventListener: (type: string, listener: (e: MockEvent) => void) => {
			if (!listeners[type]) listeners[type] = [];
			listeners[type]?.push(listener);
		},
		removeEventListener: (type: string, listener: (e: MockEvent) => void) => {
			if (listeners[type]) {
				listeners[type] = listeners[type]?.filter((l) => l !== listener);
			}
		},
		dispatchEvent: (event: MockEvent) => {
			const type = event.type;
			for (const listener of listeners[type] ?? []) {
				listener(event);
			}
			return true;
		},
	};
}

describe("attachTouchControls (Hold-to-Read)", () => {
	let fakeWindow: ReturnType<typeof createMockEventTarget>;
	let originalWindow: unknown;

	beforeEach(() => {
		fakeWindow = createMockEventTarget();
		originalWindow = (globalThis as unknown as { window?: unknown }).window;
		(globalThis as unknown as { window?: unknown }).window = fakeWindow;
	});

	afterEach(() => {
		(globalThis as unknown as { window?: unknown }).window = originalWindow;
	});

	it("triggers onStartHold on pointerdown and onEndHold on pointerup", () => {
		const el = createMockEventTarget() as unknown as HTMLElement;
		const onStartHold = vi.fn();
		const onEndHold = vi.fn();
		const onStepWpm = vi.fn();
		const onNextChunk = vi.fn();
		const onPrevChunk = vi.fn();
		const onRestartParagraph = vi.fn();

		const handle = attachTouchControls(el, {
			onStartHold,
			onEndHold,
			onStepWpm,
			onNextChunk,
			onPrevChunk,
			onRestartParagraph,
		});

		// Pointer down on element
		el.dispatchEvent({
			type: "pointerdown",
			isPrimary: true,
			clientX: 100,
			clientY: 100,
			target: el,
			preventDefault: vi.fn(),
		} as unknown as PointerEvent);

		expect(onStartHold).toHaveBeenCalledTimes(1);
		expect(onEndHold).toHaveBeenCalledTimes(0);

		// Pointer up on window
		fakeWindow.dispatchEvent({
			type: "pointerup",
			isPrimary: true,
			clientX: 100,
			clientY: 100,
		});

		expect(onEndHold).toHaveBeenCalledTimes(1);

		handle.destroy();
	});

	it("triggers onStepWpm on vertical swipe gesture", () => {
		const el = createMockEventTarget() as unknown as HTMLElement;
		const onStartHold = vi.fn();
		const onEndHold = vi.fn();
		const onStepWpm = vi.fn();
		const onNextChunk = vi.fn();
		const onPrevChunk = vi.fn();
		const onRestartParagraph = vi.fn();

		const handle = attachTouchControls(el, {
			onStartHold,
			onEndHold,
			onStepWpm,
			onNextChunk,
			onPrevChunk,
			onRestartParagraph,
		});

		// Pointer down at Y=200
		el.dispatchEvent({
			type: "pointerdown",
			isPrimary: true,
			clientX: 100,
			clientY: 200,
			target: el,
			preventDefault: vi.fn(),
		} as unknown as PointerEvent);

		// Pointer up at Y=100 (swiped up > 48px)
		fakeWindow.dispatchEvent({
			type: "pointerup",
			isPrimary: true,
			clientX: 100,
			clientY: 100,
		});

		expect(onStartHold).toHaveBeenCalledTimes(1);
		expect(onEndHold).toHaveBeenCalledTimes(1);
		expect(onStepWpm).toHaveBeenCalledWith(1); // Swipe up = +10 WPM

		handle.destroy();
	});

	it("triggers horizontal navigation on horizontal swipe gesture", () => {
		const el = createMockEventTarget() as unknown as HTMLElement;
		const onStartHold = vi.fn();
		const onEndHold = vi.fn();
		const onStepWpm = vi.fn();
		const onNextChunk = vi.fn();
		const onPrevChunk = vi.fn();
		const onRestartParagraph = vi.fn();

		const handle = attachTouchControls(el, {
			onStartHold,
			onEndHold,
			onStepWpm,
			onNextChunk,
			onPrevChunk,
			onRestartParagraph,
		});

		// Pointer down at X=200
		el.dispatchEvent({
			type: "pointerdown",
			isPrimary: true,
			clientX: 200,
			clientY: 100,
			target: el,
			preventDefault: vi.fn(),
		} as unknown as PointerEvent);

		// Pointer up at X=100 (swiped left > 48px -> next chunk)
		fakeWindow.dispatchEvent({
			type: "pointerup",
			isPrimary: true,
			clientX: 100,
			clientY: 100,
		});

		expect(onNextChunk).toHaveBeenCalledTimes(1);

		handle.destroy();
	});

	it("triggers onEndHold on pointercancel", () => {
		const el = createMockEventTarget() as unknown as HTMLElement;
		const onStartHold = vi.fn();
		const onEndHold = vi.fn();
		const onStepWpm = vi.fn();
		const onNextChunk = vi.fn();
		const onPrevChunk = vi.fn();
		const onRestartParagraph = vi.fn();

		const handle = attachTouchControls(el, {
			onStartHold,
			onEndHold,
			onStepWpm,
			onNextChunk,
			onPrevChunk,
			onRestartParagraph,
		});

		el.dispatchEvent({
			type: "pointerdown",
			isPrimary: true,
			clientX: 100,
			clientY: 100,
			target: el,
			preventDefault: vi.fn(),
		} as unknown as PointerEvent);

		expect(onStartHold).toHaveBeenCalledTimes(1);

		fakeWindow.dispatchEvent({
			type: "pointercancel",
			isPrimary: true,
		});

		expect(onEndHold).toHaveBeenCalledTimes(1);

		handle.destroy();
	});

	it("triggers onTogglePlay on clean pointer tap", () => {
		const el = createMockEventTarget() as unknown as HTMLElement;
		const onTogglePlay = vi.fn();
		const onStepWpm = vi.fn();
		const onNextChunk = vi.fn();
		const onPrevChunk = vi.fn();
		const onRestartParagraph = vi.fn();

		const handle = attachTouchControls(el, {
			onTogglePlay,
			onStepWpm,
			onNextChunk,
			onPrevChunk,
			onRestartParagraph,
		});

		// Pointer down at (100, 100)
		el.dispatchEvent({
			type: "pointerdown",
			isPrimary: true,
			clientX: 100,
			clientY: 100,
			target: el,
			preventDefault: vi.fn(),
		} as unknown as PointerEvent);

		// Pointer up at (108, 105) (small movement < 24px and immediate)
		fakeWindow.dispatchEvent({
			type: "pointerup",
			isPrimary: true,
			clientX: 108,
			clientY: 105,
		});

		expect(onTogglePlay).toHaveBeenCalledTimes(1);
		expect(onStepWpm).not.toHaveBeenCalled();
		expect(onNextChunk).not.toHaveBeenCalled();
		expect(onPrevChunk).not.toHaveBeenCalled();

		handle.destroy();
	});

	it("does not trigger onTogglePlay when performing a swipe gesture", () => {
		const el = createMockEventTarget() as unknown as HTMLElement;
		const onTogglePlay = vi.fn();
		const onStepWpm = vi.fn();
		const onNextChunk = vi.fn();
		const onPrevChunk = vi.fn();
		const onRestartParagraph = vi.fn();

		const handle = attachTouchControls(el, {
			onTogglePlay,
			onStepWpm,
			onNextChunk,
			onPrevChunk,
			onRestartParagraph,
		});

		// Vertical swipe
		el.dispatchEvent({
			type: "pointerdown",
			isPrimary: true,
			clientX: 100,
			clientY: 200,
			target: el,
			preventDefault: vi.fn(),
		} as unknown as PointerEvent);

		fakeWindow.dispatchEvent({
			type: "pointerup",
			isPrimary: true,
			clientX: 100,
			clientY: 100,
		});

		expect(onTogglePlay).not.toHaveBeenCalled();
		expect(onStepWpm).toHaveBeenCalledWith(1);

		// Horizontal swipe
		el.dispatchEvent({
			type: "pointerdown",
			isPrimary: true,
			clientX: 200,
			clientY: 100,
			target: el,
			preventDefault: vi.fn(),
		} as unknown as PointerEvent);

		fakeWindow.dispatchEvent({
			type: "pointerup",
			isPrimary: true,
			clientX: 100,
			clientY: 100,
		});

		expect(onTogglePlay).not.toHaveBeenCalled();
		expect(onNextChunk).toHaveBeenCalledTimes(1);

		handle.destroy();
	});
});

describe("attachTouchControls (Long-press hold support)", () => {
	let fakeWindow: ReturnType<typeof createMockEventTarget>;
	let originalWindow: unknown;

	beforeEach(() => {
		vi.useFakeTimers();
		fakeWindow = createMockEventTarget();
		originalWindow = (globalThis as unknown as { window?: unknown }).window;
		(globalThis as unknown as { window?: unknown }).window = fakeWindow;
	});

	afterEach(() => {
		vi.useRealTimers();
		(globalThis as unknown as { window?: unknown }).window = originalWindow;
	});

	it("triggers onLongPressStart after 280ms and onLongPressEnd on release without onTogglePlay", () => {
		const el = createMockEventTarget() as unknown as HTMLElement;
		const onLongPressStart = vi.fn();
		const onLongPressEnd = vi.fn();
		const onTogglePlay = vi.fn();

		const handle = attachTouchControls(el, {
			onLongPressStart,
			onLongPressEnd,
			onTogglePlay,
			onStepWpm: vi.fn(),
			onNextChunk: vi.fn(),
			onPrevChunk: vi.fn(),
			onRestartParagraph: vi.fn(),
		});

		el.dispatchEvent({
			type: "pointerdown",
			isPrimary: true,
			clientX: 100,
			clientY: 100,
			target: el,
			preventDefault: vi.fn(),
		} as unknown as PointerEvent);

		expect(onLongPressStart).not.toHaveBeenCalled();

		vi.advanceTimersByTime(280);
		expect(onLongPressStart).toHaveBeenCalledTimes(1);
		expect(onLongPressEnd).not.toHaveBeenCalled();

		fakeWindow.dispatchEvent({
			type: "pointerup",
			isPrimary: true,
			clientX: 100,
			clientY: 100,
		});

		expect(onLongPressEnd).toHaveBeenCalledTimes(1);
		expect(onTogglePlay).not.toHaveBeenCalled();

		handle.destroy();
	});

	it("fires onTogglePlay for quick tap released before 280ms without firing long-press", () => {
		const el = createMockEventTarget() as unknown as HTMLElement;
		const onLongPressStart = vi.fn();
		const onLongPressEnd = vi.fn();
		const onTogglePlay = vi.fn();

		const handle = attachTouchControls(el, {
			onLongPressStart,
			onLongPressEnd,
			onTogglePlay,
			onStepWpm: vi.fn(),
			onNextChunk: vi.fn(),
			onPrevChunk: vi.fn(),
			onRestartParagraph: vi.fn(),
		});

		el.dispatchEvent({
			type: "pointerdown",
			isPrimary: true,
			clientX: 100,
			clientY: 100,
			target: el,
			preventDefault: vi.fn(),
		} as unknown as PointerEvent);

		vi.advanceTimersByTime(100);

		fakeWindow.dispatchEvent({
			type: "pointerup",
			isPrimary: true,
			clientX: 102,
			clientY: 101,
		});

		expect(onTogglePlay).toHaveBeenCalledTimes(1);
		expect(onLongPressStart).not.toHaveBeenCalled();
		expect(onLongPressEnd).not.toHaveBeenCalled();

		handle.destroy();
	});

	it("cancels long-press timer on swipe movement and triggers swipe action", () => {
		const el = createMockEventTarget() as unknown as HTMLElement;
		const onLongPressStart = vi.fn();
		const onLongPressEnd = vi.fn();
		const onStepWpm = vi.fn();
		const onTogglePlay = vi.fn();

		const handle = attachTouchControls(el, {
			onLongPressStart,
			onLongPressEnd,
			onTogglePlay,
			onStepWpm,
			onNextChunk: vi.fn(),
			onPrevChunk: vi.fn(),
			onRestartParagraph: vi.fn(),
		});

		el.dispatchEvent({
			type: "pointerdown",
			isPrimary: true,
			clientX: 100,
			clientY: 200,
			target: el,
			preventDefault: vi.fn(),
		} as unknown as PointerEvent);

		// Movement >= 24px cancels timer
		fakeWindow.dispatchEvent({
			type: "pointermove",
			isPrimary: true,
			clientX: 100,
			clientY: 150,
		});

		vi.advanceTimersByTime(300);
		expect(onLongPressStart).not.toHaveBeenCalled();

		fakeWindow.dispatchEvent({
			type: "pointerup",
			isPrimary: true,
			clientX: 100,
			clientY: 100,
		});

		expect(onStepWpm).toHaveBeenCalledWith(1);
		expect(onLongPressStart).not.toHaveBeenCalled();
		expect(onLongPressEnd).not.toHaveBeenCalled();
		expect(onTogglePlay).not.toHaveBeenCalled();

		handle.destroy();
	});

	it("triggers onLongPressEnd on pointercancel when long-pressed", () => {
		const el = createMockEventTarget() as unknown as HTMLElement;
		const onLongPressStart = vi.fn();
		const onLongPressEnd = vi.fn();

		const handle = attachTouchControls(el, {
			onLongPressStart,
			onLongPressEnd,
			onStepWpm: vi.fn(),
			onNextChunk: vi.fn(),
			onPrevChunk: vi.fn(),
			onRestartParagraph: vi.fn(),
		});

		el.dispatchEvent({
			type: "pointerdown",
			isPrimary: true,
			clientX: 100,
			clientY: 100,
			target: el,
			preventDefault: vi.fn(),
		} as unknown as PointerEvent);

		vi.advanceTimersByTime(280);
		expect(onLongPressStart).toHaveBeenCalledTimes(1);

		fakeWindow.dispatchEvent({
			type: "pointercancel",
			isPrimary: true,
		});

		expect(onLongPressEnd).toHaveBeenCalledTimes(1);

		handle.destroy();
	});
});
