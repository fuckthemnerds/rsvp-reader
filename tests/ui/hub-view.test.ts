// @vitest-environment jsdom
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

/**
 * Tests for the Dashboard View component (Carbon v11).
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DashboardData } from "../../src/storage/dashboard";
import { createHubView, type HubViewOptions } from "../../src/ui/hub-view";

describe("createHubView", () => {
	let mockData: DashboardData;

	beforeEach(() => {
		mockData = {
			stats: {
				totalSeconds: 3665, // 1h 1m 5s -> "1h 1m"
				totalWords: 15400, // "15,400 words"
				averageWpm: 340, // "340 WPM"
				sessionCount: 12,
				sessions: [
					{
						id: "sess-1",
						bookId: "book-1",
						startedAt: 1700000000000,
						durationSeconds: 300,
						wordsRead: 1800,
						wpm: 360,
					},
					{
						id: "sess-2",
						bookId: "book-2",
						startedAt: 1700003600000,
						durationSeconds: 120,
						wordsRead: 800,
						wpm: 400,
					},
				],
			},
			peakWpm: 450, // "450 WPM"
			books: [
				{
					bookId: "book-1",
					title: "Moby Dick",
					author: "Herman Melville",
					totalParagraphs: 100,
					currentParagraph: 45,
					percentComplete: 45,
					lastReadAt: 1700000000000,
				},
				{
					bookId: "book-2",
					title: "War and Peace",
					author: "Leo Tolstoy",
					totalParagraphs: 500,
					currentParagraph: 100,
					percentComplete: 20,
					lastReadAt: 1700003600000,
				},
			],
			sync: {
				status: "success",
				transportKind: "local",
				errorSummary: null,
			},
			storage: {
				sessionCount: 12,
				maxSessions: 200,
				bookCount: 2,
			},
			platform: null,
		};
	});

	function setup(optionsPartial: Partial<HubViewOptions> = {}) {
		const fetchData = vi.fn(async () => mockData);
		const onSelectBook = vi.fn(async () => {});
		const onImportFile = vi.fn(async () => {});
		const onClipUrl = vi.fn(async () => {});
		const onSyncNow = vi.fn(async () => {});
		const onOpenReader = vi.fn(() => {});
		const getActiveBookTitle = vi.fn(() => "Moby Dick");

		const options: HubViewOptions = {
			fetchData,
			onSelectBook,
			onImportFile,
			onClipUrl,
			onSyncNow,
			onOpenReader,
			getActiveBookTitle,
			...optionsPartial,
		};

		const handle = createHubView(document, options);
		return { handle, options };
	}

	it("renders header with brand, title, sync status and continue reading button", async () => {
		const { handle, options } = setup();
		await handle.render();

		const el = handle.element;
		expect(el.className).toBe("rsvp-hub-view");

		const title = el.querySelector(".rsvp-hub-title");
		expect(title?.textContent).toBe("Dashboard");

		const syncPill = el.querySelector(".rsvp-hub-sync-pill");
		expect(syncPill?.textContent).toBe("LOCAL • SUCCESS");
		expect(syncPill?.classList.contains("status-success")).toBe(true);

		const continueBtn = el.querySelector<HTMLButtonElement>(
			".rsvp-hub-continue-btn",
		);
		expect(continueBtn?.textContent).toContain("Continue Reading: Moby Dick");

		continueBtn?.click();
		expect(options.onOpenReader).toHaveBeenCalledTimes(1);

		handle.destroy();
	});

	it("renders KPI summary grid with formatted metrics", async () => {
		const { handle } = setup();
		await handle.render();

		const cards = handle.element.querySelectorAll(".rsvp-hub-kpi-card");
		expect(cards.length).toBe(4);

		const labels = Array.from(cards).map(
			(c) => c.querySelector(".rsvp-hub-kpi-label")?.textContent,
		);
		const values = Array.from(cards).map(
			(c) => c.querySelector(".rsvp-hub-kpi-value")?.textContent,
		);

		expect(labels).toEqual([
			"Total Reading Time",
			"Total Words Read",
			"Average Speed",
			"Peak Speed",
		]);
		expect(values).toEqual(["1h 1m", "15,400 words", "340 WPM", "450 WPM"]);

		handle.destroy();
	});

	it("renders book cards with progress and calls onSelectBook and onOpenReader", async () => {
		const { handle, options } = setup();
		await handle.render();

		const bookCards = handle.element.querySelectorAll(".rsvp-hub-book-card");
		expect(bookCards.length).toBe(2);

		const firstCard = bookCards[0];
		expect(firstCard?.querySelector(".rsvp-hub-book-title")?.textContent).toBe(
			"Moby Dick",
		);
		expect(firstCard?.querySelector(".rsvp-hub-book-author")?.textContent).toBe(
			"Herman Melville",
		);
		expect(firstCard?.querySelector(".rsvp-hub-book-pct")?.textContent).toBe(
			"45%",
		);

		const fill = firstCard?.querySelector<HTMLElement>(
			".rsvp-hub-book-progress-fill",
		);
		expect(fill?.style.width).toBe("45%");

		const readBtn =
			firstCard?.querySelector<HTMLButtonElement>(".rsvp-hub-btn-read");
		expect(readBtn).not.toBeNull();

		await readBtn?.click();
		expect(options.onSelectBook).toHaveBeenCalledWith("book-1");
		expect(options.onOpenReader).toHaveBeenCalledTimes(1);

		handle.destroy();
	});

	it("triggers onImportFile when a file is selected", async () => {
		const { handle, options } = setup();
		await handle.render();

		const fileInput = handle.element.querySelector<HTMLInputElement>(
			".rsvp-hub-file-input",
		);
		expect(fileInput).not.toBeNull();

		const dummyFile = new File(["sample content"], "test.epub", {
			type: "application/epub+zip",
		});
		Object.defineProperty(fileInput, "files", {
			value: [dummyFile],
			configurable: true,
		});

		fileInput?.dispatchEvent(new Event("change"));

		// Wait microtasks for async handler
		await Promise.resolve();
		await Promise.resolve();

		expect(options.onImportFile).toHaveBeenCalledWith(dummyFile);

		handle.destroy();
	});

	it("triggers onClipUrl when URL is submitted", async () => {
		const { handle, options } = setup();
		await handle.render();

		const urlInput = handle.element.querySelector<HTMLInputElement>(
			".rsvp-hub-url-input",
		);
		const clipBtn =
			handle.element.querySelector<HTMLButtonElement>(".rsvp-hub-clip-btn");

		expect(urlInput).not.toBeNull();
		expect(clipBtn).not.toBeNull();

		if (urlInput) urlInput.value = "https://example.com/article";
		await clipBtn?.click();

		expect(options.onClipUrl).toHaveBeenCalledWith(
			"https://example.com/article",
		);

		handle.destroy();
	});

	it("renders recent reading sessions table in reverse chronological order", async () => {
		const { handle } = setup();
		await handle.render();

		const rows = handle.element.querySelectorAll(
			".rsvp-hub-sessions-table tbody tr",
		);
		expect(rows.length).toBe(2);

		// Most recent session first (sess-2 had startedAt 1700003600000, 800 words, 400 WPM, 120s)
		const firstRowCells = rows[0]?.querySelectorAll("td");
		expect(firstRowCells?.[1]?.textContent).toBe("2m");
		expect(firstRowCells?.[2]?.textContent).toBe("800 words");
		expect(firstRowCells?.[3]?.textContent).toBe("400 WPM");

		handle.destroy();
	});

	it("renders sync & storage health and triggers onSyncNow on button click", async () => {
		const { handle, options } = setup();
		await handle.render();

		const syncCard = handle.element.querySelector(".rsvp-hub-sync-card");
		expect(syncCard?.textContent).toContain("LOCAL");
		expect(syncCard?.textContent).toContain("success");

		const storageCard = handle.element.querySelector(".rsvp-hub-storage-card");
		expect(storageCard?.textContent).toContain("12 / 200");
		expect(storageCard?.textContent).toContain("2 stored books");

		const syncBtn =
			handle.element.querySelector<HTMLButtonElement>(".rsvp-hub-sync-btn");
		expect(syncBtn).not.toBeNull();

		await syncBtn?.click();
		expect(options.onSyncNow).toHaveBeenCalledTimes(1);

		handle.destroy();
	});

	it("manages visibility via show, hide, and isVisible", async () => {
		const { handle } = setup();

		expect(handle.isVisible()).toBe(false);
		expect(handle.element.classList.contains("is-active")).toBe(false);

		await handle.show();
		expect(handle.isVisible()).toBe(true);
		expect(handle.element.classList.contains("is-active")).toBe(true);

		handle.hide();
		expect(handle.isVisible()).toBe(false);
		expect(handle.element.classList.contains("is-active")).toBe(false);

		handle.destroy();
	});

	it("handles Syncthing folder browsing in dashboard sync card", async () => {
		const onBrowseSyncFolder = vi.fn(async () => "/path/to/syncthing");
		const onSaveSyncFolder = vi.fn(async () => {});
		const { handle } = setup({ onBrowseSyncFolder, onSaveSyncFolder });
		await handle.render();

		const browseBtn = handle.element.querySelector<HTMLButtonElement>(
			".rsvp-sync-folder-browse-btn",
		);
		const input = handle.element.querySelector<HTMLInputElement>(
			".rsvp-sync-folder-input",
		);
		expect(browseBtn).not.toBeNull();
		expect(browseBtn?.textContent).toBe("Browse");
		expect(input).not.toBeNull();

		browseBtn?.click();
		await new Promise((r) => setTimeout(r, 0));
		expect(onBrowseSyncFolder).toHaveBeenCalledTimes(1);
		expect(input?.value).toBe("/path/to/syncthing");
		expect(onSaveSyncFolder).toHaveBeenCalledWith("/path/to/syncthing");

		handle.destroy();
	});

	it("guards sync folder lock and unlock with confirmation dialog in dashboard", async () => {
		const { handle } = setup();
		await handle.render();

		const input = handle.element.querySelector<HTMLInputElement>(
			".rsvp-sync-folder-input",
		);
		const browseBtn = handle.element.querySelector<HTMLButtonElement>(
			".rsvp-sync-folder-browse-btn",
		);
		const saveBtn = handle.element.querySelector<HTMLButtonElement>(
			".rsvp-sync-folder-save-btn",
		);
		const lockBtn = handle.element.querySelector<HTMLButtonElement>(
			".rsvp-sync-folder-lock-btn",
		);

		expect(input?.disabled).toBe(false);
		expect(browseBtn?.disabled).toBe(false);
		expect(saveBtn?.disabled).toBe(false);
		expect(lockBtn?.textContent).toBe("🔓");

		// Click lock -> dialog appears
		lockBtn?.click();
		let dialog = handle.element.querySelector(".rsvp-confirm-dialog");
		expect(dialog).not.toBeNull();
		expect(
			dialog?.querySelector(".rsvp-confirm-dialog__title")?.textContent,
		).toBe("Lock Syncthing Folder?");

		// Cancel
		const cancelBtn = dialog?.querySelector<HTMLButtonElement>(
			'[data-action="dialog-cancel"]',
		);
		cancelBtn?.click();
		expect(handle.element.querySelector(".rsvp-confirm-dialog")).toBeNull();
		expect(input?.disabled).toBe(false);

		// Confirm lock
		lockBtn?.click();
		dialog = handle.element.querySelector(".rsvp-confirm-dialog");
		const confirmBtn = dialog?.querySelector<HTMLButtonElement>(
			'[data-action="dialog-confirm"]',
		);
		expect(confirmBtn?.textContent).toBe("Lock Folder");
		confirmBtn?.click();

		await Promise.resolve();
		await Promise.resolve();

		expect(input?.disabled).toBe(true);
		expect(browseBtn?.disabled).toBe(true);
		expect(saveBtn?.disabled).toBe(true);
		expect(lockBtn?.textContent).toBe("🔒");

		// Unlock
		lockBtn?.click();
		dialog = handle.element.querySelector(".rsvp-confirm-dialog");
		expect(
			dialog?.querySelector(".rsvp-confirm-dialog__title")?.textContent,
		).toBe("Unlock Syncthing Folder?");
		const unlockConfirmBtn = dialog?.querySelector<HTMLButtonElement>(
			'[data-action="dialog-confirm"]',
		);
		expect(unlockConfirmBtn?.textContent).toBe("Unlock Folder");
		unlockConfirmBtn?.click();

		await Promise.resolve();
		await Promise.resolve();

		expect(input?.disabled).toBe(false);
		expect(browseBtn?.disabled).toBe(false);
		expect(saveBtn?.disabled).toBe(false);
		expect(lockBtn?.textContent).toBe("🔓");

		handle.destroy();
	});

	it("prompts with in-app confirmation modal before deleting a book", async () => {
		const onDeleteBook = vi.fn();
		const { handle } = setup({ onDeleteBook });

		await handle.render();

		const deleteBtns = handle.element.querySelectorAll<HTMLButtonElement>(
			".rsvp-hub-btn-delete",
		);
		expect(deleteBtns.length).toBeGreaterThan(0);
		const firstDeleteBtn = deleteBtns[0];

		// Click delete -> in-app modal appears
		firstDeleteBtn?.click();

		let dialog = handle.element.querySelector(".rsvp-confirm-dialog");
		expect(dialog).not.toBeNull();
		expect(
			dialog?.querySelector(".rsvp-confirm-dialog__title")?.textContent,
		).toBe("Remove Book");
		expect(
			dialog?.querySelector(".rsvp-confirm-dialog__message")?.textContent,
		).toContain("Moby Dick");

		// Cancel -> dialog dismissed
		const cancelBtn = dialog?.querySelector<HTMLButtonElement>(
			'[data-action="dialog-cancel"]',
		);
		cancelBtn?.click();
		await new Promise((r) => setTimeout(r, 0));
		expect(handle.element.querySelector(".rsvp-confirm-dialog")).toBeNull();
		expect(onDeleteBook).not.toHaveBeenCalled();

		// Click delete again -> confirm with danger button
		firstDeleteBtn?.click();
		dialog = handle.element.querySelector(".rsvp-confirm-dialog");
		const confirmBtn = dialog?.querySelector<HTMLButtonElement>(
			'[data-action="dialog-confirm"]',
		);
		expect(confirmBtn?.textContent).toBe("Remove");
		expect(
			confirmBtn?.classList.contains("rsvp-confirm-dialog__btn--danger"),
		).toBe(true);

		confirmBtn?.click();
		await vi.waitFor(() => {
			expect(onDeleteBook).toHaveBeenCalledWith("book-1");
		});

		expect(handle.element.querySelector(".rsvp-confirm-dialog")).toBeNull();

		handle.destroy();
	});

	it("renders recoverable error card instead of going blank when fetchData rejects", async () => {
		const fetchData = vi
			.fn<() => Promise<DashboardData>>()
			.mockRejectedValueOnce(new Error("database is locked"))
			.mockResolvedValueOnce(mockData);
		const onOpenReader = vi.fn();

		const { handle } = setup({ fetchData, onOpenReader });

		await handle.show();
		expect(handle.isVisible()).toBe(true);
		expect(handle.element.classList.contains("is-active")).toBe(true);

		const errorCard = handle.element.querySelector(".rsvp-hub-error-card");
		expect(errorCard).not.toBeNull();
		expect(errorCard?.textContent).toContain("database is locked");

		const continueBtn = handle.element.querySelector<HTMLButtonElement>(
			".rsvp-hub-continue-btn",
		);
		continueBtn?.click();
		expect(onOpenReader).toHaveBeenCalledTimes(1);

		const retryBtn = handle.element.querySelector<HTMLButtonElement>(
			".rsvp-hub-retry-btn",
		);
		expect(retryBtn).not.toBeNull();
		retryBtn?.click();

		await vi.waitFor(() => {
			expect(
				handle.element.querySelector(".rsvp-hub-books-grid")?.textContent,
			).toContain("Moby Dick");
		});
		expect(handle.element.querySelector(".rsvp-hub-error-card")).toBeNull();

		handle.destroy();
	});

	it("coalesces overlapping render calls so show() reflects updated library data", async () => {
		let callCount = 0;
		let resolveFirst: () => void = () => {};
		const firstGate = new Promise<void>((resolve) => {
			resolveFirst = resolve;
		});
		const emptyData: DashboardData = {
			...mockData,
			books: [],
			storage: { ...mockData.storage, bookCount: 0 },
		};
		const fetchData = vi.fn(async () => {
			callCount += 1;
			if (callCount === 1) {
				await firstGate;
				return emptyData;
			}
			return mockData;
		});

		const { handle } = setup({ fetchData });

		const firstRender = handle.render();
		const showRender = handle.show();
		resolveFirst();
		await Promise.all([firstRender, showRender]);

		await vi.waitFor(() => {
			expect(fetchData).toHaveBeenCalledTimes(2);
			expect(
				handle.element.querySelector(".rsvp-hub-books-grid")?.textContent,
			).toContain("Moby Dick");
		});

		handle.destroy();
	});

	it("renders sync errorSummary safely via textContent without HTML injection", async () => {
		const payload =
			'<img src=x onerror="window.__xss=1"> <script>bad()</script>';
		const xssData: DashboardData = {
			...mockData,
			sync: {
				status: "error",
				transportKind: "local",
				errorSummary: payload,
			},
		};
		const { handle } = setup({ fetchData: async () => xssData });
		await handle.render();

		const syncCard = handle.element.querySelector(".rsvp-hub-sync-card");
		expect(syncCard).not.toBeNull();
		const errEl = syncCard?.querySelector(".rsvp-hub-error-text");
		expect(errEl?.textContent).toBe(payload);
		expect(syncCard?.querySelector("img")).toBeNull();
		expect(syncCard?.querySelector("script")).toBeNull();

		handle.destroy();
	});

	it("omits Continue Reading button when no active book is loaded", async () => {
		const { handle } = setup({
			getActiveBookTitle: () => "",
			fetchData: async () => ({
				...mockData,
				books: [],
				storage: { ...mockData.storage, bookCount: 0 },
			}),
		});

		expect(handle.element.querySelector(".rsvp-hub-continue-btn")).toBeNull();

		await handle.render();
		expect(handle.element.querySelector(".rsvp-hub-continue-btn")).toBeNull();

		handle.destroy();
	});
});
