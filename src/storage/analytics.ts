/**
 * Reading analytics tracker backed by SQLite.
 *
 * Tracks reading time, word count, speed history, and session velocity.
 * Persists in the `analytics_sessions` SQLite table.
 */

import { getDbDriver } from './db';

export interface ReadingSession {
  readonly id: string;
  readonly bookId: string;
  readonly startedAt: number;
  readonly durationSeconds: number;
  readonly wordsRead: number;
  readonly wpm: number;
}

export interface ReadingStats {
  readonly totalSeconds: number;
  readonly totalWords: number;
  readonly averageWpm: number;
  readonly sessionCount: number;
  readonly sessions: readonly ReadingSession[];
}

/** Maximum number of sessions retained to bound storage growth. */
export const MAX_SESSIONS = 200;

/** Record a completed reading session into SQLite. */
export async function recordReadingSession(
  bookId: string,
  durationSeconds: number,
  wordsRead: number,
  wpm: number,
): Promise<ReadingSession> {
  const driver = await getDbDriver();
  const session: ReadingSession = {
    id:
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `session-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    bookId,
    startedAt: Date.now() - Math.round(durationSeconds * 1000),
    durationSeconds: Math.max(1, Math.round(durationSeconds)),
    wordsRead: Math.max(0, wordsRead),
    wpm: Math.round(wpm),
  };

  await driver.execute(
    `INSERT INTO analytics_sessions (id, book_id, started_at, duration_seconds, words_read, wpm)
     VALUES (?, ?, ?, ?, ?, ?);`,
    [
      session.id,
      session.bookId,
      session.startedAt,
      session.durationSeconds,
      session.wordsRead,
      session.wpm,
    ],
  );

  // Enforce 200 cap in SQLite
  await driver.execute(
    `DELETE FROM analytics_sessions WHERE id NOT IN (
       SELECT id FROM analytics_sessions ORDER BY started_at DESC LIMIT ?
     );`,
    [MAX_SESSIONS],
  );

  return session;
}

/** Calculate aggregated reading statistics across all books or for one book. */
export async function getReadingStats(bookId?: string): Promise<ReadingStats> {
  const driver = await getDbDriver();

  let query =
    'SELECT id, book_id, started_at, duration_seconds, words_read, wpm FROM analytics_sessions';
  const params: unknown[] = [];
  if (bookId) {
    query += ' WHERE book_id = ?';
    params.push(bookId);
  }
  query += ' ORDER BY started_at ASC;';

  const rows = await driver.select<
    Array<{
      id: string;
      book_id: string;
      started_at: number;
      duration_seconds: number;
      words_read: number;
      wpm: number;
    }>
  >(query, params);

  const sessions: ReadingSession[] = rows.map((r) => ({
    id: r.id,
    bookId: r.book_id,
    startedAt: r.started_at,
    durationSeconds: r.duration_seconds,
    wordsRead: r.words_read,
    wpm: r.wpm,
  }));

  if (sessions.length === 0) {
    return {
      totalSeconds: 0,
      totalWords: 0,
      averageWpm: 0,
      sessionCount: 0,
      sessions: [],
    };
  }

  const totalSeconds = sessions.reduce((acc, s) => acc + s.durationSeconds, 0);
  const totalWords = sessions.reduce((acc, s) => acc + s.wordsRead, 0);
  const weightedWpmSum = sessions.reduce((acc, s) => acc + s.wpm * s.durationSeconds, 0);
  const averageWpm = totalSeconds > 0 ? Math.round(weightedWpmSum / totalSeconds) : 0;

  return {
    totalSeconds,
    totalWords,
    averageWpm,
    sessionCount: sessions.length,
    sessions,
  };
}

/** Reset all stored analytics data. */
export async function clearReadingStats(): Promise<void> {
  const driver = await getDbDriver();
  await driver.execute('DELETE FROM analytics_sessions;');
}
