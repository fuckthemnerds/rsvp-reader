/**
 * Sync engine — coordinates transports, conflict resolution, and auto-sync.
 *
 * - Auto-sync on pause/close (debounced)
 * - Timestamp-based conflict resolution (last write wins)
 * - Per-book state ≤ 15 KB
 */

import { LocalSyncTransport, createLocalTransport } from './local';
import { WebDavSyncTransport, createWebDavTransport } from './webdav';
import { GoogleDriveSyncTransport, createGoogleDriveTransport } from './gdrive';
import type {
  SyncState,
  SyncTransport,
  SyncResult,
  SyncError,
  SyncTransport as SyncTransportType,
  SyncTransportImpl,
  Bookmark,
} from './types';

/** Sync engine configuration. */
export interface SyncConfig {
  transport: SyncTransportType;
  autoSync: boolean;
  syncDebounceMs: number;
}

/** Default sync configuration. */
export const DEFAULT_SYNC_CONFIG: SyncConfig = {
  transport: { kind: 'local', path: '' },
  autoSync: true,
  syncDebounceMs: 1000,
};

/** Sync engine instance. */
export class SyncEngine {
  private transport: SyncTransportImpl;
  private autoSync: boolean;
  private syncDebounceMs: number;
  private pendingSync = new Map<string, ReturnType<typeof setTimeout>>();
  private lastKnownState = new Map<string, SyncState>();
  private latestState = new Map<string, SyncState>();
  private syncStatus: 'idle' | 'syncing' | 'success' | 'error' = 'idle';
  private lastError: SyncError | null = null;
  private lastFailedState: SyncState | null = null;

  constructor(config: Partial<SyncConfig> = {}) {
    this.autoSync = config.autoSync ?? DEFAULT_SYNC_CONFIG.autoSync;
    this.syncDebounceMs = config.syncDebounceMs ?? DEFAULT_SYNC_CONFIG.syncDebounceMs;

    // Initialize transport
    const transportConfig = config.transport ?? DEFAULT_SYNC_CONFIG.transport;
    switch (transportConfig.kind) {
      case 'local':
        this.transport = createLocalTransport(transportConfig.path);
        break;
      case 'webdav':
        this.transport = createWebDavTransport(
          transportConfig.url,
          transportConfig.username,
          transportConfig.password,
        );
        break;
      case 'gdrive':
        this.transport = createGoogleDriveTransport(transportConfig.accessToken);
        break;
    }
  }

  /** Set a new transport (for runtime config changes). */
  setTransport(config: SyncTransportType): void {
    switch (config.kind) {
      case 'local':
        this.transport = createLocalTransport(config.path);
        break;
      case 'webdav':
        this.transport = createWebDavTransport(config.url, config.username, config.password);
        break;
      case 'gdrive':
        this.transport = createGoogleDriveTransport(config.accessToken);
        break;
    }
  }

  /** Update auto-sync setting. */
  setAutoSync(enabled: boolean): void {
    this.autoSync = enabled;
  }

  /** Update debounce delay. */
  setDebounce(ms: number): void {
    this.syncDebounceMs = ms;
  }

  /** Load sync state for a book. */
  async load(bookId: string): Promise<SyncResult> {
    const result = await this.transport.read(bookId);
    if (result.ok) {
      this.lastKnownState.set(bookId, result.state);
      this.latestState.set(bookId, result.state);
    }
    return result;
  }

  /** Save sync state for a book (with conflict detection). */
  async save(state: SyncState): Promise<SyncResult> {
    this.syncStatus = 'syncing';
    this.lastError = null;
    // Load remote to check for conflicts
    const remote = await this.transport.read(state.bookId);
    if (remote.ok) {
      const local = this.lastKnownState.get(state.bookId);
      if (local && this.hasConflict(local, remote.state, state)) {
        // Last-write-wins based on lastModified
        if (remote.state.lastModified >= state.lastModified) {
          const err: SyncError = { kind: 'conflict', local: state, remote: remote.state };
          this.syncStatus = 'error';
          this.lastError = err;
          this.lastFailedState = state;
          return { ok: false, error: err };
        }
      }
    }

    this.latestState.set(state.bookId, state);
    const result = await this.transport.write(state);
    if (result.ok) {
      this.lastKnownState.set(state.bookId, state);
      this.syncStatus = 'success';
      this.lastFailedState = null;
    } else {
      this.syncStatus = 'error';
      if (!result.ok) this.lastError = result.error;
      this.lastFailedState = state;
    }
    return result;
  }

  /** Queue an auto-save (debounced). */
  queueSave(state: SyncState): void {
    this.latestState.set(state.bookId, state);
    if (!this.autoSync) return;
    const existing = this.pendingSync.get(state.bookId);
    if (existing) clearTimeout(existing);
    const timeout = setTimeout(() => {
      this.pendingSync.delete(state.bookId);
      this.save(state).catch(() => {}); // fire-and-forget
    }, this.syncDebounceMs);
    this.pendingSync.set(state.bookId, timeout);
  }

  /** Force immediate save (e.g., on close). */
  async flush(bookId?: string): Promise<void> {
    const ids = bookId ? [bookId] : Array.from(this.latestState.keys());
    for (const id of ids) {
      const timeout = this.pendingSync.get(id);
      if (timeout) {
        clearTimeout(timeout);
        this.pendingSync.delete(id);
      }
      const state = this.latestState.get(id) ?? this.lastKnownState.get(id);
      if (state) await this.save(state);
    }
    if (!bookId) this.pendingSync.clear();
  }

  /** Get current sync status. */
  getStatus(): { status: 'idle' | 'syncing' | 'success' | 'error'; error: SyncError | null } {
    return { status: this.syncStatus, error: this.lastError };
  }

  /** Retry the last failed sync operation. */
  async retry(): Promise<SyncResult | null> {
    if (this.lastFailedState === null) return null;
    return this.save(this.lastFailedState);
  }

  /** Delete sync state for a book. */
  async delete(bookId: string): Promise<void> {
    const timeout = this.pendingSync.get(bookId);
    if (timeout) clearTimeout(timeout);
    this.pendingSync.delete(bookId);
    this.lastKnownState.delete(bookId);
    this.latestState.delete(bookId);
    await this.transport.delete(bookId);
  }

  /** List all synced books. */
  async list(): Promise<string[]> {
    return this.transport.list();
  }

  /** Create initial sync state for a new book. */
  createInitialState(bookId: string, locator: SyncState['locator'], wpm: number = 300): SyncState {
    return {
      bookId,
      tokenIndex: 0,
      locator,
      wpm,
      bookmarks: [],
      lastModified: Date.now(),
      version: 1,
    };
  }

  /** Update reading position. */
  updatePosition(state: SyncState, tokenIndex: number, locator: SyncState['locator']): SyncState {
    return {
      ...state,
      tokenIndex,
      locator,
      lastModified: Date.now(),
    };
  }

  /** Update WPM for a book. */
  updateWpm(state: SyncState, wpm: number): SyncState {
    return {
      ...state,
      wpm,
      lastModified: Date.now(),
    };
  }

  /** Add a bookmark. */
  addBookmark(state: SyncState, bookmark: Omit<Bookmark, 'id' | 'createdAt'>): SyncState {
    const newBookmark: Bookmark = {
      ...bookmark,
      id: crypto.randomUUID(),
      createdAt: Date.now(),
    };
    return {
      ...state,
      bookmarks: [...state.bookmarks, newBookmark],
      lastModified: Date.now(),
    };
  }

  /** Remove a bookmark. */
  removeBookmark(state: SyncState, bookmarkId: string): SyncState {
    return {
      ...state,
      bookmarks: state.bookmarks.filter((b) => b.id !== bookmarkId),
      lastModified: Date.now(),
    };
  }

  /** Check for conflicts between local, remote, and incoming state. */
  private hasConflict(local: SyncState, remote: SyncState, incoming: SyncState): boolean {
    // If remote modified after local, and incoming doesn't incorporate remote changes
    return remote.lastModified > local.lastModified && incoming.lastModified <= local.lastModified;
  }
}

/** Create a sync engine with the given config. */
export function createSyncEngine(config: Partial<SyncConfig> = {}): SyncEngine {
  return new SyncEngine(config);
}
