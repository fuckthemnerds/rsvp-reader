// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NodeSqliteDriver } from "../../src/storage/driver";
import { migrateLegacyDataToSqlite } from "../../src/storage/migrate-idb";
import { runMigrations } from "../../src/storage/migrations";

function createMockIndexedDB(data: {
	books?: Array<Record<string, unknown>>;
	progress?: Array<Record<string, unknown>>;
	annotations?: Array<Record<string, unknown>>;
}) {
	const stores = new Map<string, Array<Record<string, unknown>>>();
	if (data.books) stores.set("books", data.books);
	if (data.progress) stores.set("progress", data.progress);
	if (data.annotations) stores.set("annotations", data.annotations);

	const mockDb = {
		objectStoreNames: {
			contains: (name: string) => stores.has(name),
		},
		transaction: (_storeNames: string[]) => ({
			objectStore: (name: string) => ({
				getAll: () => {
					const req: {
						result?: unknown;
						onsuccess?: () => void;
						onerror?: () => void;
					} = {};
					setTimeout(() => {
						req.result = stores.get(name) ?? [];
						req.onsuccess?.();
					}, 0);
					return req;
				},
			}),
		}),
		close: () => {},
	};

	return {
		open: (_name: string) => {
			const req: {
				result?: unknown;
				onsuccess?: () => void;
				onerror?: () => void;
				onblocked?: () => void;
			} = {};
			setTimeout(() => {
				req.result = mockDb;
				req.onsuccess?.();
			}, 0);
			return req;
		},
	};
}

describe("Legacy IndexedDB and localStorage to SQLite Migration", () => {
	let driver: NodeSqliteDriver;
	const originalIndexedDb = globalThis.indexedDB;
	const originalLocalStorage = globalThis.localStorage;

	beforeEach(async () => {
		driver = new NodeSqliteDriver(":memory:");
		await runMigrations(driver);
	});

	afterEach(() => {
		(globalThis as unknown as { indexedDB: unknown }).indexedDB =
			originalIndexedDb;
		(globalThis as unknown as { localStorage: unknown }).localStorage =
			originalLocalStorage;
	});

	it("migrates books, progress, annotations, and analytics sessions into SQLite", async () => {
		const mockBooks = [
			{
				id: "foliate:11111111111111111111111111111111",
				title: "Legacy Book",
				author: "Legacy Author",
				format: "epub",
				byteSize: 12345,
				virtualLocations: 12,
				paragraphs: [{ text: "Para 1", locator: { kind: "cfi", cfi: "/6/2" } }],
				addedAt: 1000,
				lastReadAt: 2000,
			},
		];

		const mockProgress = [
			{
				bookId: "foliate:11111111111111111111111111111111",
				chunkIndex: 3,
				tokenIndex: 9,
				locator: { kind: "cfi", cfi: "/6/2" },
				wpm: 350,
				lastReadAt: 2000,
			},
		];

		const mockAnnotations = [
			{
				id: "anno-legacy-1",
				bookId: "foliate:11111111111111111111111111111111",
				startToken: 1,
				endToken: 2,
				locator: { kind: "cfi", cfi: "/6/2" },
				color: "yellow",
				note: "Important quote",
				selectedText: "Para",
				createdAt: 1500,
				updatedAt: 1500,
			},
		];

		(globalThis as unknown as { indexedDB: unknown }).indexedDB =
			createMockIndexedDB({
				books: mockBooks,
				progress: mockProgress,
				annotations: mockAnnotations,
			});

		const mockSessions = [
			{
				id: "session-legacy-1",
				bookId: "foliate:11111111111111111111111111111111",
				startedAt: 1000,
				durationSeconds: 60,
				wordsRead: 300,
				wpm: 300,
			},
		];

		(globalThis as unknown as { localStorage: unknown }).localStorage = {
			getItem: (key: string) =>
				key === "rsvp-reader-analytics" ? JSON.stringify(mockSessions) : null,
			setItem: () => {},
			removeItem: () => {},
			clear: () => {},
		};

		const result = await migrateLegacyDataToSqlite(driver);
		expect(result).not.toBeNull();
		expect(result?.books).toBe(1);
		expect(result?.progress).toBe(1);
		expect(result?.annotations).toBe(1);
		expect(result?.sessions).toBe(1);

		// Verify books table
		const books = await driver.select<Array<{ id: string; title: string }>>(
			"SELECT id, title FROM books;",
		);
		expect(books).toHaveLength(1);
		expect(books[0]?.id).toBe("foliate:11111111111111111111111111111111");
		expect(books[0]?.title).toBe("Legacy Book");

		// Verify progress table
		const progress = await driver.select<
			Array<{ book_id: string; chunk_index: number }>
		>("SELECT book_id, chunk_index FROM progress;");
		expect(progress).toHaveLength(1);
		expect(progress[0]?.chunk_index).toBe(3);

		// Verify annotations table
		const annos = await driver.select<Array<{ id: string; note: string }>>(
			"SELECT id, note FROM annotations;",
		);
		expect(annos).toHaveLength(1);
		expect(annos[0]?.note).toBe("Important quote");

		// Verify analytics sessions table
		const sessions = await driver.select<
			Array<{ id: string; words_read: number }>
		>("SELECT id, words_read FROM analytics_sessions;");
		expect(sessions).toHaveLength(1);
		expect(sessions[0]?.words_read).toBe(300);

		// Verify app_settings has 'idb_migrated' = '1'
		const settings = await driver.select<Array<{ value: string }>>(
			"SELECT value FROM app_settings WHERE key = 'idb_migrated';",
		);
		expect(settings).toHaveLength(1);
		expect(settings[0]?.value).toBe("1");

		// Subsequent migration call must be a no-op returning null
		const secondResult = await migrateLegacyDataToSqlite(driver);
		expect(secondResult).toBeNull();
	});

	it("safely handles missing indexedDB or localStorage without errors", async () => {
		(globalThis as unknown as { indexedDB: unknown }).indexedDB = undefined;
		(globalThis as unknown as { localStorage: unknown }).localStorage =
			undefined;

		const result = await migrateLegacyDataToSqlite(driver);
		expect(result).not.toBeNull();
		expect(result?.books).toBe(0);
		expect(result?.sessions).toBe(0);

		const settings = await driver.select<Array<{ value: string }>>(
			"SELECT value FROM app_settings WHERE key = 'idb_migrated';",
		);
		expect(settings[0]?.value).toBe("1");
	});

	it("skips orphaned progress and annotation rows without triggering foreign key failures", async () => {
		const validBookId = "foliate:22222222222222222222222222222222";
		const orphanBookId = "foliate:99999999999999999999999999999999";

		(globalThis as unknown as { indexedDB: unknown }).indexedDB =
			createMockIndexedDB({
				books: [
					{
						id: validBookId,
						title: "Valid Book",
						author: "Author",
						format: "epub",
						byteSize: 1000,
						virtualLocations: 1,
						paragraphs: [],
						addedAt: 1000,
						lastReadAt: 2000,
					},
				],
				progress: [
					{
						bookId: orphanBookId,
						chunkIndex: 9,
						tokenIndex: 27,
						locator: { kind: "cfi", cfi: "/6/4" },
						wpm: 420,
						lastReadAt: 3000,
					},
					{
						bookId: validBookId,
						chunkIndex: 2,
						tokenIndex: 6,
						locator: { kind: "cfi", cfi: "/6/2" },
						wpm: 320,
						lastReadAt: 2500,
					},
				],
				annotations: [
					{
						id: "anno-orphan",
						bookId: orphanBookId,
						startToken: 0,
						endToken: 1,
						locator: { kind: "cfi", cfi: "/6/4" },
						color: "yellow",
						note: "Orphan note",
						selectedText: "Orphan",
						createdAt: 1000,
						updatedAt: 1000,
					},
					{
						id: "anno-valid",
						bookId: validBookId,
						startToken: 0,
						endToken: 1,
						locator: { kind: "cfi", cfi: "/6/2" },
						color: "green",
						note: "Valid note",
						selectedText: "Valid",
						createdAt: 1000,
						updatedAt: 1000,
					},
				],
			});

		const result = await migrateLegacyDataToSqlite(driver);
		expect(result).toEqual({
			books: 1,
			progress: 1,
			annotations: 1,
			sessions: 0,
		});

		const progress = await driver.select<Array<{ book_id: string }>>(
			"SELECT book_id FROM progress;",
		);
		expect(progress).toEqual([{ book_id: validBookId }]);

		const annos = await driver.select<Array<{ id: string }>>(
			"SELECT id FROM annotations;",
		);
		expect(annos).toEqual([{ id: "anno-valid" }]);

		const settings = await driver.select<Array<{ value: string }>>(
			"SELECT value FROM app_settings WHERE key = 'idb_migrated';",
		);
		expect(settings[0]?.value).toBe("1");
	});

	it("skips legacy sample-primer book, progress, annotations, and analytics sessions", async () => {
		const validBookId = "foliate:33333333333333333333333333333333";

		(globalThis as unknown as { indexedDB: unknown }).indexedDB =
			createMockIndexedDB({
				books: [
					{
						id: "sample-primer",
						title: "The Visual Flow: Principles of Rapid Reading",
						author: "Cognitive Reading Institute",
						format: "text",
						byteSize: 1000,
						virtualLocations: 1,
						paragraphs: [],
						addedAt: 1000,
						lastReadAt: 2000,
					},
					{
						id: validBookId,
						title: "User Book",
						author: "User Author",
						format: "epub",
						byteSize: 2000,
						virtualLocations: 2,
						paragraphs: [],
						addedAt: 1100,
						lastReadAt: 2100,
					},
				],
				progress: [
					{
						bookId: "sample-primer",
						chunkIndex: 1,
						tokenIndex: 3,
						locator: { kind: "cfi", cfi: "/6/2" },
						wpm: 300,
						lastReadAt: 2000,
					},
					{
						bookId: validBookId,
						chunkIndex: 2,
						tokenIndex: 6,
						locator: { kind: "cfi", cfi: "/6/4" },
						wpm: 340,
						lastReadAt: 2100,
					},
				],
				annotations: [
					{
						id: "anno-primer",
						bookId: "sample-primer",
						startToken: 0,
						endToken: 1,
						locator: { kind: "cfi", cfi: "/6/2" },
						color: "yellow",
						selectedText: "Sample",
						createdAt: 1000,
						updatedAt: 1000,
					},
					{
						id: "anno-user",
						bookId: validBookId,
						startToken: 0,
						endToken: 1,
						locator: { kind: "cfi", cfi: "/6/4" },
						color: "green",
						selectedText: "User",
						createdAt: 1100,
						updatedAt: 1100,
					},
				],
			});

		const mockSessions = [
			{
				id: "session-primer",
				bookId: "sample-primer",
				startedAt: 1000,
				durationSeconds: 30,
				wordsRead: 150,
				wpm: 300,
			},
			{
				id: "session-user",
				bookId: validBookId,
				startedAt: 2000,
				durationSeconds: 60,
				wordsRead: 340,
				wpm: 340,
			},
		];

		(globalThis as unknown as { localStorage: unknown }).localStorage = {
			getItem: (key: string) =>
				key === "rsvp-reader-analytics" ? JSON.stringify(mockSessions) : null,
			setItem: () => {},
			removeItem: () => {},
			clear: () => {},
		};

		const result = await migrateLegacyDataToSqlite(driver);
		expect(result).toEqual({
			books: 1,
			progress: 1,
			annotations: 1,
			sessions: 1,
		});

		expect(await driver.select("SELECT id FROM books;")).toEqual([
			{ id: validBookId },
		]);
		expect(await driver.select("SELECT book_id FROM progress;")).toEqual([
			{ book_id: validBookId },
		]);
		expect(await driver.select("SELECT id FROM annotations;")).toEqual([
			{ id: "anno-user" },
		]);
		expect(
			await driver.select("SELECT id, book_id FROM analytics_sessions;"),
		).toEqual([{ id: "session-user", book_id: validBookId }]);
	});
});
