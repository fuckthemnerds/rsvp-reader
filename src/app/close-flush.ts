// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { isTauriEnvironment } from "../storage/driver";

export interface CloseRequestedEventLike {
	preventDefault(): void;
}

export interface CloseableWindow {
	onCloseRequested(
		handler: (event: CloseRequestedEventLike) => void | Promise<void>,
	): Promise<() => void>;
	destroy(): Promise<void>;
}

/**
 * Registers a Tauri `onCloseRequested` handler that flushes pending sync state
 * before closing the native window. Safe no-op outside Tauri.
 */
export async function registerCloseFlushHandler(
	onFlush: () => Promise<void>,
	customGetCurrentWindow?: () => CloseableWindow,
): Promise<(() => void) | null> {
	if (!customGetCurrentWindow && !isTauriEnvironment()) {
		return null;
	}

	try {
		const appWindow: CloseableWindow = customGetCurrentWindow
			? customGetCurrentWindow()
			: (await import("@tauri-apps/api/window")).getCurrentWindow();

		let isClosing = false;
		return await appWindow.onCloseRequested(async (event) => {
			if (isClosing) return;
			isClosing = true;
			event.preventDefault();
			try {
				await onFlush();
			} catch {
				// Never trap the window open if sync flush rejects on exit
			} finally {
				await appWindow.destroy();
			}
		});
	} catch {
		return null;
	}
}
