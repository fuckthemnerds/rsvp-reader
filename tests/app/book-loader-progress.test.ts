// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SyncEngine } from "../../src/sync/index";

const { saveProgress } = vi.hoisted(() => ({
	saveProgress: vi.fn(),
}));

vi.mock("../../src/storage/db", () => ({
	deleteAnnotation: vi.fn(),
	getAllAnnotationsForBookIncludingDeleted: vi.fn(),
	getAppSetting: vi.fn(),
	getBook: vi.fn(),
	getDbDriver: vi.fn(),
	getProgress: vi.fn(),
	listBooks: vi.fn(),
	saveAnnotation: vi.fn(),
	saveBook: vi.fn(),
	saveProgress,
}));

import { persistReadingProgress } from "../../src/app/book-loader";

describe("persistReadingProgress", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("waits for the local progress write before queueing sync state", async () => {
		let finishSave: (() => void) | undefined;
		saveProgress.mockReturnValue(
			new Promise<void>((resolve) => {
				finishSave = resolve;
			}),
		);
		const queueSave = vi.fn();
		const syncEngine = { queueSave } as unknown as SyncEngine;

		const pending = persistReadingProgress(
			"book-id",
			2,
			7,
			{ kind: "cfi", cfi: "epubcfi(/6/2)" },
			300,
			[],
			syncEngine,
		);

		expect(saveProgress).toHaveBeenCalledTimes(1);
		expect(queueSave).not.toHaveBeenCalled();

		finishSave?.();
		await pending;

		expect(queueSave).toHaveBeenCalledWith(
			expect.objectContaining({ bookId: "book-id", tokenIndex: 7 }),
		);
	});
});
