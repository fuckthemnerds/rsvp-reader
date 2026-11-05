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
      // Dynamic import to prevent bundler errors when @tauri-apps/plugin-sql is optional in tests
      const dynamicImport = new Function('specifier', 'return import(specifier)');
      const mod = (await dynamicImport('@tauri-apps/plugin-sql')) as {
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

let activeDriver: SqlDriver | null = null;

export function setSqlDriverForTesting(driver: SqlDriver | null): void {
  activeDriver = driver;
}

/**
 * Returns the active SqlDriver singleton.
 * Uses TauriSqlDriver in Tauri environment and NodeSqliteDriver in Vitest/Node.
 */
export function getSqlDriver(): SqlDriver {
  if (activeDriver) {
    return activeDriver;
  }

  if (isTauriEnvironment()) {
    activeDriver = new TauriSqlDriver('sqlite:rsvp.db');
  } else {
    activeDriver = new NodeSqliteDriver(':memory:');
  }
  return activeDriver;
}
