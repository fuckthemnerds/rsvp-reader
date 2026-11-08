/**
 * Syncthing conflict file detection and resolution.
 *
 * Syncthing conflict copies follow the pattern:
 * - State conflict: <md5>.sync-conflict-<YYYYMMDD>-<HHMMSS>-<deviceID>.json
 * - Notes conflict: <md5>.notes.sync-conflict-<YYYYMMDD>-<HHMMSS>-<deviceID>.json
 */

import type { SyncState, SyncTransportImpl } from './types';
import type { Annotation } from '../storage/db';
import { mergeAnnotations, writeBookNotes, type BookNotesSyncState } from './notes';

/**
 * Regex for Syncthing state conflict files:
 * e.g. e2fc714c4727ee9395f324cd2e7f331f.sync-conflict-20261105-120000-DEVICE1.json
 */
export const STATE_CONFLICT_REGEX =
  /^([a-f0-9]{32})\.sync-conflict-\d{8}-\d{6}-[A-Za-z0-9]+\.json$/;

/**
 * Regex for Syncthing notes conflict files:
 * e.g. e2fc714c4727ee9395f324cd2e7f331f.notes.sync-conflict-20261105-120000-DEVICE1.json
 */
export const NOTES_CONFLICT_REGEX =
  /^([a-f0-9]{32})\.notes\.sync-conflict-\d{8}-\d{6}-[A-Za-z0-9]+\.json$/;

export interface ConflictFiles {
  readonly stateConflicts: string[];
  readonly notesConflicts: string[];
}

/**
 * Find all state and notes conflict files matching a given book MD5 hash.
 * Accepts either `foliate:<md5>` or raw `<md5>`.
 */
export function findConflictFiles(filenames: string[], bookMd5: string): ConflictFiles {
  const targetMd5 = (bookMd5.startsWith('foliate:') ? bookMd5.slice(8) : bookMd5).toLowerCase();

  const stateConflicts: string[] = [];
  const notesConflicts: string[] = [];

  for (const filename of filenames) {
    const notesMatch = filename.match(NOTES_CONFLICT_REGEX);
    if (notesMatch && notesMatch[1]?.toLowerCase() === targetMd5) {
      notesConflicts.push(filename);
      continue;
    }

    const stateMatch = filename.match(STATE_CONFLICT_REGEX);
    if (stateMatch && stateMatch[1]?.toLowerCase() === targetMd5) {
      stateConflicts.push(filename);
    }
  }

  return { stateConflicts, notesConflicts };
}

/**
 * Delete a conflict file using raw delete or bookId delete.
 */
async function deleteConflictFile(filename: string, transport: SyncTransportImpl): Promise<void> {
  if (transport.deleteRaw) {
    await transport.deleteRaw(filename);
  } else {
    await transport.delete(filename);
  }
}

/**
 * Resolve state conflict files for a book using Last-Write-Wins (LWW) based on `lastModified`.
 * Reads each conflict file, updates winner if conflict is newer, and deletes the conflict file.
 * Returns the winning SyncState.
 */
export async function resolveStateConflicts(
  _bookId: string,
  currentState: SyncState,
  conflictFilenames: string[],
  transport: SyncTransportImpl,
): Promise<SyncState> {
  let winner = currentState;

  for (const filename of conflictFilenames) {
    try {
      const content = transport.readRaw ? await transport.readRaw(filename) : null;
      if (content) {
        const parsed = JSON.parse(content) as SyncState;
        if (
          parsed &&
          typeof parsed === 'object' &&
          typeof parsed.lastModified === 'number' &&
          Number.isFinite(parsed.lastModified)
        ) {
          if (parsed.lastModified > winner.lastModified) {
            winner = parsed;
          }
        }
      }
    } catch {
      // If parsing fails, still remove corrupted conflict file below
    }

    try {
      await deleteConflictFile(filename, transport);
    } catch {
      // Ignore deletion errors
    }
  }

  if (winner !== currentState) {
    await transport.write(winner);
  }

  return winner;
}

/**
 * Resolve notes conflict files for a book using bidirectional annotation merging.
 * Reads each conflict file, merges annotations with existing notes, deletes conflict file,
 * writes merged state to `<md5>.notes.json`, and returns the merged annotations.
 */
export async function resolveNotesConflicts(
  bookId: string,
  currentAnnotations: readonly Annotation[],
  conflictFilenames: string[],
  transport: SyncTransportImpl,
): Promise<Annotation[]> {
  let winnerAnnotations = [...currentAnnotations];

  for (const filename of conflictFilenames) {
    try {
      const content = transport.readRaw ? await transport.readRaw(filename) : null;
      if (content) {
        const parsed = JSON.parse(content) as
          | BookNotesSyncState
          | { annotations?: unknown }
          | unknown[];
        let conflictNotes: readonly Annotation[] = [];
        if (Array.isArray(parsed)) {
          conflictNotes = parsed as Annotation[];
        } else if (
          parsed &&
          typeof parsed === 'object' &&
          'annotations' in parsed &&
          Array.isArray(parsed.annotations)
        ) {
          conflictNotes = parsed.annotations as Annotation[];
        }

        if (conflictNotes.length > 0) {
          winnerAnnotations = mergeAnnotations(winnerAnnotations, conflictNotes);
        }
      }
    } catch {
      // If parsing fails, still remove corrupted conflict file below
    }

    try {
      await deleteConflictFile(filename, transport);
    } catch {
      // Ignore deletion errors
    }
  }

  const updatedState: BookNotesSyncState = {
    bookId,
    version: 1,
    lastModified: Date.now(),
    annotations: winnerAnnotations,
  };

  await writeBookNotes(updatedState, transport);
  return winnerAnnotations;
}
