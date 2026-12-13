// @vitest-environment jsdom
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SharedIntentPayload } from "../../src/app/shared-intent";
import type { DocumentBook } from "../../src/ingest/types";
import { listBooks, resetDbForTesting, saveBook } from "../../src/storage/db";
import { createSyncEngine } from "../../src/sync/index";

const { mockGetInitialSharedIntent, mockHandleSharedIntake } = vi.hoisted(
	() => ({
		mockGetInitialSharedIntent: vi.fn<
			() => Promise<SharedIntentPayload | null>
		>(async () => null),
		mockHandleSharedIntake: vi.fn(async () => null),
	}),
);

vi.mock("../../src/app/shared-intent", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("../../src/app/shared-intent")>();
	return {
		...actual,
		getInitialSharedIntent: mockGetInitialSharedIntent,
	};
});

vi.mock("../../src/scraper/index", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("../../src/scraper/index")>();
	return {
		...actual,
		handleSharedIntake: mockHandleSharedIntake,
	};
});

import { startupApp } from "../../src/app/book-loader";

describe("startupApp", () => {
	beforeEach(() => {
		resetDbForTesting();
		mockGetInitialSharedIntent.mockResolvedValue(null);
		mockHandleSharedIntake.mockResolvedValue(null);
	});

	afterEach(() => {
		resetDbForTesting();
		vi.clearAllMocks();
	});

	it("leaves library empty without seeding a sample book on empty DB", async () => {
		const syncEngine = createSyncEngine();
		const loadBook = vi.fn(async () => {});
		const onBeforeLoadBook = vi.fn(async () => {});
		const onSharedContentLoaded = vi.fn();
		const onComplete = vi.fn();

		await startupApp(syncEngine, loadBook, onBeforeLoadBook, {
			onSharedContentLoaded,
			onComplete,
		});

		expect(onBeforeLoadBook).toHaveBeenCalledTimes(1);
		expect(loadBook).not.toHaveBeenCalled();
		expect(onSharedContentLoaded).not.toHaveBeenCalled();
		expect(onComplete).toHaveBeenCalledTimes(1);
		expect(await listBooks()).toEqual([]);
	});

	it("loads the most recent stored book without leaving Dashboard", async () => {
		const existingBook: DocumentBook = {
			id: "foliate:1234567890abcdef1234567890abcdef",
			title: "Saved User Volume",
			author: "Author Name",
			format: "epub",
			byteSize: 2048,
			virtualLocations: 2,
			chapters: [],
			paragraphs: [
				{
					text: "First paragraph from stored user volume.",
					locator: { kind: "cfi", cfi: "/6/2" },
				},
			],
		};
		await saveBook(existingBook);

		const syncEngine = createSyncEngine();
		const loadBook = vi.fn(async () => {});
		const onSharedContentLoaded = vi.fn();
		const onComplete = vi.fn();

		await startupApp(syncEngine, loadBook, undefined, {
			onSharedContentLoaded,
			onComplete,
		});

		expect(loadBook).toHaveBeenCalledTimes(1);
		expect(loadBook).toHaveBeenCalledWith(
			expect.objectContaining({
				id: existingBook.id,
				title: existingBook.title,
			}),
		);
		expect(onSharedContentLoaded).not.toHaveBeenCalled();
		expect(onComplete).toHaveBeenCalledTimes(1);
	});

	it("ingests cold-start shared intent text and notifies onSharedContentLoaded", async () => {
		mockGetInitialSharedIntent.mockResolvedValue({
			kind: "text",
			text: "Shared reading paragraph sent directly from another app for rapid presentation.",
			subject: "Shared Clip",
		});

		const syncEngine = createSyncEngine();
		const loadBook = vi.fn(async () => {});
		const onSharedContentLoaded = vi.fn();
		const onComplete = vi.fn();

		await startupApp(syncEngine, loadBook, undefined, {
			onSharedContentLoaded,
			onComplete,
		});

		expect(loadBook).toHaveBeenCalledTimes(1);
		expect(loadBook).toHaveBeenCalledWith(
			expect.objectContaining({
				title: "Shared Clip",
				format: "web",
			}),
		);
		expect(onSharedContentLoaded).toHaveBeenCalledTimes(1);
		expect(onComplete).not.toHaveBeenCalled();

		const stored = await listBooks();
		expect(stored).toHaveLength(1);
		expect(stored[0]?.title).toBe("Shared Clip");
	});
});
