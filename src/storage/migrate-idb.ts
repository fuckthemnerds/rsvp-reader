// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * One-time migration from legacy IndexedDB and localStorage to SQLite.
 */

import type { SqlDriver } from "./driver";

export interface MigrationResult {
	readonly books: number;
	readonly progress: number;
	readonly annotations: number;
	readonly sessions: number;
}

function readStoreAll<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
	return new Promise((resolve) => {
		try {
			const tx = db.transaction([storeName], "readonly");
			const store = tx.objectStore(storeName);
			const req = store.getAll();
			req.onsuccess = () => resolve((req.result as T[]) ?? []);
			req.onerror = () => resolve([]);
		} catch {
			resolve([]);
		}
	});
}

/**
 * Migrates existing data from IndexedDB ('rsvp-reader-db') and localStorage ('rsvp-reader-analytics')
 * to SQLite. Idempotent: sets 'idb_migrated' = '1' in app_settings and exits early on subsequent runs.
 */
export async function migrateLegacyDataToSqlite(
	driver: SqlDriver,
): Promise<MigrationResult | null> {
	// Check app_settings for key 'idb_migrated'
	const settings = await driver.select<Array<{ value: string }>>(
		"SELECT value FROM app_settings WHERE key = 'idb_migrated';",
	);
	if (settings.length > 0 && settings[0]?.value === "1") {
		return null;
	}

	let bookCount = 0;
	let progCount = 0;
	let annoCount = 0;
	let sessionCount = 0;

	const existingBooks = await driver.select<Array<{ id: string }>>(
		"SELECT id FROM books;",
	);
	const knownBookIds = new Set<string>(existingBooks.map((row) => row.id));

	// 1. Migrate from IndexedDB if available
	if (typeof indexedDB !== "undefined") {
		await new Promise<void>((resolve) => {
			let req: IDBOpenDBRequest;
			try {
				req = indexedDB.open("rsvp-reader-db");
			} catch {
				resolve();
				return;
			}

			req.onerror = () => resolve();
			req.onblocked = () => resolve();

			req.onsuccess = async () => {
				const db = req.result;
				try {
					// Migrate books
					if (db.objectStoreNames.contains("books")) {
						const books = await readStoreAll<Record<string, unknown>>(
							db,
							"books",
						);
						for (const b of books) {
							if (b && typeof b.id === "string") {
								if (b.id === "sample-primer") {
									continue;
								}
								try {
									await driver.execute(
										`INSERT INTO books (
                    id, title, author, format, byte_size, virtual_locations, paragraphs, added_at, last_read_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                  ON CONFLICT(id) DO UPDATE SET
                    title = excluded.title,
                    author = excluded.author,
                    format = excluded.format,
                    byte_size = excluded.byte_size,
                    virtual_locations = excluded.virtual_locations,
                    paragraphs = excluded.paragraphs,
                    last_read_at = excluded.last_read_at;`,
										[
											b.id,
											typeof b.title === "string" ? b.title : "",
											typeof b.author === "string" ? b.author : "",
											typeof b.format === "string" ? b.format : "epub",
											typeof b.byteSize === "number" ? b.byteSize : 0,
											typeof b.virtualLocations === "number"
												? b.virtualLocations
												: 0,
											JSON.stringify(
												Array.isArray(b.paragraphs) ? b.paragraphs : [],
											),
											typeof b.addedAt === "number" ? b.addedAt : Date.now(),
											typeof b.lastReadAt === "number"
												? b.lastReadAt
												: Date.now(),
										],
									);
									knownBookIds.add(b.id);
									bookCount += 1;
								} catch {
									// skip corrupted book row
								}
							}
						}
					}

					// Migrate progress
					if (db.objectStoreNames.contains("progress")) {
						const progress = await readStoreAll<Record<string, unknown>>(
							db,
							"progress",
						);
						for (const p of progress) {
							if (p && typeof p.bookId === "string") {
								if (!knownBookIds.has(p.bookId)) {
									continue;
								}
								try {
									await driver.execute(
										`INSERT INTO progress (
                    book_id, chunk_index, token_index, locator, wpm, last_read_at
                  ) VALUES (?, ?, ?, ?, ?, ?)
                  ON CONFLICT(book_id) DO UPDATE SET
                    chunk_index = excluded.chunk_index,
                    token_index = excluded.token_index,
                    locator = excluded.locator,
                    wpm = excluded.wpm,
                    last_read_at = excluded.last_read_at;`,
										[
											p.bookId,
											typeof p.chunkIndex === "number" ? p.chunkIndex : 0,
											typeof p.tokenIndex === "number" ? p.tokenIndex : 0,
											JSON.stringify(p.locator ?? {}),
											typeof p.wpm === "number" ? p.wpm : 300,
											typeof p.lastReadAt === "number"
												? p.lastReadAt
												: Date.now(),
										],
									);
									progCount += 1;
								} catch {
									// skip corrupted progress row
								}
							}
						}
					}

					// Migrate annotations
					if (db.objectStoreNames.contains("annotations")) {
						const annotations = await readStoreAll<Record<string, unknown>>(
							db,
							"annotations",
						);
						for (const a of annotations) {
							if (
								a &&
								typeof a.id === "string" &&
								typeof a.bookId === "string"
							) {
								if (!knownBookIds.has(a.bookId)) {
									continue;
								}
								try {
									await driver.execute(
										`INSERT INTO annotations (
                    id, book_id, start_token, end_token, locator, color, note, selected_text, created_at, updated_at, deleted_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                  ON CONFLICT(id) DO UPDATE SET
                    book_id = excluded.book_id,
                    start_token = excluded.start_token,
                    end_token = excluded.end_token,
                    locator = excluded.locator,
                    color = excluded.color,
                    note = excluded.note,
                    selected_text = excluded.selected_text,
                    created_at = excluded.created_at,
                    updated_at = excluded.updated_at,
                    deleted_at = excluded.deleted_at;`,
										[
											a.id,
											a.bookId,
											typeof a.startToken === "number" ? a.startToken : 0,
											typeof a.endToken === "number" ? a.endToken : 0,
											JSON.stringify(a.locator ?? {}),
											typeof a.color === "string" ? a.color : "yellow",
											typeof a.note === "string" ? a.note : null,
											typeof a.selectedText === "string" ? a.selectedText : "",
											typeof a.createdAt === "number"
												? a.createdAt
												: Date.now(),
											typeof a.updatedAt === "number"
												? a.updatedAt
												: Date.now(),
											typeof a.deletedAt === "number" ? a.deletedAt : null,
										],
									);
									annoCount += 1;
								} catch {
									// skip corrupted annotation row
								}
							}
						}
					}
				} catch {
					// Ignore corrupted legacy IndexedDB migration errors so startup never rejects unhandled
				} finally {
					db.close();
					resolve();
				}
			};
		});
	}

	// 2. Migrate from localStorage analytics if present
	if (typeof localStorage !== "undefined") {
		try {
			const raw = localStorage.getItem("rsvp-reader-analytics");
			if (raw) {
				const sessions = JSON.parse(raw);
				if (Array.isArray(sessions)) {
					for (const s of sessions) {
						if (
							s &&
							typeof s === "object" &&
							typeof s.id === "string" &&
							typeof s.bookId === "string"
						) {
							if (s.bookId === "sample-primer") {
								continue;
							}
							try {
								await driver.execute(
									`INSERT OR IGNORE INTO analytics_sessions (id, book_id, started_at, duration_seconds, words_read, wpm)
                 VALUES (?, ?, ?, ?, ?, ?);`,
									[
										s.id,
										s.bookId,
										typeof s.startedAt === "number" ? s.startedAt : Date.now(),
										typeof s.durationSeconds === "number"
											? s.durationSeconds
											: 0,
										typeof s.wordsRead === "number" ? s.wordsRead : 0,
										typeof s.wpm === "number" ? s.wpm : 300,
									],
								);
								sessionCount += 1;
							} catch {
								// skip corrupted session row
							}
						}
					}
				}
			}
		} catch {
			// ignore parse or storage errors
		}
	}

	// 3. Mark migration complete in app_settings
	await driver.execute(
		`INSERT INTO app_settings (key, value) VALUES ('idb_migrated', '1')
     ON CONFLICT(key) DO UPDATE SET value = '1';`,
	);

	return {
		books: bookCount,
		progress: progCount,
		annotations: annoCount,
		sessions: sessionCount,
	};
}
