// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentBook } from "../src/ingest/types";
import {
	type Annotation,
	deleteAnnotation,
	deleteBook,
	exportBackup,
	getAllAnnotationsForBookIncludingDeleted,
	getAnnotationsForBook,
	getBook,
	getDbDriver,
	getProgress,
	importBackup,
	listBooks,
	resetDbForTesting,
	type StoredBookRecord,
	saveAnnotation,
	saveBook,
	saveProgress,
} from "../src/storage/db";
import { type SqlDriver, TauriSqlDriver } from "../src/storage/driver";

describe("SQLite Library Storage", () => {
	beforeEach(() => {
		resetDbForTesting();
	});

	afterEach(() => {
		resetDbForTesting();
	});

	const sampleBook: DocumentBook = {
		id: "foliate:1234567890abcdef1234567890abcdef",
		title: "The Art of Speed Reading",
		author: "Author Name",
		format: "epub",
		byteSize: 150000,
		virtualLocations: 100,
		chapters: [
			{
				id: "c1",
				title: "Chapter 1",
				paragraphs: [
					{
						text: "Sample paragraph text.",
						locator: { kind: "cfi", cfi: "/6/2" },
					},
				],
				locator: { kind: "cfi", cfi: "/6/2" },
			},
		],
		paragraphs: [
			{ text: "Sample paragraph text.", locator: { kind: "cfi", cfi: "/6/2" } },
		],
	};

	it("saves and retrieves a book", async () => {
		await saveBook(sampleBook);
		const retrieved = await getBook(sampleBook.id);
		expect(retrieved).not.toBeNull();
		expect(retrieved?.id).toBe(sampleBook.id);
		expect(retrieved?.title).toBe(sampleBook.title);
		expect(retrieved?.paragraphs).toHaveLength(1);
		expect(retrieved?.chapters).toEqual(sampleBook.chapters);
		expect(typeof (retrieved as StoredBookRecord).addedAt).toBe("number");
	});

	it("lists book summaries sorted by lastReadAt", async () => {
		await saveBook(sampleBook);
		const summaries = await listBooks();
		expect(summaries.length).toBeGreaterThan(0);
		expect(summaries[0]?.id).toBe(sampleBook.id);
		expect(summaries[0]?.title).toBe(sampleBook.title);
	});

	it("persists and lists paragraph and token counts", async () => {
		await saveBook(sampleBook);

		const summaries = await listBooks();
		expect(summaries[0]?.paragraphCount).toBe(1);
		expect(summaries[0]?.tokenCount).toBe(3); // "Sample paragraph text."

		const retrieved = await getBook(sampleBook.id);
		expect(retrieved?.paragraphCount).toBe(1);
		expect(retrieved?.tokenCount).toBe(3);
	});

	it("backfills counts for books written before migration v3", async () => {
		const { runMigrations } = await import("../src/storage/migrations");
		const driver = await getDbDriver();
		await driver.execute(
			`INSERT INTO books (id, title, author, format, byte_size, virtual_locations, paragraphs, added_at, last_read_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
			[
				"legacy-book",
				"Legacy",
				"Author",
				"epub",
				10,
				1,
				JSON.stringify([
					{ text: "One two three four", locator: { kind: "cfi", cfi: "/1" } },
					{ text: "Five six", locator: { kind: "cfi", cfi: "/2" } },
				]),
				1,
				2,
			],
		);

		await runMigrations(driver);

		const rows = await driver.select<
			Array<{ paragraph_count: number; token_count: number }>
		>("SELECT paragraph_count, token_count FROM books WHERE id = ?;", [
			"legacy-book",
		]);
		expect(rows[0]?.paragraph_count).toBe(2);
		expect(rows[0]?.token_count).toBe(6);
	});

	it("reads numeric app settings with fallback", async () => {
		const { getAppSettingNumber, setAppSetting } = await import(
			"../src/storage/db"
		);
		expect(await getAppSettingNumber("missing_key", 300)).toBe(300);
		await setAppSetting("default_starting_wpm", "420");
		expect(await getAppSettingNumber("default_starting_wpm", 300)).toBe(420);
		await setAppSetting("default_starting_wpm", "not-a-number");
		expect(await getAppSettingNumber("default_starting_wpm", 300)).toBe(300);
	});

	it("saves and retrieves reading progress", async () => {
		await saveBook(sampleBook);
		await saveProgress({
			bookId: sampleBook.id,
			chunkIndex: 5,
			tokenIndex: 15,
			locator: { kind: "cfi", cfi: "/6/2!/4/2" },
			wpm: 350,
			lastReadAt: Date.now(),
		});

		const prog = await getProgress(sampleBook.id);
		expect(prog).not.toBeNull();
		expect(prog?.chunkIndex).toBe(5);
		expect(prog?.tokenIndex).toBe(15);
		expect(prog?.wpm).toBe(350);
	});

	it("exports and imports a full backup", async () => {
		await saveBook(sampleBook);
		await saveProgress({
			bookId: sampleBook.id,
			chunkIndex: 2,
			tokenIndex: 6,
			locator: { kind: "cfi", cfi: "/6/2" },
			wpm: 320,
			lastReadAt: Date.now(),
		});

		const backupJson = await exportBackup();
		expect(backupJson).toContain("The Art of Speed Reading");

		resetDbForTesting();
		const result = await importBackup(backupJson);
		expect(result.importedBooks).toBe(1);
		expect(result.importedProgress).toBe(1);

		const restored = await getBook(sampleBook.id);
		expect(restored?.chapters).toEqual(sampleBook.chapters);
	});

	it("rejects malformed backup entries", async () => {
		await expect(importBackup("{not json")).rejects.toThrow();
		await expect(
			importBackup(JSON.stringify({ books: [{ id: 123 }], progress: [] })),
		).rejects.toThrow();
		await expect(
			importBackup(
				JSON.stringify({
					books: [],
					progress: [{ bookId: "x", chunkIndex: "bad" }],
				}),
			),
		).rejects.toThrow();
	});

	it("deletes a book and its progress", async () => {
		await saveBook(sampleBook);
		await saveProgress({
			bookId: sampleBook.id,
			chunkIndex: 1,
			tokenIndex: 2,
			locator: { kind: "cfi", cfi: "/6/2" },
			wpm: 300,
			lastReadAt: Date.now(),
		});
		await deleteBook(sampleBook.id);
		const retrieved = await getBook(sampleBook.id);
		expect(retrieved).toBeNull();
		const prog = await getProgress(sampleBook.id);
		expect(prog).toBeNull();
	});

	it("saves, retrieves, updates, and soft-deletes annotations", async () => {
		await saveBook(sampleBook);

		const anno1: Annotation = {
			id: "anno-1",
			bookId: sampleBook.id,
			startToken: 2,
			endToken: 4,
			locator: { kind: "cfi", cfi: "/6/2" },
			color: "yellow",
			note: "Key insight",
			selectedText: "paragraph text",
			createdAt: 1000,
			updatedAt: 1000,
		};

		const anno2: Annotation = {
			id: "anno-2",
			bookId: sampleBook.id,
			startToken: 0,
			endToken: 1,
			locator: { kind: "cfi", cfi: "/6/2" },
			color: "green",
			selectedText: "Sample",
			createdAt: 1001,
			updatedAt: 1001,
		};

		await saveAnnotation(anno1);
		await saveAnnotation(anno2);

		// Active annotations sorted by startToken (anno2 start 0 before anno1 start 2)
		const active = await getAnnotationsForBook(sampleBook.id);
		expect(active).toHaveLength(2);
		expect(active[0]?.id).toBe("anno-2");
		expect(active[1]?.id).toBe("anno-1");
		expect(active[1]?.note).toBe("Key insight");

		// Soft delete anno1
		await deleteAnnotation("anno-1");
		const remainingActive = await getAnnotationsForBook(sampleBook.id);
		expect(remainingActive).toHaveLength(1);
		expect(remainingActive[0]?.id).toBe("anno-2");

		// Including deleted
		const all = await getAllAnnotationsForBookIncludingDeleted(sampleBook.id);
		expect(all).toHaveLength(2);
		const deletedAnno = all.find((a) => a.id === "anno-1");
		expect(deletedAnno?.deletedAt).toBeDefined();

		// Export includes annotations
		const backupJson = await exportBackup();
		expect(backupJson).toContain("anno-2");
	});

	it("saves annotations on a plain-text book after saving the book", async () => {
		const textBook: DocumentBook = {
			id: "foliate:textbook000000000000000000000001",
			title: "Plain Text Notes Fixture",
			author: "Fixture Author",
			format: "text",
			byteSize: 128,
			virtualLocations: 1,
			chapters: [
				{
					id: "ch-1",
					title: "Chapter 1",
					locator: { kind: "cfi", cfi: "/6/2" },
					paragraphs: [
						{
							text: "Rapid presentation keeps gaze anchored.",
							locator: { kind: "cfi", cfi: "/6/2" },
						},
					],
				},
			],
			paragraphs: [
				{
					text: "Rapid presentation keeps gaze anchored.",
					locator: { kind: "cfi", cfi: "/6/2" },
				},
			],
		};
		await saveBook(textBook);
		const anno: Annotation = {
			id: "anno-text-book",
			bookId: textBook.id,
			startToken: 0,
			endToken: 1,
			locator: { kind: "cfi", cfi: "/6/2" },
			color: "yellow",
			selectedText: "Rapid presentation",
			createdAt: Date.now(),
			updatedAt: Date.now(),
		};
		await expect(saveAnnotation(anno)).resolves.not.toThrow();
		const active = await getAnnotationsForBook(textBook.id);
		expect(active).toHaveLength(1);
		expect(active[0]?.id).toBe("anno-text-book");
	});

	it("rejects annotation on non-existent book due to foreign key constraint", async () => {
		const anno: Annotation = {
			id: "anno-orphan",
			bookId: "non-existent-book-id",
			startToken: 0,
			endToken: 1,
			locator: { kind: "cfi", cfi: "/1/1" },
			color: "yellow",
			selectedText: "orphan",
			createdAt: Date.now(),
			updatedAt: Date.now(),
		};
		await expect(saveAnnotation(anno)).rejects.toThrow();
	});

	it("rolls back importBackup transaction atomically when a record violates constraints", async () => {
		const backupWithOrphanAnno = JSON.stringify({
			version: 2,
			books: [sampleBook],
			progress: [],
			annotations: [
				{
					id: "anno-bad-fk",
					bookId: "foliate:missing-book-0000000000000000",
					startToken: 0,
					endToken: 1,
					locator: { kind: "cfi", cfi: "/6/2" },
					color: "yellow",
					selectedText: "orphan",
					createdAt: 1000,
					updatedAt: 1000,
				},
			],
		});

		await expect(importBackup(backupWithOrphanAnno)).rejects.toThrow();
		expect(await listBooks()).toHaveLength(0);
	});

	it("deduplicates TauriSqlDriver init, serializes queries, and retries SQLITE_BUSY", async () => {
		let activeCalls = 0;
		let maxConcurrentCalls = 0;
		let selectAttempts = 0;
		const executedQueries: string[] = [];

		const loadFn = vi.fn(async () => {
			await new Promise<void>((r) => setTimeout(r, 15));
			return {
				async execute(query: string) {
					activeCalls += 1;
					maxConcurrentCalls = Math.max(maxConcurrentCalls, activeCalls);
					executedQueries.push(query);
					await new Promise<void>((r) => setTimeout(r, 5));
					activeCalls -= 1;
					return { rowsAffected: 1, lastInsertId: 1 };
				},
				async select<T>() {
					activeCalls += 1;
					maxConcurrentCalls = Math.max(maxConcurrentCalls, activeCalls);
					try {
						selectAttempts += 1;
						if (selectAttempts === 1) {
							throw new Error(
								"error returned from database: (code: 5) database is locked",
							);
						}
						return [{ ok: 1 }] as T;
					} finally {
						activeCalls -= 1;
					}
				},
				async close() {
					return true;
				},
			};
		});

		const driver = new TauriSqlDriver("sqlite:rsvp.db", loadFn);
		const [execRes, selectRes] = await Promise.all([
			driver.execute("CREATE TABLE IF NOT EXISTS _migrations (version INT);"),
			driver.select<Array<{ ok: number }>>("SELECT 1 AS ok;"),
		]);

		expect(loadFn).toHaveBeenCalledTimes(1);
		expect(maxConcurrentCalls).toBe(1);
		expect(executedQueries).toContain("PRAGMA busy_timeout = 5000;");
		expect(executedQueries).toContain("PRAGMA foreign_keys = ON;");
		expect(execRes.rowsAffected).toBe(1);
		expect(selectRes).toEqual([{ ok: 1 }]);
		expect(selectAttempts).toBe(2);

		await driver.close();
	});

	it("does not permanently cache failed migration promise in getDbDriver", async () => {
		let failFirstExecute = true;
		const backing = new (
			await import("../src/storage/driver")
		).NodeSqliteDriver(":memory:");

		const flakyDriver: SqlDriver = {
			async execute(query, bindValues) {
				if (failFirstExecute) {
					failFirstExecute = false;
					throw new Error("transient lock");
				}
				return backing.execute(query, bindValues);
			},
			async select(query, bindValues) {
				return backing.select(query, bindValues);
			},
			async close() {
				return backing.close();
			},
		};

		resetDbForTesting(flakyDriver);
		await expect(getDbDriver()).rejects.toThrow("transient lock");
		const recovered = await getDbDriver();
		expect(recovered).toBe(flakyDriver);
		await backing.close();
	});

	it("rejects malformed backup records (missing locator, bad bookId, non-finite numbers) before touching DB", async () => {
		const missingLocatorBackup = JSON.stringify({
			version: 2,
			books: [
				{
					...sampleBook,
					paragraphs: [{ text: "hello world" }],
				},
			],
		});
		await expect(importBackup(missingLocatorBackup)).rejects.toThrow(
			"malformed book record",
		);

		const badBookIdBackup = JSON.stringify({
			version: 2,
			books: [{ ...sampleBook, id: "../evil" }],
		});
		await expect(importBackup(badBookIdBackup)).rejects.toThrow(
			"malformed book record",
		);

		const badProgressBackup = JSON.stringify({
			version: 2,
			books: [sampleBook],
			progress: [
				{
					bookId: sampleBook.id,
					chunkIndex: 0,
					wpm: 300,
					lastReadAt: 1000,
				},
			],
		});
		await expect(importBackup(badProgressBackup)).rejects.toThrow(
			"malformed progress record",
		);
		expect(await listBooks()).toHaveLength(0);
	});

	it("rolls back a failed migration inside a transaction so retry succeeds cleanly", async () => {
		const { NodeSqliteDriver } = await import("../src/storage/driver");
		const { runMigrations } = await import("../src/storage/migrations");
		const backing = new NodeSqliteDriver(":memory:");
		let failV2 = true;

		const flakyMigrationDriver: SqlDriver = {
			async execute(query, bindValues) {
				if (
					failV2 &&
					query.includes("ALTER TABLE") &&
					query.includes("paragraph_count")
				) {
					failV2 = false;
					throw new Error("simulated power loss");
				}
				return backing.execute(query, bindValues);
			},
			async select(query, bindValues) {
				return backing.select(query, bindValues);
			},
			async close() {
				return backing.close();
			},
		};

		await expect(runMigrations(flakyMigrationDriver)).rejects.toThrow(
			"simulated power loss",
		);
		// Retry should succeed without duplicate column errors
		await expect(runMigrations(flakyMigrationDriver)).resolves.toBeUndefined();
		await backing.close();
	});
});
