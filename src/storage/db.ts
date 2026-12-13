// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * SQLite storage layer for the RSVP Reader library.
 *
 * Stores full DocumentBooks, reading progress, and catalog metadata.
 * Uses typed SqlDriver abstraction across Tauri runtime and Vitest test suite.
 */

import { tokenizeParagraphs } from "../engine/tokenize";
import type { SourceLocator } from "../engine/types";
import type { DocumentBook } from "../ingest/types";
import {
	getSqlDriver,
	NodeSqliteDriver,
	type SqlDriver,
	setSqlDriverForTesting,
} from "./driver";
import { runMigrations } from "./migrations";

export interface BookSummary {
	readonly id: string;
	readonly title: string;
	readonly author: string;
	readonly format: DocumentBook["format"];
	readonly byteSize: number;
	readonly virtualLocations: number;
	/** Stored paragraph count (migration v3); avoids parsing the full book. */
	readonly paragraphCount: number;
	/** Stored token count (migration v3); used for token-based progress. */
	readonly tokenCount: number;
	readonly addedAt: number;
	readonly lastReadAt: number;
}

export interface ReadingProgressRecord {
	readonly bookId: string;
	readonly chunkIndex: number;
	readonly tokenIndex?: number;
	readonly locator: SourceLocator;
	readonly wpm: number;
	readonly lastReadAt: number;
}

export interface StoredBookRecord extends DocumentBook {
	readonly addedAt: number;
	readonly lastReadAt: number;
	/** Stored paragraph count (migration v3). */
	readonly paragraphCount?: number;
	/** Stored token count (migration v3). */
	readonly tokenCount?: number;
}

export type HighlightColor = "yellow" | "green" | "blue" | "pink" | "purple";

export interface Annotation {
	readonly id: string;
	readonly bookId: string;
	readonly startToken: number;
	readonly endToken: number;
	readonly locator: SourceLocator;
	readonly color: HighlightColor;
	readonly note?: string;
	readonly selectedText: string;
	readonly createdAt: number;
	readonly updatedAt: number;
	readonly deletedAt?: number;
}

const migrationPromises = new WeakMap<SqlDriver, Promise<void>>();

export async function getDbDriver(): Promise<SqlDriver> {
	const driver = getSqlDriver();
	let promise = migrationPromises.get(driver);
	if (!promise) {
		promise = runMigrations(driver).catch((err) => {
			migrationPromises.delete(driver);
			throw err;
		});
		migrationPromises.set(driver, promise);
	}
	await promise;
	return driver;
}

/** Reset database instance for testing. */
export function resetDbForTesting(customDriver?: SqlDriver): void {
	const driver = customDriver ?? new NodeSqliteDriver(":memory:");
	setSqlDriverForTesting(driver);
}

function parseChaptersJson(
	raw: string | null | undefined,
): DocumentBook["chapters"] {
	if (!raw) return [];
	try {
		const parsed: unknown = JSON.parse(raw);
		return Array.isArray(parsed) ? (parsed as DocumentBook["chapters"]) : [];
	} catch {
		return [];
	}
}

/** Save or update a book in SQLite. */
export async function saveBook(book: DocumentBook): Promise<void> {
	const driver = await getDbDriver();
	const existing = await driver.select<Array<{ added_at: number }>>(
		"SELECT added_at FROM books WHERE id = ?;",
		[book.id],
	);

	const now = Date.now();
	const addedAt = existing[0]?.added_at ?? now;
	const paragraphCount = book.paragraphs.length;
	const tokenCount = tokenizeParagraphs(book.paragraphs).length;

	await driver.execute(
		`INSERT INTO books (
      id, title, author, format, byte_size, virtual_locations, chapters, paragraphs,
      paragraph_count, token_count, added_at, last_read_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      author = excluded.author,
      format = excluded.format,
      byte_size = excluded.byte_size,
      virtual_locations = excluded.virtual_locations,
      chapters = excluded.chapters,
      paragraphs = excluded.paragraphs,
      paragraph_count = excluded.paragraph_count,
      token_count = excluded.token_count,
      last_read_at = excluded.last_read_at;`,
		[
			book.id,
			book.title,
			book.author,
			book.format,
			book.byteSize,
			book.virtualLocations,
			JSON.stringify(book.chapters ?? []),
			JSON.stringify(book.paragraphs),
			paragraphCount,
			tokenCount,
			addedAt,
			now,
		],
	);
}

/** Retrieve a book by its foliate:<md5> ID. */
export async function getBook(id: string): Promise<StoredBookRecord | null> {
	const driver = await getDbDriver();
	const rows = await driver.select<
		Array<{
			id: string;
			title: string;
			author: string;
			format: DocumentBook["format"];
			byte_size: number;
			virtual_locations: number;
			chapters?: string | null;
			paragraphs: string;
			paragraph_count?: number | null;
			token_count?: number | null;
			added_at: number;
			last_read_at: number;
		}>
	>("SELECT * FROM books WHERE id = ?;", [id]);

	const row = rows[0];
	if (!row) return null;

	return {
		id: row.id,
		title: row.title,
		author: row.author,
		format: row.format,
		byteSize: row.byte_size,
		virtualLocations: row.virtual_locations,
		chapters: parseChaptersJson(row.chapters),
		paragraphs: JSON.parse(row.paragraphs) as DocumentBook["paragraphs"],
		paragraphCount: row.paragraph_count ?? 0,
		tokenCount: row.token_count ?? 0,
		addedAt: row.added_at,
		lastReadAt: row.last_read_at,
	};
}

/** List all books in the library ordered by last read (most recent first). */
export async function listBooks(): Promise<BookSummary[]> {
	const driver = await getDbDriver();
	const rows = await driver.select<
		Array<{
			id: string;
			title: string;
			author: string;
			format: DocumentBook["format"];
			byte_size: number;
			virtual_locations: number;
			paragraph_count: number;
			token_count: number;
			added_at: number;
			last_read_at: number;
		}>
	>(
		`SELECT id, title, author, format, byte_size, virtual_locations,
            paragraph_count, token_count, added_at, last_read_at
     FROM books
     ORDER BY last_read_at DESC;`,
	);

	return rows.map((r) => ({
		id: r.id,
		title: r.title,
		author: r.author,
		format: r.format,
		byteSize: r.byte_size,
		virtualLocations: r.virtual_locations,
		paragraphCount: r.paragraph_count ?? 0,
		tokenCount: r.token_count ?? 0,
		addedAt: r.added_at,
		lastReadAt: r.last_read_at,
	}));
}

/** List every stored reading progress row (single query, no per-book N+1). */
export async function listProgress(): Promise<ReadingProgressRecord[]> {
	const driver = await getDbDriver();
	const rows = await driver.select<
		Array<{
			book_id: string;
			chunk_index: number;
			token_index: number;
			locator: string;
			wpm: number;
			last_read_at: number;
		}>
	>("SELECT * FROM progress;");

	return rows.map((row) => ({
		bookId: row.book_id,
		chunkIndex: row.chunk_index,
		tokenIndex: row.token_index,
		locator: JSON.parse(row.locator) as SourceLocator,
		wpm: row.wpm,
		lastReadAt: row.last_read_at,
	}));
}

/** Delete a book, its progress, and its annotations from SQLite (cascade deletes children). */
export async function deleteBook(id: string): Promise<void> {
	const driver = await getDbDriver();
	await driver.execute("DELETE FROM books WHERE id = ?;", [id]);
}

/** Save reading progress for a book. */
export async function saveProgress(
	progress: ReadingProgressRecord,
): Promise<void> {
	const driver = await getDbDriver();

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
			progress.bookId,
			progress.chunkIndex,
			progress.tokenIndex ?? 0,
			JSON.stringify(progress.locator),
			progress.wpm,
			progress.lastReadAt,
		],
	);

	// Update lastReadAt on book record if book exists
	await driver.execute("UPDATE books SET last_read_at = ? WHERE id = ?;", [
		progress.lastReadAt,
		progress.bookId,
	]);
}

/** Get reading progress for a book. */
export async function getProgress(
	bookId: string,
): Promise<ReadingProgressRecord | null> {
	const driver = await getDbDriver();
	const rows = await driver.select<
		Array<{
			book_id: string;
			chunk_index: number;
			token_index: number;
			locator: string;
			wpm: number;
			last_read_at: number;
		}>
	>("SELECT * FROM progress WHERE book_id = ?;", [bookId]);

	const row = rows[0];
	if (!row) return null;

	return {
		bookId: row.book_id,
		chunkIndex: row.chunk_index,
		tokenIndex: row.token_index,
		locator: JSON.parse(row.locator) as SourceLocator,
		wpm: row.wpm,
		lastReadAt: row.last_read_at,
	};
}

/** Save or update an annotation. */
export async function saveAnnotation(annotation: Annotation): Promise<void> {
	const driver = await getDbDriver();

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
			annotation.id,
			annotation.bookId,
			annotation.startToken,
			annotation.endToken,
			JSON.stringify(annotation.locator),
			annotation.color,
			annotation.note ?? null,
			annotation.selectedText,
			annotation.createdAt,
			annotation.updatedAt,
			annotation.deletedAt ?? null,
		],
	);
}

function mapAnnotationRow(r: {
	id: string;
	book_id: string;
	start_token: number;
	end_token: number;
	locator: string;
	color: string;
	note: string | null;
	selected_text: string;
	created_at: number;
	updated_at: number;
	deleted_at: number | null;
}): Annotation {
	const base: Annotation = {
		id: r.id,
		bookId: r.book_id,
		startToken: r.start_token,
		endToken: r.end_token,
		locator: JSON.parse(r.locator) as SourceLocator,
		color: r.color as HighlightColor,
		selectedText: r.selected_text,
		createdAt: r.created_at,
		updatedAt: r.updated_at,
		...(r.note !== null ? { note: r.note } : {}),
		...(r.deleted_at !== null ? { deletedAt: r.deleted_at } : {}),
	};
	return base;
}

/** Get active annotations for a book (excluding soft-deleted ones). */
export async function getAnnotationsForBook(
	bookId: string,
): Promise<Annotation[]> {
	const driver = await getDbDriver();
	const rows = await driver.select<
		Array<{
			id: string;
			book_id: string;
			start_token: number;
			end_token: number;
			locator: string;
			color: string;
			note: string | null;
			selected_text: string;
			created_at: number;
			updated_at: number;
			deleted_at: number | null;
		}>
	>(
		"SELECT * FROM annotations WHERE book_id = ? AND deleted_at IS NULL ORDER BY start_token ASC;",
		[bookId],
	);

	return rows.map(mapAnnotationRow);
}

/** Get all annotations for a book including soft-deleted ones (for sync tombstones). */
export async function getAllAnnotationsForBookIncludingDeleted(
	bookId: string,
): Promise<Annotation[]> {
	const driver = await getDbDriver();
	const rows = await driver.select<
		Array<{
			id: string;
			book_id: string;
			start_token: number;
			end_token: number;
			locator: string;
			color: string;
			note: string | null;
			selected_text: string;
			created_at: number;
			updated_at: number;
			deleted_at: number | null;
		}>
	>("SELECT * FROM annotations WHERE book_id = ? ORDER BY start_token ASC;", [
		bookId,
	]);

	return rows.map(mapAnnotationRow);
}

/** Soft-delete or remove an annotation. Soft-deletion preserves tombstone for sync. */
export async function deleteAnnotation(
	id: string,
	hardDelete: boolean = false,
): Promise<void> {
	const driver = await getDbDriver();
	if (hardDelete) {
		await driver.execute("DELETE FROM annotations WHERE id = ?;", [id]);
	} else {
		const now = Date.now();
		await driver.execute(
			"UPDATE annotations SET deleted_at = ?, updated_at = ? WHERE id = ?;",
			[now, now, id],
		);
	}
}

/** Export entire library, progress, and annotations to a single JSON backup. */
export async function exportBackup(): Promise<string> {
	const driver = await getDbDriver();

	const bookRows = await driver.select<
		Array<{
			id: string;
			title: string;
			author: string;
			format: DocumentBook["format"];
			byte_size: number;
			virtual_locations: number;
			chapters?: string | null;
			paragraphs: string;
			paragraph_count?: number | null;
			token_count?: number | null;
			added_at: number;
			last_read_at: number;
		}>
	>("SELECT * FROM books ORDER BY added_at ASC;");

	const progressRows = await driver.select<
		Array<{
			book_id: string;
			chunk_index: number;
			token_index: number;
			locator: string;
			wpm: number;
			last_read_at: number;
		}>
	>("SELECT * FROM progress;");

	const annotationRows = await driver.select<
		Array<{
			id: string;
			book_id: string;
			start_token: number;
			end_token: number;
			locator: string;
			color: string;
			note: string | null;
			selected_text: string;
			created_at: number;
			updated_at: number;
			deleted_at: number | null;
		}>
	>("SELECT * FROM annotations;");

	const books: StoredBookRecord[] = bookRows.map((r) => ({
		id: r.id,
		title: r.title,
		author: r.author,
		format: r.format,
		byteSize: r.byte_size,
		virtualLocations: r.virtual_locations,
		chapters: parseChaptersJson(r.chapters),
		paragraphs: JSON.parse(r.paragraphs) as DocumentBook["paragraphs"],
		paragraphCount: r.paragraph_count ?? 0,
		tokenCount: r.token_count ?? 0,
		addedAt: r.added_at,
		lastReadAt: r.last_read_at,
	}));

	const progress: ReadingProgressRecord[] = progressRows.map((r) => ({
		bookId: r.book_id,
		chunkIndex: r.chunk_index,
		tokenIndex: r.token_index,
		locator: JSON.parse(r.locator) as SourceLocator,
		wpm: r.wpm,
		lastReadAt: r.last_read_at,
	}));

	const annotations: Annotation[] = annotationRows.map(mapAnnotationRow);

	const payload = {
		version: 2,
		exportedAt: Date.now(),
		books,
		progress,
		annotations,
	};

	return JSON.stringify(payload, null, 2);
}

function isValidBookId(id: unknown): id is string {
	return (
		typeof id === "string" &&
		id.length > 0 &&
		!id.includes("/") &&
		!id.includes("\\") &&
		!id.includes("..") &&
		!id.includes("\0")
	);
}

function isValidLocator(loc: unknown): loc is SourceLocator {
	if (!loc || typeof loc !== "object") return false;
	const o = loc as Record<string, unknown>;
	if (o.kind === "cfi") {
		return typeof o.cfi === "string";
	}
	if (o.kind === "pdf") {
		return (
			typeof o.page === "number" &&
			Number.isFinite(o.page) &&
			typeof o.charOffset === "number" &&
			Number.isFinite(o.charOffset)
		);
	}
	if (o.kind === "web-clip") {
		return (
			typeof o.url === "string" &&
			typeof o.charOffset === "number" &&
			Number.isFinite(o.charOffset)
		);
	}
	return false;
}

function isValidParagraph(p: unknown): boolean {
	if (!p || typeof p !== "object") return false;
	const o = p as Record<string, unknown>;
	return typeof o.text === "string" && isValidLocator(o.locator);
}

function isValidBook(b: unknown): b is StoredBookRecord {
	if (!b || typeof b !== "object") return false;
	const o = b as Record<string, unknown>;
	return (
		isValidBookId(o.id) &&
		typeof o.title === "string" &&
		Array.isArray(o.paragraphs) &&
		o.paragraphs.every(isValidParagraph) &&
		typeof o.format === "string"
	);
}

function isValidProgress(p: unknown): p is ReadingProgressRecord {
	if (!p || typeof p !== "object") return false;
	const o = p as Record<string, unknown>;
	return (
		isValidBookId(o.bookId) &&
		typeof o.chunkIndex === "number" &&
		Number.isFinite(o.chunkIndex) &&
		(o.tokenIndex === undefined ||
			(typeof o.tokenIndex === "number" && Number.isFinite(o.tokenIndex))) &&
		isValidLocator(o.locator) &&
		typeof o.wpm === "number" &&
		Number.isFinite(o.wpm) &&
		typeof o.lastReadAt === "number" &&
		Number.isFinite(o.lastReadAt)
	);
}

function isValidAnnotation(a: unknown): a is Annotation {
	if (!a || typeof a !== "object") return false;
	const o = a as Record<string, unknown>;
	return (
		typeof o.id === "string" &&
		o.id.length > 0 &&
		isValidBookId(o.bookId) &&
		typeof o.startToken === "number" &&
		Number.isFinite(o.startToken) &&
		typeof o.endToken === "number" &&
		Number.isFinite(o.endToken) &&
		isValidLocator(o.locator) &&
		typeof o.color === "string" &&
		typeof o.selectedText === "string" &&
		typeof o.createdAt === "number" &&
		Number.isFinite(o.createdAt) &&
		typeof o.updatedAt === "number" &&
		Number.isFinite(o.updatedAt) &&
		(o.deletedAt === undefined ||
			(typeof o.deletedAt === "number" && Number.isFinite(o.deletedAt)))
	);
}

/** Import a JSON backup into the library. */
export async function importBackup(jsonString: string): Promise<{
	importedBooks: number;
	importedProgress: number;
	importedAnnotations?: number;
}> {
	let parsed: { books?: unknown; progress?: unknown; annotations?: unknown };
	try {
		parsed = JSON.parse(jsonString) as {
			books?: unknown;
			progress?: unknown;
			annotations?: unknown;
		};
	} catch {
		throw new Error("Invalid backup: malformed JSON");
	}

	const books = Array.isArray(parsed.books)
		? parsed.books
		: parsed.books === undefined
			? []
			: null;
	const progress = Array.isArray(parsed.progress)
		? parsed.progress
		: parsed.progress === undefined
			? []
			: null;
	const annotations = Array.isArray(parsed.annotations)
		? parsed.annotations
		: parsed.annotations === undefined
			? []
			: null;
	if (books === null || progress === null || annotations === null) {
		throw new Error(
			"Invalid backup: books/progress/annotations must be arrays",
		);
	}

	for (const b of books) {
		if (!isValidBook(b))
			throw new Error("Invalid backup: malformed book record");
	}
	for (const p of progress) {
		if (!isValidProgress(p))
			throw new Error("Invalid backup: malformed progress record");
	}
	for (const a of annotations) {
		if (!isValidAnnotation(a))
			throw new Error("Invalid backup: malformed annotation record");
	}

	const driver = await getDbDriver();
	let bookCount = 0;
	let progCount = 0;
	let annoCount = 0;
	let inTx = false;

	try {
		await driver.execute("BEGIN TRANSACTION;");
		inTx = true;

		for (const b of books as StoredBookRecord[]) {
			await saveBook(b);
			bookCount += 1;
		}

		for (const p of progress as ReadingProgressRecord[]) {
			await saveProgress(p);
			progCount += 1;
		}

		for (const a of annotations as Annotation[]) {
			await saveAnnotation(a);
			annoCount += 1;
		}

		await driver.execute("COMMIT;");
		inTx = false;
	} catch (err) {
		if (inTx) {
			try {
				await driver.execute("ROLLBACK;");
			} catch {
				// Ignore rollback failure
			}
		}
		throw err;
	}

	return {
		importedBooks: bookCount,
		importedProgress: progCount,
		importedAnnotations: annoCount,
	};
}

/** Retrieve an application setting by key from app_settings table. */
export async function getAppSetting(key: string): Promise<string | null> {
	try {
		const driver = await getDbDriver();
		const rows = await driver.select<Array<{ value: string }>>(
			"SELECT value FROM app_settings WHERE key = ?;",
			[key],
		);
		return rows[0]?.value ?? null;
	} catch {
		return null;
	}
}

/** Retrieve an application setting parsed as a finite number, with fallback. */
export async function getAppSettingNumber(
	key: string,
	fallback: number,
): Promise<number> {
	const raw = await getAppSetting(key);
	if (raw === null) return fallback;
	const parsed = Number(raw);
	return Number.isFinite(parsed) ? parsed : fallback;
}

/** Store or update an application setting in app_settings table. */
export async function setAppSetting(key: string, value: string): Promise<void> {
	try {
		const driver = await getDbDriver();
		await driver.execute(
			"INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
			[key, value],
		);
	} catch {
		// ignore
	}
}
