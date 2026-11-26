import { beforeEach, describe, expect, it } from "vitest";
import { NodeSqliteDriver } from "../../src/storage/driver";
import { runMigrations } from "../../src/storage/migrations";

describe("SQLite Storage with NodeSqliteDriver", () => {
	let driver: NodeSqliteDriver;

	beforeEach(async () => {
		driver = new NodeSqliteDriver(":memory:");
		await runMigrations(driver);
	});

	it("creates all required schema tables and indexes idempotently", async () => {
		// Check tables exist
		const tables = await driver.select<Array<{ name: string }>>(
			"SELECT name FROM sqlite_master WHERE type='table' ORDER BY name ASC;",
		);
		const tableNames = tables.map((t) => t.name);

		expect(tableNames).toContain("_migrations");
		expect(tableNames).toContain("books");
		expect(tableNames).toContain("progress");
		expect(tableNames).toContain("annotations");
		expect(tableNames).toContain("analytics_sessions");
		expect(tableNames).toContain("app_settings");

		// Check indexes exist
		const indexes = await driver.select<Array<{ name: string }>>(
			"SELECT name FROM sqlite_master WHERE type='index' ORDER BY name ASC;",
		);
		const indexNames = indexes.map((i) => i.name);
		expect(indexNames).toContain("idx_books_last_read");
		expect(indexNames).toContain("idx_annotations_book_id");

		// Running migrations again is idempotent
		await expect(runMigrations(driver)).resolves.not.toThrow();

		const migrationRecords = await driver.select<Array<{ version: number }>>(
			"SELECT version FROM _migrations ORDER BY version ASC;",
		);
		expect(migrationRecords).toHaveLength(3);
		expect(migrationRecords.map((m) => m.version)).toEqual([1, 2, 3]);

		const columns = await driver.select<Array<{ name: string }>>(
			"PRAGMA table_info(books);",
		);
		const columnNames = columns.map((c) => c.name);
		expect(columnNames).toContain("chapters");
		expect(columnNames).toContain("paragraph_count");
		expect(columnNames).toContain("token_count");
	});

	it("supports parameter binding for execute and select", async () => {
		const res = await driver.execute(
			`INSERT INTO books (
        id, title, author, format, byte_size, virtual_locations, paragraphs, added_at, last_read_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
			[
				"foliate:abc123",
				"Test Book",
				"Test Author",
				"epub",
				1024,
				10,
				JSON.stringify([
					{ text: "Hello", locator: { kind: "cfi", cfi: "/6/2" } },
				]),
				1000,
				2000,
			],
		);

		expect(res.rowsAffected).toBe(1);

		const rows = await driver.select<
			Array<{ id: string; title: string; author: string; byte_size: number }>
		>("SELECT id, title, author, byte_size FROM books WHERE id = ?;", [
			"foliate:abc123",
		]);

		expect(rows).toHaveLength(1);
		expect(rows[0]?.id).toBe("foliate:abc123");
		expect(rows[0]?.title).toBe("Test Book");
		expect(rows[0]?.author).toBe("Test Author");
		expect(rows[0]?.byte_size).toBe(1024);
	});

	it("enforces foreign key cascading delete on progress and annotations", async () => {
		// Insert parent book
		await driver.execute(
			`INSERT INTO books (
        id, title, author, format, byte_size, virtual_locations, paragraphs, added_at, last_read_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
			["book-parent", "Parent Book", "Author", "epub", 500, 5, "[]", 100, 200],
		);

		// Insert child progress
		await driver.execute(
			`INSERT INTO progress (
        book_id, chunk_index, token_index, locator, wpm, last_read_at
      ) VALUES (?, ?, ?, ?, ?, ?);`,
			[
				"book-parent",
				4,
				12,
				JSON.stringify({ kind: "cfi", cfi: "/2" }),
				300,
				200,
			],
		);

		// Insert child annotation
		await driver.execute(
			`INSERT INTO annotations (
        id, book_id, start_token, end_token, locator, color, note, selected_text, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
			[
				"anno-1",
				"book-parent",
				1,
				3,
				JSON.stringify({ kind: "cfi", cfi: "/2" }),
				"yellow",
				"A note",
				"text",
				100,
				100,
			],
		);

		// Verify presence
		const progBefore = await driver.select<Array<{ book_id: string }>>(
			"SELECT book_id FROM progress WHERE book_id = ?;",
			["book-parent"],
		);
		expect(progBefore).toHaveLength(1);

		const annoBefore = await driver.select<Array<{ id: string }>>(
			"SELECT id FROM annotations WHERE book_id = ?;",
			["book-parent"],
		);
		expect(annoBefore).toHaveLength(1);

		// Delete parent book
		const delRes = await driver.execute("DELETE FROM books WHERE id = ?;", [
			"book-parent",
		]);
		expect(delRes.rowsAffected).toBe(1);

		// Verify cascade deleted children
		const progAfter = await driver.select<Array<{ book_id: string }>>(
			"SELECT book_id FROM progress WHERE book_id = ?;",
			["book-parent"],
		);
		expect(progAfter).toHaveLength(0);

		const annoAfter = await driver.select<Array<{ id: string }>>(
			"SELECT id FROM annotations WHERE book_id = ?;",
			["book-parent"],
		);
		expect(annoAfter).toHaveLength(0);
	});

	it("queries ordered books and annotations by indexed columns", async () => {
		await driver.execute(
			`INSERT INTO books (
        id, title, author, format, byte_size, virtual_locations, paragraphs, added_at, last_read_at
      ) VALUES
        ('b1', 'Older', 'A', 'epub', 1, 1, '[]', 10, 100),
        ('b2', 'Newer', 'B', 'epub', 1, 1, '[]', 20, 500),
        ('b3', 'Middle', 'C', 'epub', 1, 1, '[]', 15, 300);`,
		);

		const orderedBooks = await driver.select<Array<{ id: string }>>(
			"SELECT id FROM books ORDER BY last_read_at DESC;",
		);
		expect(orderedBooks.map((b) => b.id)).toEqual(["b2", "b3", "b1"]);

		await driver.execute(
			`INSERT INTO annotations (
        id, book_id, start_token, end_token, locator, color, selected_text, created_at, updated_at
      ) VALUES
        ('a1', 'b2', 5, 6, '{}', 'blue', 'text1', 1, 1),
        ('a2', 'b1', 1, 2, '{}', 'green', 'text2', 1, 1),
        ('a3', 'b2', 2, 3, '{}', 'yellow', 'text3', 1, 1);`,
		);

		const b2Annos = await driver.select<
			Array<{ id: string; start_token: number }>
		>(
			"SELECT id, start_token FROM annotations WHERE book_id = ? ORDER BY start_token ASC;",
			["b2"],
		);
		expect(b2Annos.map((a) => a.id)).toEqual(["a3", "a1"]);
	});

	it("can close the driver cleanly", async () => {
		await expect(driver.close()).resolves.not.toThrow();
	});

	it("stores and retrieves app settings with upsert", async () => {
		await driver.execute(
			"INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
			["sync_folder", "/initial/path"],
		);
		let rows = await driver.select<Array<{ value: string }>>(
			"SELECT value FROM app_settings WHERE key = ?;",
			["sync_folder"],
		);
		expect(rows[0]?.value).toBe("/initial/path");

		// Update existing key
		await driver.execute(
			"INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
			["sync_folder", "/updated/path"],
		);
		rows = await driver.select<Array<{ value: string }>>(
			"SELECT value FROM app_settings WHERE key = ?;",
			["sync_folder"],
		);
		expect(rows[0]?.value).toBe("/updated/path");
	});
});
