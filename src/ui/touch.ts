// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Touch and pointer gesture controller for RSVP reader.
 *
 * Implements the hold-to-read interaction model:
 * - Press down (screen / touch / pointer): start reading immediately
 * - Release (lift finger / release button): pause reading immediately
 * - Swipe up/down: WPM ±10
 * - Swipe left/right: scrub prev/next chunk
 * - Wheel: WPM ±10
 */

export interface TouchControllerOptions {
	readonly onStartHold?: () => void;
	readonly onEndHold?: () => void;
	readonly onLongPressStart?: () => void;
	readonly onLongPressEnd?: () => void;
	readonly onStepWpm: (delta: number) => void;
	readonly onNextChunk: () => void;
	readonly onPrevChunk: () => void;
	readonly onRestartParagraph: () => void;
	readonly onTogglePlay?: () => void;
}

export interface TouchControllerHandle {
	destroy(): void;
}

export function attachTouchControls(
	element: HTMLElement,
	options: TouchControllerOptions,
): TouchControllerHandle {
	let startX = 0;
	let startY = 0;
	let startTime = 0;
	let isHolding = false;
	let longPressTimer: ReturnType<typeof setTimeout> | undefined;
	let longPressed = false;

	const MIN_SWIPE_DISTANCE = 48;
	const MAX_SWIPE_TIME = 450;
	const LONG_PRESS_MS = 280;

	const handleStart = (clientX: number, clientY: number) => {
		startX = clientX;
		startY = clientY;
		startTime = Date.now();
		isHolding = true;
		if (options.onStartHold) {
			options.onStartHold();
		} else if (options.onLongPressStart) {
			longPressed = false;
			clearTimeout(longPressTimer);
			longPressTimer = setTimeout(() => {
				longPressed = true;
				options.onLongPressStart?.();
			}, LONG_PRESS_MS);
		}
	};

	const handleEnd = (clientX: number, clientY: number) => {
		if (!isHolding) return;
		isHolding = false;
		clearTimeout(longPressTimer);

		if (options.onStartHold) {
			options.onEndHold?.();
		}

		if (longPressed) {
			longPressed = false;
			options.onLongPressEnd?.();
			return;
		}

		const deltaX = clientX - startX;
		const deltaY = clientY - startY;
		const deltaTime = Date.now() - startTime;
		const absX = Math.abs(deltaX);
		const absY = Math.abs(deltaY);

		// If gesture was a clean tap (movement < 24px and time < 450ms), toggle play
		if (deltaTime <= MAX_SWIPE_TIME && absX < 24 && absY < 24) {
			options.onTogglePlay?.();
			return;
		}

		// If gesture was a distinct swipe, trigger swipe actions
		if (
			deltaTime <= MAX_SWIPE_TIME &&
			(absX >= MIN_SWIPE_DISTANCE || absY >= MIN_SWIPE_DISTANCE)
		) {
			if (absY > absX) {
				// Vertical swipe: Up = +10 WPM, Down = -10 WPM
				options.onStepWpm(deltaY < 0 ? 1 : -1);
			} else {
				// Horizontal swipe: Left = next chunk, Right = previous chunk
				if (deltaX < 0) {
					options.onNextChunk();
				} else {
					options.onPrevChunk();
				}
			}
		}
	};

	const handleCancel = () => {
		clearTimeout(longPressTimer);
		if (isHolding) {
			isHolding = false;
			if (options.onStartHold) {
				options.onEndHold?.();
			}
			if (longPressed) {
				longPressed = false;
				options.onLongPressEnd?.();
			}
		}
	};

	const onPointerDown = (e: PointerEvent) => {
		// Only primary button / primary touch point
		if (!e.isPrimary) return;
		// Don't intercept clicks on buttons or form controls inside the element
		const target = e.target as HTMLElement | null;
		if (
			target &&
			typeof target.closest === "function" &&
			target.closest("button, input, select, textarea, a, label")
		) {
			return;
		}
		e.preventDefault();
		handleStart(e.clientX, e.clientY);
	};

	const onPointerMove = (e: PointerEvent) => {
		if (!e.isPrimary || !isHolding) return;
		const deltaX = Math.abs(e.clientX - startX);
		const deltaY = Math.abs(e.clientY - startY);
		if (deltaX >= 24 || deltaY >= 24) {
			clearTimeout(longPressTimer);
		}
	};

	const onPointerUp = (e: PointerEvent) => {
		if (!e.isPrimary) return;
		handleEnd(e.clientX, e.clientY);
	};

	const onPointerCancel = (e: PointerEvent) => {
		if (!e.isPrimary) return;
		handleCancel();
	};

	const onWheel = (e: WheelEvent) => {
		e.preventDefault();
		if (e.deltaY < 0) {
			options.onStepWpm(1);
		} else if (e.deltaY > 0) {
			options.onStepWpm(-1);
		}
	};

	const onContextMenu = (e: MouseEvent) => {
		// Prevent long-press context menu on touch devices
		e.preventDefault();
	};

	const win =
		typeof window !== "undefined"
			? window
			: (element.ownerDocument?.defaultView ??
				(typeof globalThis !== "undefined"
					? (globalThis as unknown as Window)
					: undefined));

	element.addEventListener("pointerdown", onPointerDown);
	win?.addEventListener("pointermove", onPointerMove);
	win?.addEventListener("pointerup", onPointerUp);
	win?.addEventListener("pointercancel", onPointerCancel);
	element.addEventListener("wheel", onWheel, { passive: false });
	element.addEventListener("contextmenu", onContextMenu);

	return {
		destroy: () => {
			clearTimeout(longPressTimer);
			element.removeEventListener("pointerdown", onPointerDown);
			win?.removeEventListener("pointermove", onPointerMove);
			win?.removeEventListener("pointerup", onPointerUp);
			win?.removeEventListener("pointercancel", onPointerCancel);
			element.removeEventListener("wheel", onWheel);
			element.removeEventListener("contextmenu", onContextMenu);
			handleCancel();
		},
	};
}
