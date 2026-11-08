/**
 * SQLite driver abstraction for RSVP Reader.
 *
 * Provides a unified interface across:
 * - Vitest test suite via Node 24 native `node:sqlite` (DatabaseSync)
 * - Tauri runtime via `@tauri-apps/plugin-sql`
 */

import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';

export interface SqlDriver {
  execute(query: string, bindValues?: unknown[]): Promise<{ rowsAffected: number; lastInsertId: number }>;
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

  constructor(dbPath: string = ':memory:') {
    this.dbPath = dbPath;
  }

  private async getDb(): Promise<DatabaseSyncType> {
    if (!this.db) {
      const { DatabaseSync } = await import('node:sqlite');
      this.db = new DatabaseSync(this.dbPath, { enableForeignKeyConstraints: true });
      this.db.exec('PRAGMA foreign_keys = ON;');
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
  execute(query: string, bindValues?: unknown[]): Promise<{ rowsAffected: number; lastInsertId: number }>;
  select<T>(query: string, bindValues?: unknown[]): Promise<T>;
  close(): Promise<boolean>;
}

/**
 * Driver implementation using `@tauri-apps/plugin-sql`.
 * Dynamically imported to avoid build/test errors when running in Node.js.
 */
export class TauriSqlDriver implements SqlDriver {
  private db: TauriDatabase | null = null;
  private readonly dbPath: string;

  constructor(dbPath: string = 'sqlite:rsvp.db') {
    this.dbPath = dbPath;
  }

  private async getDb(): Promise<TauriDatabase> {
    if (!this.db) {
      const mod = (await import('@tauri-apps/plugin-sql')) as unknown as {
        default?: { load(path: string): Promise<TauriDatabase> };
        load?(path: string): Promise<TauriDatabase>;
      };
      const loadFn = mod.default?.load ?? mod.load;
      if (!loadFn) {
        throw new Error('Failed to load @tauri-apps/plugin-sql: load function not found');
      }
      this.db = await loadFn(this.dbPath);
      await this.db.execute('PRAGMA foreign_keys = ON;');
    }
    return this.db;
  }

  async execute(
    query: string,
    bindValues?: unknown[],
  ): Promise<{ rowsAffected: number; lastInsertId: number }> {
    const db = await this.getDb();
    const res = await db.execute(query, bindValues);
    return {
      rowsAffected: res.rowsAffected ?? 0,
      lastInsertId: res.lastInsertId ?? 0,
    };
  }

  async select<T>(query: string, bindValues?: unknown[]): Promise<T> {
    const db = await this.getDb();
    return db.select<T>(query, bindValues);
  }

  async close(): Promise<void> {
    if (this.db) {
      await this.db.close();
      this.db = null;
    }
  }
}

export function isTauriEnvironment(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI_IPC__' in window)
  );
}

export function isNodeEnvironment(): boolean {
  if (typeof process !== 'undefined' && typeof process.versions?.node === 'string') {
    if (typeof window === 'undefined') {
      return true;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string' && navigator.userAgent.includes('jsdom')) {
      return true;
    }
  }
  return false;
}

/**
 * Driver implementation using `sql.js` (WebAssembly SQLite) for standard web browsers.
 * Loads the local `/sql-wasm.wasm` binary and runs 100% offline.
 */
interface SqlJsDatabase {
  run(query: string, params?: unknown[]): void;
  getRowsModified?(): number;
  prepare(query: string): {
    bind(params: unknown[]): void;
    step(): boolean;
    getAsObject(): Record<string, unknown>;
    free(): void;
  };
  close(): void;
}

export class SqlJsDriver implements SqlDriver {
  private db: SqlJsDatabase | null = null;
  private initPromise: Promise<SqlJsDatabase> | null = null;

  private async getDb(): Promise<SqlJsDatabase> {
    if (this.db) return this.db;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const initSqlJsMod = await import('sql.js');
        const initSqlJs = initSqlJsMod.default || initSqlJsMod;
        const SQL = await initSqlJs({
          locateFile: () => '/sql-wasm.wasm',
        });
        const instance = new SQL.Database();
        instance.run('PRAGMA foreign_keys = ON;');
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
    const args = (bindValues ?? []) as unknown[];
    db.run(query, args);
    const rowsAffected = typeof db.getRowsModified === 'function' ? db.getRowsModified() : 0;
    return { rowsAffected, lastInsertId: 0 };
  }

  async select<T>(query: string, bindValues?: unknown[]): Promise<T> {
    const db = await this.getDb();
    const args = (bindValues ?? []) as unknown[];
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
      (this.db as { close: () => void }).close();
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
    activeDriver = new TauriSqlDriver('sqlite:rsvp.db');
  } else if (isNodeEnvironment()) {
    activeDriver = new NodeSqliteDriver(':memory:');
  } else {
    activeDriver = new SqlJsDriver();
  }
  return activeDriver;
}
