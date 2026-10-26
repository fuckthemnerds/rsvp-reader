/**
 * Sync engine contract.
 *
 * Server-free cross-device sync using <md5>.json state files (≤15 KB).
 * Transports: local synced folder (Syncthing/Nextcloud/GDrive), WebDAV, Google Drive app folder.
 */

import type { SourceLocator } from '../engine/types';

/** Book sync state — must stay under 15 KB. */
export interface SyncState {
  readonly bookId: string; // `foliate:<md5>`
  readonly tokenIndex: number; // current chunk/paragraph index
  readonly locator: SourceLocator; // EPUB CFI or PDF page/char offset
  readonly wpm: number; // per-book custom WPM
  readonly bookmarks: readonly Bookmark[];
  readonly lastModified: number; // epoch ms
  readonly version: number; // schema version
}

/** A user bookmark within a book. */
export interface Bookmark {
  readonly id: string;
  readonly tokenIndex: number;
  readonly locator: SourceLocator;
  readonly label: string;
  readonly createdAt: number;
}

/** Transport configuration. */
export type SyncTransport =
  | { readonly kind: 'local'; readonly path: string } // synced folder
  | {
      readonly kind: 'webdav';
      readonly url: string;
      readonly username: string;
      readonly password: string;
    }
  | { readonly kind: 'gdrive'; readonly accessToken: string }; // Google Drive app folder

/** Sync transport interface (implemented by all transports). */
export interface SyncTransportImpl {
  read(bookId: string): Promise<SyncResult>;
  write(state: SyncState): Promise<SyncResult>;
  delete(bookId: string): Promise<void>;
  list(): Promise<string[]>;
  readRaw?(filename: string): Promise<string | null>;
  writeRaw?(filename: string, content: string): Promise<void>;
}

/** Sync operation result. */
export type SyncResult =
  | { readonly ok: true; readonly state: SyncState }
  | { readonly ok: false; readonly error: SyncError };

export type SyncError =
  | { readonly kind: 'not-found'; readonly bookId: string }
  | { readonly kind: 'io-error'; readonly reason: string }
  | { readonly kind: 'conflict'; readonly local: SyncState; readonly remote: SyncState }
  | { readonly kind: 'oversize'; readonly size: number; readonly limit: number }
  | { readonly kind: 'auth-failed'; readonly reason: string };

/** 15 KB limit per AGENTS.md. */
export const SYNC_STATE_MAX_BYTES = 15_360; // 15 KB

/** Check if a sync state exceeds the size limit. */
export function isSyncStateOversize(state: SyncState): boolean {
  const json = JSON.stringify(state);
  return new TextEncoder().encode(json).length > SYNC_STATE_MAX_BYTES;
}
