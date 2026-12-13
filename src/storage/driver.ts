// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * SQLite driver abstraction for RSVP Reader.
 *
 * Provides a unified interface across:
 * - Vitest test suite via Node 24 native `node:sqlite` (DatabaseSync)
 * - Tauri runtime via `@tauri-apps/plugin-sql`
 */

import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";
import type { Database as SqlJsDatabase } from "sql.js";

export interface SqlDriver {
	execute(
		query: string,
		bindValues?: unknown[],
	): Promise<{ rowsAffected: number; lastInsertId: number }>;
	select<T>(query: string, bindValues?: unknown[]): Promise<T>;
	close(): Promise<void>;
}

/**
 * Driver implementation using Node 24 built-in `node:sqlite.DatabaseSync`.
 * Default storage is in-memory (':memory:').
 */
export class NodeSqliteDriver implements SqlDriver {
	private db: DatabaseSyncType | null = null;
	private readonly dbPath: string;

	constructor(dbPath: string = ":memory:") {
		this.dbPath = dbPath;
	}

	private async getDb(): Promise<DatabaseSyncType> {
		if (!this.db) {
			const { DatabaseSync } = await import("node:sqlite");
			this.db = new DatabaseSync(this.dbPath, {
				enableForeignKeyConstraints: true,
			});
			this.db.exec("PRAGMA foreign_keys = ON;");
		}
		return this.db;
	}

	async execute(
		query: string,
		bindValues?: unknown[],
	): Promise<{ rowsAffected: number; lastInsertId: number }> {
		const db = await this.getDb();
		const stmt = db.prepare(query);
		const args = (bindValues ?? []) as Parameters<typeof stmt.run>;
		const result = stmt.run(...args);
		return {
			rowsAffected: Number(result.changes),
			lastInsertId: Number(result.lastInsertRowid),
		};
	}

	async select<T>(query: string, bindValues?: unknown[]): Promise<T> {
		const db = await this.getDb();
		const stmt = db.prepare(query);
		const args = (bindValues ?? []) as Parameters<typeof stmt.all>;
		const rows = stmt.all(...args);
		return rows as T;
	}

	async close(): Promise<void> {
		if (this.db) {
			this.db.close();
			this.db = null;
		}
	}
}

interface TauriDatabase {
	execute(
		query: string,
		bindValues?: unknown[],
	): Promise<{ rowsAffected: number; lastInsertId: number }>;
	select<T>(query: string, bindValues?: unknown[]): Promise<T>;
	close(): Promise<boolean>;
}

export type TauriSqlLoader = (path: string) => Promise<TauriDatabase>;

function isSqliteBusyError(err: unknown): boolean {
	const msg =
		err instanceof Error
			? err.message
			: typeof err === "string"
				? err
				: String(err);
	const lower = msg.toLowerCase();
	return (
		lower.includes("database is locked") ||
		lower.includes("sqlite_busy") ||
		lower.includes("(code: 5)")
	);
}

async function runWithBusyRetry<T>(
	operation: () => Promise<T>,
	maxAttempts = 6,
): Promise<T> {
	let attempt = 0;
	while (true) {
		try {
			return await operation();
		} catch (err) {
			attempt += 1;
			if (attempt >= maxAttempts || !isSqliteBusyError(err)) {
				throw err;
			}
			const delayMs = Math.min(250, 20 * 2 ** (attempt - 1));
			await new Promise<void>((resolve) => {
				setTimeout(resolve, delayMs);
			});
		}
	}
}

async function loadTauriSqlLoader(): Promise<TauriSqlLoader> {
	const mod = (await import("@tauri-apps/plugin-sql")) as unknown as {
		default?: { load: TauriSqlLoader };
		load?: TauriSqlLoader;
	};
	const loadFn = mod.default?.load ?? mod.load;
	if (!loadFn) {
		throw new Error(
			"Failed to load @tauri-apps/plugin-sql: load function not found",
		);
	}
	return loadFn;
}

/**
 * Driver implementation using `@tauri-apps/plugin-sql`.
 * Dynamically imported to avoid build/test errors when running in Node.js.
 * Deduplicates connection initialization and serializes queries to prevent
 * concurrent SQLite pool write-lock contention (`SQLITE_BUSY` / code 5).
 */
export class TauriSqlDriver implements SqlDriver {
	private db: TauriDatabase | null = null;
	private initPromise: Promise<TauriDatabase> | null = null;
	private queue: Promise<void> = Promise.resolve();
	private readonly dbPath: string;
	private readonly customLoadFn: TauriSqlLoader | undefined;

	constructor(
		dbPath: string = "sqlite:rsvp.db",
		customLoadFn?: TauriSqlLoader,
	) {
		this.dbPath = dbPath;
		this.customLoadFn = customLoadFn;
	}

	private enqueue<T>(task: () => Promise<T>): Promise<T> {
		const next = this.queue.then(task, task);
		this.queue = next.then(
			() => undefined,
			() => undefined,
		);
		return next;
	}

	private async getDb(): Promise<TauriDatabase> {
		if (this.db) {
			return this.db;
		}
		if (!this.initPromise) {
			this.initPromise = (async () => {
				const loadFn = this.customLoadFn ?? (await loadTauriSqlLoader());
				const db = await runWithBusyRetry(() => loadFn(this.dbPath));
				await runWithBusyRetry(() => db.execute("PRAGMA busy_timeout = 5000;"));
				await runWithBusyRetry(() => db.execute("PRAGMA foreign_keys = ON;"));
				this.db = db;
				return db;
			})().catch((err) => {
				this.initPromise = null;
				this.db = null;
				throw err;
			});
		}
		return this.initPromise;
	}

	async execute(
		query: string,
		bindValues?: unknown[],
	): Promise<{ rowsAffected: number; lastInsertId: number }> {
		return this.enqueue(async () => {
			const db = await this.getDb();
			const res = await runWithBusyRetry(() => db.execute(query, bindValues));
			return {
				rowsAffected: res.rowsAffected ?? 0,
				lastInsertId: res.lastInsertId ?? 0,
			};
		});
	}

	async select<T>(query: string, bindValues?: unknown[]): Promise<T> {
		return this.enqueue(async () => {
			const db = await this.getDb();
			return runWithBusyRetry(() => db.select<T>(query, bindValues));
		});
	}

	async close(): Promise<void> {
		return this.enqueue(async () => {
			const pending = this.initPromise;
			const existing =
				this.db ?? (pending ? await pending.catch(() => null) : null);
			this.db = null;
			this.initPromise = null;
			if (existing) {
				await existing.close();
			}
		});
	}
}

export function isTauriEnvironment(): boolean {
	return (
		typeof window !== "undefined" &&
		("__TAURI_INTERNALS__" in window || "__TAURI_IPC__" in window)
	);
}

export function isNodeEnvironment(): boolean {
	if (
		typeof process !== "undefined" &&
		typeof process.versions?.node === "string"
	) {
		if (typeof window === "undefined") {
			return true;
		}
		if (
			typeof navigator !== "undefined" &&
			typeof navigator.userAgent === "string" &&
			navigator.userAgent.includes("jsdom")
		) {
			return true;
		}
	}
	return false;
}

/**
 * Driver implementation using `sql.js` (WebAssembly SQLite) for standard web browsers.
 * Loads the local `/sql-wasm.wasm` binary and runs 100% offline.
 */
export class SqlJsDriver implements SqlDriver {
	private db: SqlJsDatabase | null = null;
	private initPromise: Promise<SqlJsDatabase> | null = null;

	private async getDb(): Promise<SqlJsDatabase> {
		if (this.db) return this.db;
		if (!this.initPromise) {
			this.initPromise = (async () => {
				const initSqlJsMod = await import("sql.js");
				const initSqlJs = initSqlJsMod.default || initSqlJsMod;
				const SQL = await initSqlJs({
					locateFile: () => "/sql-wasm.wasm",
				});
				const instance = new SQL.Database();
				instance.run("PRAGMA foreign_keys = ON;");
				this.db = instance;
				return instance;
			})();
		}
		return this.initPromise;
	}

	async execute(
		query: string,
		bindValues?: unknown[],
	): Promise<{ rowsAffected: number; lastInsertId: number }> {
		const db = await this.getDb();
		const args = (bindValues ?? []) as unknown as (
			| number
			| string
			| Uint8Array
			| null
		)[];
		db.run(query, args);
		const rowsAffected =
			typeof (db as unknown as { getRowsModified?: () => number })
				.getRowsModified === "function"
				? (db as unknown as { getRowsModified: () => number }).getRowsModified()
				: 0;
		return { rowsAffected, lastInsertId: 0 };
	}

	async select<T>(query: string, bindValues?: unknown[]): Promise<T> {
		const db = await this.getDb();
		const args = (bindValues ?? []) as unknown as (
			| number
			| string
			| Uint8Array
			| null
		)[];
		const stmt = db.prepare(query);
		stmt.bind(args);
		const rows: unknown[] = [];
		while (stmt.step()) {
			rows.push(stmt.getAsObject());
		}
		stmt.free();
		return rows as T;
	}

	async close(): Promise<void> {
		if (this.db) {
			this.db.close();
			this.db = null;
			this.initPromise = null;
		}
	}
}

let activeDriver: SqlDriver | null = null;

export function setSqlDriverForTesting(driver: SqlDriver | null): void {
	activeDriver = driver;
}

/**
 * Returns the active SqlDriver singleton.
 * Uses TauriSqlDriver in Tauri environment, NodeSqliteDriver in Vitest/Node, and SqlJsDriver in browsers.
 */
export function getSqlDriver(): SqlDriver {
	if (activeDriver) {
		return activeDriver;
	}

	if (isTauriEnvironment()) {
		activeDriver = new TauriSqlDriver("sqlite:rsvp.db");
	} else if (isNodeEnvironment()) {
		activeDriver = new NodeSqliteDriver(":memory:");
	} else {
		activeDriver = new SqlJsDriver();
	}
	return activeDriver;
}
