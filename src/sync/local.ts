/**
 * Local filesystem sync transport (Syncthing/Nextcloud/GDrive folder).
 *
 * Uses Tauri fs plugin on desktop/mobile; no-op fallback on web.
 */

import type { SyncState, SyncResult, SyncTransportImpl } from './types';

/** Dynamically load Tauri invoke. Returns null if not running in Tauri (web/tests). */
async function getInvoke(): Promise<typeof import('@tauri-apps/api/core').invoke | null> {
  try {
    if (
      typeof window === 'undefined' ||
      !('__TAURI_INTERNALS__' in window || '__TAURI_IPC__' in window)
    ) {
      return null;
    }
    const mod = await import('@tauri-apps/api/core');
    return mod.invoke;
  } catch {
    return null;
  }
}

/** Local transport using Tauri fs commands (desktop/mobile) or no-op (web). */
export class LocalSyncTransport implements SyncTransportImpl {
  private basePath: string;
  private invokeFn: typeof import('@tauri-apps/api/core').invoke | null = null;
  private initialized = false;

  constructor(basePath: string) {
    this.basePath = basePath;
  }

  private async ensureInvoke(): Promise<typeof import('@tauri-apps/api/core').invoke | null> {
    if (!this.initialized) {
      this.invokeFn = await getInvoke();
      this.initialized = true;
    }
    return this.invokeFn;
  }

  /** Get the full path for a book's sync file. */
  private filePath(bookId: string): string {
    const md5 = bookId.startsWith('foliate:') ? bookId.slice(8) : bookId;
    return `${this.basePath}/${md5}.json`;
  }

  /** Read sync state from local file. */
  async read(bookId: string): Promise<SyncResult> {
    const invoke = await this.ensureInvoke();
    if (!invoke) {
      // Web fallback: try localStorage
      try {
        if (typeof localStorage === 'undefined')
          return { ok: false, error: { kind: 'not-found', bookId } };
        const key = `rsvp-sync-${this.filePath(bookId)}`;
        const content = localStorage.getItem(key);
        if (!content) return { ok: false, error: { kind: 'not-found', bookId } };
        const state = JSON.parse(content) as SyncState;
        return { ok: true, state };
      } catch {
        return { ok: false, error: { kind: 'not-found', bookId } };
      }
    }
    try {
      const content = await invoke<string>('sync_read', { path: this.filePath(bookId) });
      const state = JSON.parse(content) as SyncState;
      return { ok: true, state };
    } catch (err) {
      const msg = String(err);
      if (msg.includes('not found') || msg.includes('ENOENT')) {
        return { ok: false, error: { kind: 'not-found', bookId } };
      }
      return { ok: false, error: { kind: 'io-error', reason: msg } };
    }
  }

  /** Write sync state to local file. */
  async write(state: SyncState): Promise<SyncResult> {
    const json = JSON.stringify(state);
    const size = new TextEncoder().encode(json).length;
    if (size > 15_360) {
      return { ok: false, error: { kind: 'oversize', size, limit: 15_360 } };
    }

    const invoke = await this.ensureInvoke();
    if (!invoke) {
      // Web fallback: localStorage
      try {
        if (typeof localStorage === 'undefined') {
          return { ok: false, error: { kind: 'io-error', reason: 'localStorage not available' } };
        }
        const key = `rsvp-sync-${this.filePath(state.bookId)}`;
        localStorage.setItem(key, json);
        return { ok: true, state };
      } catch {
        return { ok: false, error: { kind: 'io-error', reason: 'localStorage write failed' } };
      }
    }
    try {
      await invoke('sync_write', { path: this.filePath(state.bookId), content: json });
      return { ok: true, state };
    } catch (err) {
      return { ok: false, error: { kind: 'io-error', reason: String(err) } };
    }
  }

  /** Delete sync file. */
  async delete(bookId: string): Promise<void> {
    const invoke = await this.ensureInvoke();
    if (!invoke) {
      try {
        if (typeof localStorage !== 'undefined') {
          const key = `rsvp-sync-${this.filePath(bookId)}`;
          localStorage.removeItem(key);
        }
      } catch {
        // ignore
      }
      return;
    }
    try {
      await invoke('sync_delete', { path: this.filePath(bookId) });
    } catch {
      // ignore
    }
  }

  /** List all sync files in the directory. */
  async list(): Promise<string[]> {
    const invoke = await this.ensureInvoke();
    if (!invoke) {
      // Web fallback: scan localStorage
      try {
        if (typeof localStorage === 'undefined') return [];
        const prefix = 'rsvp-sync-';
        const results: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key?.startsWith(prefix)) {
            const raw = key.slice(prefix.length).replace('.json', '');
            const md5 = raw.replace(/^.*\//, '');
            results.push(`foliate:${md5}`);
          }
        }
        return results;
      } catch {
        return [];
      }
    }
    try {
      const entries = await invoke<string[]>('sync_list', { dir: this.basePath });
      return entries.filter((e) => e.endsWith('.json')).map((e) => `foliate:${e.slice(0, -5)}`);
    } catch {
      return [];
    }
  }

  /** Read a raw file (e.g. <md5>.notes.json) by relative filename. */
  async readRaw(filename: string): Promise<string | null> {
    const invoke = await this.ensureInvoke();
    if (!invoke) {
      if (typeof localStorage === 'undefined') return null;
      return localStorage.getItem(`rsvp-sync-${this.basePath}/${filename}`);
    }
    try {
      return await invoke<string>('sync_read', { path: `${this.basePath}/${filename}` });
    } catch {
      return null;
    }
  }

  /** Write a raw file (e.g. <md5>.notes.json) by relative filename. */
  async writeRaw(filename: string, content: string): Promise<void> {
    const invoke = await this.ensureInvoke();
    if (!invoke) {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(`rsvp-sync-${this.basePath}/${filename}`, content);
      }
      return;
    }
    await invoke('sync_write', {
      path: `${this.basePath}/${filename}`,
      contents: content,
    });
  }
}

/** Create a LocalSyncTransport from a Tauri fs path. */
export function createLocalTransport(path: string): LocalSyncTransport {
  return new LocalSyncTransport(path);
}
