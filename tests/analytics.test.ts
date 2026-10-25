import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearReadingStats,
  getReadingStats,
  MAX_SESSIONS,
  recordReadingSession,
} from '../src/storage/analytics';

describe('Reading analytics', () => {
  const mem = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => mem.set(k, v),
    removeItem: (k: string) => mem.delete(k),
    clear: () => mem.clear(),
  };

  beforeEach(() => {
    (globalThis as unknown as { localStorage: typeof mockLocalStorage }).localStorage =
      mockLocalStorage;
    clearReadingStats();
  });

  it('starts with zero statistics', () => {
    const stats = getReadingStats();
    expect(stats.totalSeconds).toBe(0);
    expect(stats.totalWords).toBe(0);
    expect(stats.averageWpm).toBe(0);
    expect(stats.sessionCount).toBe(0);
  });

  it('records sessions and calculates weighted average WPM', () => {
    recordReadingSession('book-1', 60, 300, 300);
    recordReadingSession('book-1', 60, 600, 600);

    const stats = getReadingStats('book-1');
    expect(stats.sessionCount).toBe(2);
    expect(stats.totalSeconds).toBe(120);
    expect(stats.totalWords).toBe(900);
    expect(stats.averageWpm).toBe(450);
  });

  it('caps stored sessions at MAX_SESSIONS', () => {
    for (let i = 0; i < MAX_SESSIONS + 5; i += 1) {
      recordReadingSession('book-1', 1, 1, 200);
    }
    const stats = getReadingStats();
    expect(stats.sessionCount).toBe(MAX_SESSIONS);
  });

  it('filters statistics by bookId', () => {
    recordReadingSession('book-1', 60, 300, 300);
    recordReadingSession('book-2', 120, 800, 400);

    const book1Stats = getReadingStats('book-1');
    expect(book1Stats.sessionCount).toBe(1);
    expect(book1Stats.totalWords).toBe(300);

    const allStats = getReadingStats();
    expect(allStats.sessionCount).toBe(2);
    expect(allStats.totalWords).toBe(1100);
  });
});
