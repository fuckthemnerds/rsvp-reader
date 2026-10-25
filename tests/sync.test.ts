import { beforeEach, describe, expect, it } from 'vitest';
import {
  createLocalTransport,
  createSyncEngine,
  isSyncStateOversize,
  SYNC_STATE_MAX_BYTES,
  type SyncState,
} from '../src/sync/index';

describe('Sync state limits', () => {
  const validState: SyncState = {
    bookId: 'foliate:d41d8cd98f00b204e9800998ecf8427e',
    tokenIndex: 42,
    locator: { kind: 'cfi', cfi: '/6/4[chap1]!/4/2/10' },
    wpm: 350,
    bookmarks: [
      {
        id: 'bm-1',
        tokenIndex: 10,
        locator: { kind: 'cfi', cfi: '/6/4[chap1]!/4/2/2' },
        label: 'Great quote',
        createdAt: 1700000000000,
      },
    ],
    lastModified: 1700000100000,
    version: 1,
  };

  it('valid state is well within 15 KB', () => {
    expect(isSyncStateOversize(validState)).toBe(false);
    const size = new TextEncoder().encode(JSON.stringify(validState)).length;
    expect(size).toBeLessThan(1000);
  });

  it('detects state exceeding 15 KB limit', () => {
    const hugeBookmarks = Array.from({ length: 500 }, (_, i) => ({
      id: `bm-${i}`,
      tokenIndex: i,
      locator: { kind: 'cfi' as const, cfi: `/6/4!/4/2/${i}`.repeat(5) },
      label: 'A very verbose bookmark label taking up a lot of space in the sync file'.repeat(3),
      createdAt: 1700000000000 + i,
    }));
    const oversizeState: SyncState = {
      ...validState,
      bookmarks: hugeBookmarks,
    };
    expect(isSyncStateOversize(oversizeState)).toBe(true);
  });
});

describe('Local sync transport', () => {
  const mem = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => mem.set(k, v),
    removeItem: (k: string) => mem.delete(k),
    clear: () => mem.clear(),
    get length() {
      return mem.size;
    },
    key: (i: number) => Array.from(mem.keys())[i] ?? null,
  };

  beforeEach(() => {
    (globalThis as unknown as { localStorage: typeof mockLocalStorage }).localStorage =
      mockLocalStorage;
    mockLocalStorage.clear();
  });

  const state: SyncState = {
    bookId: 'foliate:testmd5123',
    tokenIndex: 100,
    locator: { kind: 'pdf', page: 5, charOffset: 120 },
    wpm: 400,
    bookmarks: [],
    lastModified: 1700000000000,
    version: 1,
  };

  it('writes and reads back sync state via storage', async () => {
    const transport = createLocalTransport('/mock/sync');
    const writeRes = await transport.write(state);
    expect(writeRes.ok).toBe(true);

    const readRes = await transport.read('foliate:testmd5123');
    expect(readRes.ok).toBe(true);
    if (readRes.ok) {
      expect(readRes.state.tokenIndex).toBe(100);
      expect(readRes.state.wpm).toBe(400);
      expect(readRes.state.bookId).toBe('foliate:testmd5123');
    }
  });

  it('rejects oversize state writes', async () => {
    const transport = createLocalTransport('/mock/sync');
    const hugeString = 'x'.repeat(16_000);
    const hugeState: SyncState = {
      ...state,
      bookmarks: [
        {
          id: '1',
          tokenIndex: 0,
          locator: { kind: 'cfi', cfi: hugeString },
          label: hugeString,
          createdAt: 0,
        },
      ],
    };

    const res = await transport.write(hugeState);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.kind).toBe('oversize');
    }
  });

  it('deletes sync state', async () => {
    const transport = createLocalTransport('/mock/sync');
    await transport.write(state);
    await transport.delete('foliate:testmd5123');
    const res = await transport.read('foliate:testmd5123');
    expect(res.ok).toBe(false);
  });

  it('lists stored sync files', async () => {
    const transport = createLocalTransport('/mock/sync');
    await transport.write(state);
    const list = await transport.list();
    expect(list).toContain('foliate:testmd5123');
  });
});

describe('SyncEngine', () => {
  const mem = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => mem.set(k, v),
    removeItem: (k: string) => mem.delete(k),
    clear: () => mem.clear(),
    get length() {
      return mem.size;
    },
    key: (i: number) => Array.from(mem.keys())[i] ?? null,
  };

  beforeEach(() => {
    (globalThis as unknown as { localStorage: typeof mockLocalStorage }).localStorage =
      mockLocalStorage;
    mem.clear();
  });

  it('manages reading positions, bookmarks, and WPM', () => {
    const engine = createSyncEngine();
    const initial = engine.createInitialState('foliate:book1', { kind: 'cfi', cfi: '/6/2' }, 320);
    expect(initial.bookId).toBe('foliate:book1');
    expect(initial.tokenIndex).toBe(0);
    expect(initial.wpm).toBe(320);

    const updatedPos = engine.updatePosition(initial, 50, { kind: 'cfi', cfi: '/6/4' });
    expect(updatedPos.tokenIndex).toBe(50);
    expect(updatedPos.lastModified).toBeGreaterThanOrEqual(initial.lastModified);

    const updatedWpm = engine.updateWpm(updatedPos, 450);
    expect(updatedWpm.wpm).toBe(450);

    const withBookmark = engine.addBookmark(updatedWpm, {
      tokenIndex: 25,
      locator: { kind: 'cfi', cfi: '/6/3' },
      label: 'Note',
    });
    expect(withBookmark.bookmarks).toHaveLength(1);
    expect(withBookmark.bookmarks[0]?.label).toBe('Note');

    const bookmarkId = withBookmark.bookmarks[0]?.id ?? '';
    const withoutBookmark = engine.removeBookmark(withBookmark, bookmarkId);
    expect(withoutBookmark.bookmarks).toHaveLength(0);
  });

  it('flush persists latest state even without pending timer', async () => {
    const engine = createSyncEngine({ autoSync: false });
    const state = engine.createInitialState('foliate:flushbook', { kind: 'cfi', cfi: '/6/2' }, 300);
    engine.queueSave(state);
    await engine.flush('foliate:flushbook');
    const transport = createLocalTransport('');
    const read = await transport.read('foliate:flushbook');
    expect(read.ok).toBe(true);
  });
});
