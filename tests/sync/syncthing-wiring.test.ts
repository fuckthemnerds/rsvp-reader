// @vitest-environment jsdom
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAndSyncAnnotation } from "../../src/app/book-loader";
import type { DocumentBook } from "../../src/ingest/types";
import {
	getActiveView,
	getCurrentBookId,
	getCurrentWpm,
	getPlayer,
	handleBookDeleted,
	loadDocumentBook,
	setConflictPrompter,
	syncEngine,
} from "../../src/main";
import {
	type Annotation,
	deleteBook,
	getAnnotationsForBook,
	getProgress,
	listBooks,
	resetDbForTesting,
	saveAnnotation,
	saveBook,
	saveProgress,
} from "../../src/storage/db";
import {
	type PendingConflict,
	type SyncState,
	setMockInvoke,
} from "../../src/sync/index";

describe("Syncthing Integration Wiring", () => {
	const syncDir = "/home/user/Sync/rsvp-reading";
	const memFiles = new Map<string, string>();
	const testBookId = "foliate:b1a2c3d4e5f678901234567890abcdef";
	const testMd5 = "b1a2c3d4e5f678901234567890abcdef";

	const testBook: DocumentBook = {
		id: testBookId,
		title: "Wiring Test Volume",
		author: "Author One",
		format: "epub",
		byteSize: 2048,
		virtualLocations: 2,
		chapters: [],
		paragraphs: [
			{
				text: "First paragraph with some words for chunking here.",
				locator: { kind: "cfi", cfi: "/6/2" },
			},
			{
				text: "Second paragraph continuing the narrative sequence in speed reading.",
				locator: { kind: "cfi", cfi: "/6/4" },
			},
			{
				text: "Third paragraph ending the chapter with final notes.",
				locator: { kind: "cfi", cfi: "/6/6" },
			},
		],
	};

	const mockInvoke = async (
		cmd: string,
		args: Record<string, unknown>,
	): Promise<unknown> => {
		if (cmd === "sync_read") {
			const path = args.path as string;
			const val = memFiles.get(path);
			if (!val) throw new Error("File not found (ENOENT)");
			return val;
		}
		if (cmd === "sync_write") {
			const path = args.path as string;
			const content = args.content as string;
			memFiles.set(path, content);
			return;
		}
		if (cmd === "sync_delete") {
			const path = args.path as string;
			memFiles.delete(path);
			return;
		}
		if (cmd === "sync_list") {
			const files: string[] = [];
			const prefix = `${syncDir}/`;
			for (const p of memFiles.keys()) {
				if (p.startsWith(prefix)) {
					const name = p.slice(prefix.length);
					if (
						name.endsWith(".json") &&
						!name.includes(".notes.") &&
						!name.includes(".sync-conflict-")
					) {
						files.push(name);
					}
				}
			}
			return files;
		}
		if (cmd === "sync_list_all") {
			const files: string[] = [];
			const prefix = `${syncDir}/`;
			for (const p of memFiles.keys()) {
				if (p.startsWith(prefix)) {
					files.push(p.slice(prefix.length));
				}
			}
			return files;
		}
		return undefined;
	};

	beforeEach(async () => {
		memFiles.clear();
		resetDbForTesting();
		setMockInvoke(
			mockInvoke as unknown as typeof import("@tauri-apps/api/core").invoke,
		);
		setConflictPrompter(async () => "merge-both");
		await saveBook(testBook);
	});

	afterEach(() => {
		setConflictPrompter(null);
		setMockInvoke(null);
	});

	it("pulls newer remote state when opening book and adopts remote position and WPM", async () => {
		// 1. Configure sync engine with syncDir
		syncEngine.setTransport({ kind: "local", path: syncDir });
		expect(syncEngine.isConfigured()).toBe(true);

		// 2. Set local progress: read at timestamp 1000, token index 2, 300 WPM
		await saveProgress({
			bookId: testBookId,
			chunkIndex: 0,
			tokenIndex: 2,
			locator: { kind: "cfi", cfi: "/6/2" },
			wpm: 300,
			lastReadAt: 1000,
		});

		// 3. Put remote state in sync folder with timestamp 2000 (newer), token index 10, 450 WPM
		const remoteState: SyncState = {
			bookId: testBookId,
			tokenIndex: 10,
			locator: { kind: "cfi", cfi: "/6/4" },
			wpm: 450,
			bookmarks: [],
			lastModified: 2000,
			version: 1,
		};
		memFiles.set(`${syncDir}/${testMd5}.json`, JSON.stringify(remoteState));

		// 4. Open book
		await loadDocumentBook(testBook);

		// 5. Verify local state was updated to match newer remote
		const updatedLocal = await getProgress(testBookId);
		expect(updatedLocal).not.toBeNull();
		expect(updatedLocal?.tokenIndex).toBe(10);
		expect(updatedLocal?.wpm).toBe(450);
		expect(updatedLocal?.lastReadAt).toBe(2000);
		expect(getCurrentWpm()).toBe(450);
	});

	it("keeps local progress when local is newer than remote state", async () => {
		syncEngine.setTransport({ kind: "local", path: syncDir });

		// Local progress is newer (timestamp 5000, token 8, 380 WPM)
		await saveProgress({
			bookId: testBookId,
			chunkIndex: 2,
			tokenIndex: 8,
			locator: { kind: "cfi", cfi: "/6/4" },
			wpm: 380,
			lastReadAt: 5000,
		});

		// Remote progress is older (timestamp 1000, token 3, 280 WPM)
		const olderRemote: SyncState = {
			bookId: testBookId,
			tokenIndex: 3,
			locator: { kind: "cfi", cfi: "/6/2" },
			wpm: 280,
			bookmarks: [],
			lastModified: 1000,
			version: 1,
		};
		memFiles.set(`${syncDir}/${testMd5}.json`, JSON.stringify(olderRemote));

		await loadDocumentBook(testBook);

		const localProgress = await getProgress(testBookId);
		expect(localProgress?.tokenIndex).toBe(8);
		expect(localProgress?.wpm).toBe(380);
		expect(localProgress?.lastReadAt).toBe(5000);
		expect(getCurrentWpm()).toBe(380);
	});

	it("synchronizes and merges annotations on book open", async () => {
		syncEngine.setTransport({ kind: "local", path: syncDir });

		// Local has note A
		const localAnno: Annotation = {
			id: "anno-local",
			bookId: testBookId,
			startToken: 2,
			endToken: 4,
			locator: { kind: "cfi", cfi: "/6/2" },
			color: "yellow",
			selectedText: "paragraph with some",
			createdAt: 1000,
			updatedAt: 1000,
		};
		await saveAnnotation(localAnno);

		// Remote notes file has note B
		const remoteAnno: Annotation = {
			id: "anno-remote",
			bookId: testBookId,
			startToken: 12,
			endToken: 15,
			locator: { kind: "cfi", cfi: "/6/4" },
			color: "blue",
			selectedText: "narrative sequence",
			createdAt: 1500,
			updatedAt: 1500,
		};
		memFiles.set(
			`${syncDir}/${testMd5}.notes.json`,
			JSON.stringify({
				bookId: testBookId,
				version: 1,
				lastModified: 1500,
				annotations: [remoteAnno],
			}),
		);

		await loadDocumentBook(testBook);

		// Both notes must now exist in SQLite
		const merged = await getAnnotationsForBook(testBookId);
		expect(merged).toHaveLength(2);
		expect(merged.map((a) => a.id)).toContain("anno-local");
		expect(merged.map((a) => a.id)).toContain("anno-remote");

		// And remote notes file must contain the merged set
		const writtenRemote = JSON.parse(
			memFiles.get(`${syncDir}/${testMd5}.notes.json`) ?? "{}",
		);
		expect(writtenRemote.annotations).toHaveLength(2);
	});

	it("scans and merges Syncthing conflict copies upon opening book", async () => {
		syncEngine.setTransport({ kind: "local", path: syncDir });

		// Base state
		const baseState: SyncState = {
			bookId: testBookId,
			tokenIndex: 2,
			locator: { kind: "cfi", cfi: "/6/2" },
			wpm: 300,
			bookmarks: [],
			lastModified: 1000,
			version: 1,
		};
		memFiles.set(`${syncDir}/${testMd5}.json`, JSON.stringify(baseState));

		// Newer conflict file created by device 2
		const conflictFilename = `${testMd5}.sync-conflict-20261105-140000-DEV2.json`;
		const conflictState: SyncState = {
			bookId: testBookId,
			tokenIndex: 14,
			locator: { kind: "cfi", cfi: "/6/6" },
			wpm: 420,
			bookmarks: [],
			lastModified: 4000,
			version: 1,
		};
		memFiles.set(
			`${syncDir}/${conflictFilename}`,
			JSON.stringify(conflictState),
		);

		await loadDocumentBook(testBook);

		// Conflict file must be deleted after merge
		expect(memFiles.has(`${syncDir}/${conflictFilename}`)).toBe(false);

		// State from newer conflict file must be adopted
		const progress = await getProgress(testBookId);
		expect(progress?.tokenIndex).toBe(14);
		expect(progress?.wpm).toBe(420);
	});

	it("remains disabled without throwing or writing to filesystem when unconfigured", async () => {
		syncEngine.setTransport({ kind: "local", path: "" });
		expect(syncEngine.isConfigured()).toBe(false);

		await loadDocumentBook(testBook);

		// No files should have been written to root or any empty path
		expect(memFiles.size).toBe(0);

		// Engine status reports disabled
		expect(syncEngine.getStatus().status).toBe("disabled");
	});

	it("flushes pending state on flush() call", async () => {
		syncEngine.setTransport({ kind: "local", path: syncDir });

		const state: SyncState = {
			bookId: testBookId,
			tokenIndex: 5,
			locator: { kind: "cfi", cfi: "/6/2" },
			wpm: 350,
			bookmarks: [],
			lastModified: Date.now(),
			version: 1,
		};

		syncEngine.queueSave(state);
		await syncEngine.flush();

		expect(memFiles.has(`${syncDir}/${testMd5}.json`)).toBe(true);
		const written = JSON.parse(
			memFiles.get(`${syncDir}/${testMd5}.json`) ?? "{}",
		);
		expect(written.tokenIndex).toBe(5);
		expect(written.wpm).toBe(350);
	});

	it("preserves soft-deleted annotation tombstones across syncNotesWithRemote without resurrection", async () => {
		syncEngine.setTransport({ kind: "local", path: syncDir });

		const anno: Annotation = {
			id: "anno-tombstone",
			bookId: testBookId,
			startToken: 1,
			endToken: 3,
			locator: { kind: "cfi", cfi: "/6/2" },
			color: "yellow",
			selectedText: "some words",
			createdAt: 1000,
			updatedAt: 1000,
		};
		await saveAnnotation(anno);
		memFiles.set(
			`${syncDir}/${testMd5}.notes.json`,
			JSON.stringify({
				bookId: testBookId,
				version: 1,
				lastModified: 1000,
				annotations: [anno],
			}),
		);

		await deleteAndSyncAnnotation(
			testBookId,
			anno.id,
			syncEngine,
			async () => {},
		);
		await new Promise((r) => setTimeout(r, 20));

		// Re-open book: remote notes file still had undeleted copy if race occurred, or has tombstone
		await loadDocumentBook(testBook);

		const active = await getAnnotationsForBook(testBookId);
		expect(active).toEqual([]);

		const remoteNotes = JSON.parse(
			memFiles.get(`${syncDir}/${testMd5}.notes.json`) ?? "{}",
		) as { annotations: Annotation[] };
		const syncedTombstone = remoteNotes.annotations.find(
			(a) => a.id === "anno-tombstone",
		);
		expect(syncedTombstone?.deletedAt).toBeTypeOf("number");
	});

	it("passes local SQLite progress as localState to conflict prompter instead of remote state", async () => {
		syncEngine.setTransport({ kind: "local", path: syncDir });

		await saveProgress({
			bookId: testBookId,
			chunkIndex: 2,
			tokenIndex: 8,
			locator: { kind: "cfi", cfi: "/6/4" },
			wpm: 380,
			lastReadAt: 5000,
		});

		const remoteBase: SyncState = {
			bookId: testBookId,
			tokenIndex: 2,
			locator: { kind: "cfi", cfi: "/6/2" },
			wpm: 300,
			bookmarks: [],
			lastModified: 1000,
			version: 1,
		};
		memFiles.set(`${syncDir}/${testMd5}.json`, JSON.stringify(remoteBase));

		const conflictFilename = `${testMd5}.sync-conflict-20261105-140000-DEV2.json`;
		const conflictState: SyncState = {
			bookId: testBookId,
			tokenIndex: 14,
			locator: { kind: "cfi", cfi: "/6/6" },
			wpm: 420,
			bookmarks: [],
			lastModified: 4000,
			version: 1,
		};
		memFiles.set(
			`${syncDir}/${conflictFilename}`,
			JSON.stringify(conflictState),
		);

		const { createBookLoader } = await import("../../src/app/book-loader");
		const promptSpy = vi.fn(
			async (_c: PendingConflict) => "keep-local" as const,
		);
		const loader = createBookLoader({
			syncEngine,
			getCurrentWpm: () => 300,
			getWordsPerChunk: () => 2,
			onConflictPrompt: promptSpy,
			onBookLoaded: () => {},
		});

		await loader.loadDocumentBook(testBook);
		expect(promptSpy).toHaveBeenCalledTimes(1);
		const passedConflict = promptSpy.mock.calls[0]?.[0];
		expect(passedConflict?.localState.tokenIndex).toBe(8);
	});

	it("resets active reader state cleanly when the currently active book is deleted", async () => {
		const secondBook: DocumentBook = {
			id: "foliate:c2b3d4e5f6a78901234567890abcdef1",
			title: "Second Wiring Volume",
			author: "Author Two",
			format: "epub",
			byteSize: 1024,
			virtualLocations: 1,
			chapters: [],
			paragraphs: [
				{
					text: "Fallback volume paragraph for active deletion check.",
					locator: { kind: "cfi", cfi: "/6/2" },
				},
			],
		};

		await saveBook(secondBook);
		await loadDocumentBook(testBook);
		expect(getCurrentBookId()).toBe(testBookId);

		// Toggle to reader view via Escape while a book is active
		if (getActiveView() === "hub") {
			window.dispatchEvent(
				new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
			);
		}
		expect(getActiveView()).toBe("reader");

		getPlayer()?.play();
		await deleteBook(testBookId);
		await handleBookDeleted(testBookId);

		expect(getCurrentBookId()).toBe(secondBook.id);
		expect(getPlayer()?.getState().playing).toBe(false);

		await expect(
			saveProgress({
				bookId: getCurrentBookId(),
				chunkIndex: 0,
				tokenIndex: 0,
				locator: { kind: "cfi", cfi: "" },
				wpm: 300,
				lastReadAt: Date.now(),
			}),
		).resolves.not.toThrow();

		// Delete the sole remaining book: reader clears without resurrecting any sample book
		await deleteBook(secondBook.id);
		await handleBookDeleted(secondBook.id);
		expect(getCurrentBookId()).toBe("");
		expect(getPlayer()?.getState().playing).toBe(false);
		expect(getPlayer()?.getState().chunk).toBeUndefined();
		expect(await listBooks()).toEqual([]);
		expect(getActiveView()).toBe("hub");
	});
});
