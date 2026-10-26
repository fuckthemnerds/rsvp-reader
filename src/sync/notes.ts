/**
 * Notes & highlights sync module.
 *
 * Persists and syncs annotations via a separate `<md5>.notes.json` file on all transports.
 * Keeps the primary `<md5>.json` state file strictly under 15 KB.
 * Handles bidirectional merge with Last-Write-Wins (LWW) and deletion tombstones.
 */

import type { Annotation } from '../storage/db';
import type { SyncTransportImpl } from './types';

/** Synced notes payload. */
export interface BookNotesSyncState {
  readonly bookId: string;
  readonly version: number;
  readonly lastModified: number;
  readonly annotations: readonly Annotation[];
}

/** Construct relative notes filename `<md5>.notes.json`. */
export function getNotesFilename(bookId: string): string {
  const md5 = bookId.startsWith('foliate:') ? bookId.slice(8) : bookId;
  return `${md5}.notes.json`;
}

/**
 * Merge local and remote annotations using Last-Write-Wins (LWW) per annotation id.
 * Deletion tombstones (`deletedAt`) are respected when newer than conflicting edits.
 */
export function mergeAnnotations(
  local: readonly Annotation[],
  remote: readonly Annotation[],
): Annotation[] {
  const map = new Map<string, Annotation>();

  for (const item of local) {
    map.set(item.id, item);
  }

  for (const remoteItem of remote) {
    const existing = map.get(remoteItem.id);
    if (!existing) {
      map.set(remoteItem.id, remoteItem);
    } else {
      if (remoteItem.updatedAt > existing.updatedAt) {
        map.set(remoteItem.id, remoteItem);
      } else if (remoteItem.updatedAt === existing.updatedAt) {
        // If timestamps are equal and remote has deletion tombstone, prefer deletion
        if (remoteItem.deletedAt !== undefined && existing.deletedAt === undefined) {
          map.set(remoteItem.id, remoteItem);
        }
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => a.startToken - b.startToken);
}

/** Read notes from sync transport. */
export async function readBookNotes(
  bookId: string,
  transport: SyncTransportImpl,
): Promise<BookNotesSyncState | null> {
  if (!transport.readRaw) return null;
  const filename = getNotesFilename(bookId);
  try {
    const content = await transport.readRaw(filename);
    if (!content) return null;
    const parsed = JSON.parse(content) as BookNotesSyncState;
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.annotations)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/** Write notes to sync transport. */
export async function writeBookNotes(
  state: BookNotesSyncState,
  transport: SyncTransportImpl,
): Promise<void> {
  if (!transport.writeRaw) return;
  const filename = getNotesFilename(state.bookId);
  const json = JSON.stringify(state, null, 2);
  await transport.writeRaw(filename, json);
}

/** Sync local annotations with remote notes file and write back merged state. */
export async function syncNotesWithRemote(
  bookId: string,
  localAnnotations: readonly Annotation[],
  transport: SyncTransportImpl,
): Promise<{ merged: Annotation[]; updatedRemote: boolean }> {
  const remoteState = await readBookNotes(bookId, transport);
  const remoteAnnotations = remoteState?.annotations ?? [];
  const merged = mergeAnnotations(localAnnotations, remoteAnnotations);

  const now = Date.now();
  const newState: BookNotesSyncState = {
    bookId,
    version: 1,
    lastModified: now,
    annotations: merged,
  };

  await writeBookNotes(newState, transport);
  return { merged, updatedRemote: true };
}
