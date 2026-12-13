// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Schema migrations for RSVP Reader SQLite database.
 */

import { tokenizeParagraphs } from "../engine/tokenize";
import type { Paragraph } from "../ingest/types";
import type { SqlDriver } from "./driver";

export interface Migration {
	readonly version: number;
	readonly name: string;
	readonly statements: readonly string[];
}

export const MIGRATIONS: readonly Migration[] = [
	{
		version: 1,
		name: "initial_schema",
		statements: [
			`CREATE TABLE IF NOT EXISTS books (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        author TEXT NOT NULL,
        format TEXT NOT NULL,
        byte_size INTEGER NOT NULL,
        virtual_locations INTEGER NOT NULL,
        paragraphs TEXT NOT NULL,
        added_at INTEGER NOT NULL,
        last_read_at INTEGER NOT NULL
      );`,
			`CREATE INDEX IF NOT EXISTS idx_books_last_read ON books(last_read_at DESC);`,
			`CREATE TABLE IF NOT EXISTS progress (
        book_id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
        chunk_index INTEGER NOT NULL,
        token_index INTEGER NOT NULL,
        locator TEXT NOT NULL,
        wpm INTEGER NOT NULL,
        last_read_at INTEGER NOT NULL
      );`,
			`CREATE TABLE IF NOT EXISTS annotations (
        id TEXT PRIMARY KEY,
        book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        start_token INTEGER NOT NULL,
        end_token INTEGER NOT NULL,
        locator TEXT NOT NULL,
        color TEXT NOT NULL,
        note TEXT,
        selected_text TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER
      );`,
			`CREATE INDEX IF NOT EXISTS idx_annotations_book_id ON annotations(book_id);`,
			`CREATE TABLE IF NOT EXISTS analytics_sessions (
        id TEXT PRIMARY KEY,
        book_id TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        duration_seconds INTEGER NOT NULL,
        words_read INTEGER NOT NULL,
        wpm INTEGER NOT NULL
      );`,
			`CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );`,
		],
	},
	{
		version: 2,
		name: "add_book_chapters",
		statements: [
			"ALTER TABLE books ADD COLUMN chapters TEXT NOT NULL DEFAULT '[]';",
		],
	},
	{
		version: 3,
		name: "add_book_counts",
		statements: [
			"ALTER TABLE books ADD COLUMN paragraph_count INTEGER NOT NULL DEFAULT 0;",
			"ALTER TABLE books ADD COLUMN token_count INTEGER NOT NULL DEFAULT 0;",
		],
	},
	{
		version: 4,
		name: "remove_sample_primer_book",
		statements: [
			"DELETE FROM books WHERE id = 'sample-primer';",
			"DELETE FROM analytics_sessions WHERE book_id = 'sample-primer';",
		],
	},
];

/**
 * Populates `paragraph_count` / `token_count` for rows written before
 * migration v3 (or by older builds). Runs once per upgrade; tokenizing is the
 * only exact way to get the same token indexes the reader uses.
 */
async function backfillBookCounts(driver: SqlDriver): Promise<void> {
	try {
		const rows = await driver.select<Array<{ id: string; paragraphs: string }>>(
			"SELECT id, paragraphs FROM books WHERE paragraph_count = 0 AND token_count = 0;",
		);
		for (const row of rows) {
			let paragraphs: readonly Paragraph[];
			try {
				const parsed: unknown = JSON.parse(row.paragraphs);
				if (!Array.isArray(parsed)) continue;
				paragraphs = parsed as Paragraph[];
			} catch {
				continue;
			}
			await driver.execute(
				"UPDATE books SET paragraph_count = ?, token_count = ? WHERE id = ?;",
				[paragraphs.length, tokenizeParagraphs(paragraphs).length, row.id],
			);
		}
	} catch {
		// Counts are best-effort; dashboard degrades when they are missing.
	}
}

/**
 * Runs pending schema migrations against the given driver.
 */
export async function runMigrations(driver: SqlDriver): Promise<void> {
	await driver.execute("PRAGMA foreign_keys = ON;");

	// WAL keeps readers from blocking the writer. Some drivers reject
	// row-returning pragmas (or run on read-only media), so failure is benign.
	try {
		await driver.execute("PRAGMA journal_mode = WAL;");
	} catch {
		// Ignore: fall back to the driver's default journal mode.
	}

	await driver.execute(`
    CREATE TABLE IF NOT EXISTS _migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

	const appliedRows = await driver.select<Array<{ version: number }>>(
		"SELECT version FROM _migrations ORDER BY version ASC;",
	);
	const appliedVersions = new Set(appliedRows.map((r) => r.version));

	for (const migration of MIGRATIONS) {
		if (!appliedVersions.has(migration.version)) {
			await driver.execute("BEGIN TRANSACTION;");
			try {
				for (const statement of migration.statements) {
					await driver.execute(statement);
				}
				await driver.execute(
					"INSERT OR IGNORE INTO _migrations (version, name, applied_at) VALUES (?, ?, ?);",
					[migration.version, migration.name, Date.now()],
				);
				await driver.execute("COMMIT;");
			} catch (err) {
				try {
					await driver.execute("ROLLBACK;");
				} catch {
					// Ignore rollback failure
				}
				throw err;
			}
		}
	}

	await backfillBookCounts(driver);
}
