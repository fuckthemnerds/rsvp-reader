import { describe, expect, it } from 'vitest';
import {
  STATE_CONFLICT_REGEX,
  NOTES_CONFLICT_REGEX,
  findConflictFiles,
  resolveStateConflicts,
  resolveNotesConflicts,
} from '../../src/sync/conflicts';
import type { SyncState, SyncTransportImpl } from '../../src/sync/types';
import type { Annotation } from '../../src/storage/db';

describe('Syncthing Conflict Detection & Resolution', () => {
  const md5 = 'e2fc714c4727ee9395f324cd2e7f331f';
  const otherMd5 = 'a1b2c3d4e5f678901234567890abcdef';

  describe('Regex Pattern Matching', () => {
    it('matches valid Syncthing state conflict filenames', () => {
      const valid = `${md5}.sync-conflict-20261105-120000-DEVICE1.json`;
      expect(STATE_CONFLICT_REGEX.test(valid)).toBe(true);

      const match = valid.match(STATE_CONFLICT_REGEX);
      expect(match?.[1]).toBe(md5);
    });

    it('matches valid Syncthing notes conflict filenames', () => {
      const valid = `${md5}.notes.sync-conflict-20261105-120000-DEVICE1.json`;
      expect(NOTES_CONFLICT_REGEX.test(valid)).toBe(true);

      const match = valid.match(NOTES_CONFLICT_REGEX);
      expect(match?.[1]).toBe(md5);
    });

    it('does not cross-match state and notes conflicts', () => {
      const stateConflict = `${md5}.sync-conflict-20261105-120000-DEVICE1.json`;
      const notesConflict = `${md5}.notes.sync-conflict-20261105-120000-DEVICE1.json`;

      expect(NOTES_CONFLICT_REGEX.test(stateConflict)).toBe(false);
      expect(STATE_CONFLICT_REGEX.test(notesConflict)).toBe(false);
    });

    it('rejects regular state files and invalid patterns', () => {
      expect(STATE_CONFLICT_REGEX.test(`${md5}.json`)).toBe(false);
      expect(NOTES_CONFLICT_REGEX.test(`${md5}.notes.json`)).toBe(false);
      expect(STATE_CONFLICT_REGEX.test(`${md5}.sync-conflict-2026-11-DEVICE1.json`)).toBe(false);
      expect(STATE_CONFLICT_REGEX.test(`not-a-hash.sync-conflict-20261105-120000-DEV.json`)).toBe(false);
      expect(STATE_CONFLICT_REGEX.test(`${md5}.sync-conflict-20261105-120000-DEV.tmp`)).toBe(false);
    });
  });

  describe('findConflictFiles', () => {
    const fileList = [
      `${md5}.json`,
      `${md5}.notes.json`,
      `${md5}.sync-conflict-20261105-120000-DEV1.json`,
      `${md5}.sync-conflict-20261105-130000-DEV2.json`,
      `${md5}.notes.sync-conflict-20261105-120000-DEV1.json`,
      `${otherMd5}.sync-conflict-20261105-120000-DEV1.json`,
      `${otherMd5}.notes.sync-conflict-20261105-120000-DEV1.json`,
      'readme.txt',
    ];

    it('isolates state and notes conflicts for a specific book id without foliate: prefix', () => {
      const result = findConflictFiles(fileList, md5);
      expect(result.stateConflicts).toEqual([
        `${md5}.sync-conflict-20261105-120000-DEV1.json`,
        `${md5}.sync-conflict-20261105-130000-DEV2.json`,
      ]);
      expect(result.notesConflicts).toEqual([
        `${md5}.notes.sync-conflict-20261105-120000-DEV1.json`,
      ]);
    });

    it('isolates conflicts for book id with foliate: prefix', () => {
      const result = findConflictFiles(fileList, `foliate:${md5}`);
      expect(result.stateConflicts).toHaveLength(2);
      expect(result.notesConflicts).toHaveLength(1);
    });

    it('returns empty lists if no conflict files match book', () => {
      const result = findConflictFiles(fileList, 'ffffffffffffffffffffffffffffffff');
      expect(result.stateConflicts).toEqual([]);
      expect(result.notesConflicts).toEqual([]);
    });
  });

  describe('resolveStateConflicts', () => {
    function createMockTransport(files: Record<string, string>): {
      transport: SyncTransportImpl;
      deleted: string[];
      files: Record<string, string>;
    } {
      const fileMap = { ...files };
      const deleted: string[] = [];

      const transport: SyncTransportImpl = {
        read: async () => ({ ok: false, error: { kind: 'not-found', bookId: '' } }),
        write: async (state) => ({ ok: true, state }),
        delete: async (name) => {
          deleted.push(name);
          delete fileMap[name];
        },
        deleteRaw: async (name: string) => {
          deleted.push(name);
          delete fileMap[name];
        },
        list: async () => Object.keys(fileMap),
        readRaw: async (name) => fileMap[name] ?? null,
        writeRaw: async (name, content) => {
          fileMap[name] = content;
        },
      };

      return { transport, deleted, files: fileMap };
    }

    const currentState: SyncState = {
      bookId: `foliate:${md5}`,
      tokenIndex: 100,
      locator: { kind: 'cfi', cfi: '/6/2' },
      wpm: 300,
      bookmarks: [],
      lastModified: 1000,
      version: 1,
    };

    it('adopts newer state from conflict file and deletes conflict file', async () => {
      const conflictFilename = `${md5}.sync-conflict-20261105-120000-DEV1.json`;
      const newerConflictState: SyncState = {
        bookId: `foliate:${md5}`,
        tokenIndex: 250,
        locator: { kind: 'cfi', cfi: '/6/4' },
        wpm: 350,
        bookmarks: [],
        lastModified: 2000,
        version: 1,
      };

      const { transport, deleted } = createMockTransport({
        [conflictFilename]: JSON.stringify(newerConflictState),
      });

      const winner = await resolveStateConflicts(
        `foliate:${md5}`,
        currentState,
        [conflictFilename],
        transport,
      );

      expect(winner).toEqual(newerConflictState);
      expect(deleted).toContain(conflictFilename);
    });

    it('keeps current state if all conflicts are older', async () => {
      const conflictFilename = `${md5}.sync-conflict-20261105-120000-DEV1.json`;
      const olderConflictState: SyncState = {
        bookId: `foliate:${md5}`,
        tokenIndex: 50,
        locator: { kind: 'cfi', cfi: '/6/1' },
        wpm: 250,
        bookmarks: [],
        lastModified: 500,
        version: 1,
      };

      const { transport, deleted } = createMockTransport({
        [conflictFilename]: JSON.stringify(olderConflictState),
      });

      const winner = await resolveStateConflicts(
        `foliate:${md5}`,
        currentState,
        [conflictFilename],
        transport,
      );

      expect(winner).toEqual(currentState);
      expect(deleted).toContain(conflictFilename);
    });

    it('picks the newest state among multiple conflict files', async () => {
      const f1 = `${md5}.sync-conflict-20261105-120000-DEV1.json`;
      const f2 = `${md5}.sync-conflict-20261105-130000-DEV2.json`;
      const s1: SyncState = { ...currentState, tokenIndex: 200, lastModified: 1500 };
      const s2: SyncState = { ...currentState, tokenIndex: 300, lastModified: 2500 };

      const { transport, deleted } = createMockTransport({
        [f1]: JSON.stringify(s1),
        [f2]: JSON.stringify(s2),
      });

      const winner = await resolveStateConflicts(`foliate:${md5}`, currentState, [f1, f2], transport);

      expect(winner.tokenIndex).toBe(300);
      expect(winner.lastModified).toBe(2500);
      expect(deleted).toContain(f1);
      expect(deleted).toContain(f2);
    });
  });

  describe('resolveNotesConflicts', () => {
    function createMockTransport(files: Record<string, string>): {
      transport: SyncTransportImpl;
      deleted: string[];
      files: Record<string, string>;
    } {
      const fileMap = { ...files };
      const deleted: string[] = [];

      const transport: SyncTransportImpl = {
        read: async () => ({ ok: false, error: { kind: 'not-found', bookId: '' } }),
        write: async (state) => ({ ok: true, state }),
        delete: async (name) => {
          deleted.push(name);
          delete fileMap[name];
        },
        deleteRaw: async (name: string) => {
          deleted.push(name);
          delete fileMap[name];
        },
        list: async () => Object.keys(fileMap),
        readRaw: async (name) => fileMap[name] ?? null,
        writeRaw: async (name, content) => {
          fileMap[name] = content;
        },
      };

      return { transport, deleted, files: fileMap };
    }

    const currentNotes: Annotation[] = [
      {
        id: 'note-1',
        bookId: `foliate:${md5}`,
        startToken: 10,
        endToken: 15,
        locator: { kind: 'cfi', cfi: '/6/2' },
        color: 'yellow',
        selectedText: 'Hello world',
        createdAt: 1000,
        updatedAt: 1000,
      },
    ];

    it('merges annotations from conflict file, writes to <md5>.notes.json, and deletes conflict file', async () => {
      const conflictFilename = `${md5}.notes.sync-conflict-20261105-120000-DEV1.json`;
      const conflictNotes: Annotation[] = [
        {
          id: 'note-2',
          bookId: `foliate:${md5}`,
          startToken: 20,
          endToken: 25,
          locator: { kind: 'cfi', cfi: '/6/4' },
          color: 'blue',
          selectedText: 'Another quote',
          createdAt: 1200,
          updatedAt: 1200,
        },
      ];

      const { transport, deleted, files } = createMockTransport({
        [conflictFilename]: JSON.stringify({
          bookId: `foliate:${md5}`,
          version: 1,
          lastModified: 1500,
          annotations: conflictNotes,
        }),
      });

      const merged = await resolveNotesConflicts(
        `foliate:${md5}`,
        currentNotes,
        [conflictFilename],
        transport,
      );

      expect(merged).toHaveLength(2);
      expect(merged.map((a) => a.id)).toEqual(['note-1', 'note-2']);
      expect(deleted).toContain(conflictFilename);

      const written = JSON.parse(files[`${md5}.notes.json`] ?? '{}');
      expect(written.annotations).toHaveLength(2);
    });
  });
});
