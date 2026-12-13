// @vitest-environment jsdom
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type CloseableWindow,
	type CloseRequestedEventLike,
	registerCloseFlushHandler,
} from "../src/app/close-flush";
import {
	saveTextFile,
	setExportDepsForTesting,
} from "../src/storage/export-notes";

describe("Native export and Tauri close-time sync flush", () => {
	afterEach(() => {
		setExportDepsForTesting(null);
		vi.restoreAllMocks();
	});

	it("saveTextFile uses native save dialog and invokeWrite in Tauri mode", async () => {
		const saveDialog = vi.fn(async () => "/home/user/Exports/book-notes.md");
		const invokeWrite = vi.fn(async () => {});
		setExportDepsForTesting({ saveDialog, invokeWrite });

		const saved = await saveTextFile("book-notes.md", "# Highlights\n", {
			mimeType: "text/markdown;charset=utf-8",
			filterName: "Markdown",
			extensions: ["md"],
		});

		expect(saved).toBe(true);
		expect(saveDialog).toHaveBeenCalledWith({
			defaultPath: "book-notes.md",
			filters: [{ name: "Markdown", extensions: ["md"] }],
		});
		expect(invokeWrite).toHaveBeenCalledWith(
			"/home/user/Exports/book-notes.md",
			"# Highlights\n",
		);
	});

	it("saveTextFile returns false without writing when native save dialog is cancelled", async () => {
		const saveDialog = vi.fn(async () => null);
		const invokeWrite = vi.fn(async () => {});
		setExportDepsForTesting({ saveDialog, invokeWrite });

		const saved = await saveTextFile("backup.json", '{"books":[]}', {
			filterName: "JSON Backup",
			extensions: ["json"],
		});

		expect(saved).toBe(false);
		expect(saveDialog).toHaveBeenCalledTimes(1);
		expect(invokeWrite).not.toHaveBeenCalled();
	});

	it("saveTextFile falls back to Blob anchor download outside Tauri", async () => {
		const createObjectURL = vi.fn(() => "blob:export-123");
		const revokeObjectURL = vi.fn();
		window.URL.createObjectURL = createObjectURL;
		window.URL.revokeObjectURL = revokeObjectURL;

		let clickedAnchor: HTMLAnchorElement | null = null;
		const clickSpy = vi
			.spyOn(HTMLAnchorElement.prototype, "click")
			.mockImplementation(function (this: HTMLAnchorElement) {
				clickedAnchor = this;
			});

		const saved = await saveTextFile("backup.json", '{"books":[]}', {
			mimeType: "application/json;charset=utf-8",
		});

		expect(saved).toBe(true);
		expect(createObjectURL).toHaveBeenCalledTimes(1);
		expect(clickSpy).toHaveBeenCalledTimes(1);
		const anchor = clickedAnchor as HTMLAnchorElement | null;
		expect(anchor?.download).toBe("backup.json");
		expect(revokeObjectURL).toHaveBeenCalledWith("blob:export-123");
	});

	it("registerCloseFlushHandler prevents default close, awaits flush, and destroys window", async () => {
		const handlerRef: {
			fn: ((event: CloseRequestedEventLike) => void | Promise<void>) | null;
		} = { fn: null };
		const destroy = vi.fn(async () => {});
		const unlisten = vi.fn();

		const mockWindow: CloseableWindow = {
			onCloseRequested: vi.fn(async (handler) => {
				handlerRef.fn = handler;
				return unlisten;
			}),
			destroy,
		};

		const events: string[] = [];
		const onFlush = vi.fn(async () => {
			await Promise.resolve();
			events.push("flushed");
		});
		destroy.mockImplementation(async () => {
			events.push("destroyed");
		});

		const returnedUnlisten = await registerCloseFlushHandler(
			onFlush,
			() => mockWindow,
		);
		expect(returnedUnlisten).toBe(unlisten);
		expect(handlerRef.fn).not.toBeNull();

		const preventDefault = vi.fn();
		await handlerRef.fn?.({ preventDefault });

		// Re-entrant close request while closing is ignored
		const secondPreventDefault = vi.fn();
		await handlerRef.fn?.({ preventDefault: secondPreventDefault });

		expect(preventDefault).toHaveBeenCalledTimes(1);
		expect(secondPreventDefault).not.toHaveBeenCalled();
		expect(onFlush).toHaveBeenCalledTimes(1);
		expect(destroy).toHaveBeenCalledTimes(1);
		expect(events).toEqual(["flushed", "destroyed"]);
	});

	it("registerCloseFlushHandler still destroys window even if flush throws", async () => {
		const handlerRef: {
			fn: ((event: CloseRequestedEventLike) => void | Promise<void>) | null;
		} = { fn: null };
		const destroy = vi.fn(async () => {});

		const mockWindow: CloseableWindow = {
			onCloseRequested: vi.fn(async (handler) => {
				handlerRef.fn = handler;
				return () => {};
			}),
			destroy,
		};

		await registerCloseFlushHandler(
			async () => {
				throw new Error("sync folder offline");
			},
			() => mockWindow,
		);

		const preventDefault = vi.fn();
		await expect(handlerRef.fn?.({ preventDefault })).resolves.not.toThrow();
		expect(preventDefault).toHaveBeenCalledTimes(1);
		expect(destroy).toHaveBeenCalledTimes(1);
	});
});
