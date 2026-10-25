/**
 * Google Drive App Folder sync transport.
 *
 * Uses the Google Drive API v3 with the `drive.appfolder` scope.
 * Stores files in the hidden app folder (not visible to user in Drive UI).
 */

import type { SyncState, SyncResult, SyncError } from './types';

interface DriveFile {
  id: string;
  name: string;
}

interface DriveFileList {
  files?: DriveFile[];
}

/** Google Drive App Folder transport. */
export class GoogleDriveSyncTransport {
  private accessToken: string;
  private fileIdCache = new Map<string, string>();

  constructor(accessToken: string) {
    this.accessToken = accessToken;
  }

  private async api<T>(path: string, options: RequestInit = {}): Promise<T> {
    const response = await fetch(`https://www.googleapis.com/drive/v3${path}`, {
      ...options,
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });
    if (!response.ok) {
      if (response.status === 404) throw new Error('not found');
      if (response.status === 401) throw new Error('unauthorized');
      throw new Error(`Drive API ${response.status}: ${response.statusText}`);
    }
    if (response.status === 204) return undefined as T;
    return response.json();
  }

  private fileName(bookId: string): string {
    const md5 = bookId.startsWith('foliate:') ? bookId.slice(8) : bookId;
    return `${md5}.json`;
  }

  /** Find file in app folder; returns undefined if not found (no side effects). */
  private async findFileId(bookId: string): Promise<string | undefined> {
    if (this.fileIdCache.has(bookId)) return this.fileIdCache.get(bookId)!;

    const name = this.fileName(bookId);
    const search: DriveFileList = await this.api<DriveFileList>(
      `/files?q=name='${name}'+and+'appDataFolder'+in+parents+and+trashed=false&spaces=appDataFolder&fields=files(id,name)`,
      { method: 'GET' },
    );

    const files = (search.files ?? []) as DriveFile[];
    if (files.length > 0) {
      const firstFile = files[0]!;
      this.fileIdCache.set(bookId, firstFile.id);
      return firstFile.id;
    }
    return undefined;
  }

  /** Find or create file in app folder. */
  private async findOrCreateFileId(bookId: string): Promise<string> {
    const existing = await this.findFileId(bookId);
    if (existing) return existing;

    const name = this.fileName(bookId);
    const created = await this.api<{ id: string }>(
      '/files',
      {
        method: 'POST',
        body: JSON.stringify({
          name,
          parents: ['appDataFolder'],
        }),
      },
    );
    if (!created?.id) throw new Error('Failed to create file');
    this.fileIdCache.set(bookId, created.id);
    return created.id;
  }

  async read(bookId: string): Promise<SyncResult> {
    try {
      const fileId = await this.findFileId(bookId);
      if (!fileId) {
        return { ok: false, error: { kind: 'not-found', bookId } };
      }
      const mediaRes = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${this.accessToken}` },
      });
      if (!mediaRes.ok) {
        if (mediaRes.status === 404) return { ok: false, error: { kind: 'not-found', bookId } };
        throw new Error(`Drive API ${mediaRes.status}: ${mediaRes.statusText}`);
      }
      const content = await mediaRes.text();
      if (content.trim().length === 0) {
        return { ok: false, error: { kind: 'not-found', bookId } };
      }
      const state = JSON.parse(content) as SyncState;
      return { ok: true, state };
    } catch (err) {
      if (String(err).includes('not found')) {
        return { ok: false, error: { kind: 'not-found', bookId } };
      }
      if (String(err).includes('unauthorized')) {
        return { ok: false, error: { kind: 'auth-failed', reason: String(err) } };
      }
      return { ok: false, error: { kind: 'io-error', reason: String(err) } };
    }
  }

  async write(state: SyncState): Promise<SyncResult> {
    const json = JSON.stringify(state);
    const size = new TextEncoder().encode(json).length;
    if (size > 15_360) {
      return { ok: false, error: { kind: 'oversize', size, limit: 15_360 } };
    }
    try {
      const fileId = await this.findOrCreateFileId(state.bookId);
      await this.api(
        `/files/${fileId}?uploadType=media`,
        {
          method: 'PATCH',
          body: json,
          headers: { 'Content-Type': 'application/json' },
        },
      );
      return { ok: true, state };
    } catch (err) {
      if (String(err).includes('unauthorized')) {
        return { ok: false, error: { kind: 'auth-failed', reason: String(err) } };
      }
      return { ok: false, error: { kind: 'io-error', reason: String(err) } };
    }
  }

  async delete(bookId: string): Promise<void> {
    try {
      const fileId = await this.findOrCreateFileId(bookId);
      await this.api(`/files/${fileId}`, { method: 'DELETE' });
      this.fileIdCache.delete(bookId);
    } catch {
      // ignore
    }
  }

  async list(): Promise<string[]> {
    try {
      const search = await this.api<{ files: { id: string; name: string }[] }>(
        `/files?q='appDataFolder'+in+parents+and+trashed=false&spaces=appDataFolder&fields=files(id,name)`,
        { method: 'GET' },
      );
      return (search.files ?? [])
        .filter((f) => f.name.endsWith('.json'))
        .map((f) => `foliate:${f.name.slice(0, -5)}`);
    } catch {
      return [];
    }
  }

  /** Update access token (e.g., after OAuth refresh). */
  setAccessToken(token: string): void {
    this.accessToken = token;
    this.fileIdCache.clear();
  }
}

/** Create a Google Drive transport from access token. */
export function createGoogleDriveTransport(accessToken: string): GoogleDriveSyncTransport {
  return new GoogleDriveSyncTransport(accessToken);
}