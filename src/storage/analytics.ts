/**
 * Reading analytics tracker.
 *
 * Tracks reading time, word count, speed history, and session velocity.
 * Persists in IndexedDB / localStorage.
 */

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

const ANALYTICS_STORAGE_KEY = 'rsvp-reader-analytics';
/** Maximum number of sessions retained to bound localStorage growth. */
export const MAX_SESSIONS = 200;

function getStoredSessions(): ReadingSession[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(ANALYTICS_STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as ReadingSession[];
  } catch {
    return [];
  }
}

function saveStoredSessions(sessions: ReadingSession[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(ANALYTICS_STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    // ignore
  }
}

/** Record a completed reading session. */
export function recordReadingSession(
  bookId: string,
  durationSeconds: number,
  wordsRead: number,
  wpm: number,
): ReadingSession {
  const session: ReadingSession = {
    id:
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `session-${Date.now()}`,
    bookId,
    startedAt: Date.now() - Math.round(durationSeconds * 1000),
    durationSeconds: Math.max(1, Math.round(durationSeconds)),
    wordsRead: Math.max(0, wordsRead),
    wpm: Math.round(wpm),
  };

  const sessions = getStoredSessions();
  sessions.push(session);
  // Bound growth: drop oldest sessions beyond the cap.
  while (sessions.length > MAX_SESSIONS) sessions.shift();
  saveStoredSessions(sessions);
  return session;
}

/** Calculate aggregated reading statistics across all books or for one book. */
export function getReadingStats(bookId?: string): ReadingStats {
  const allSessions = getStoredSessions();
  const sessions = bookId ? allSessions.filter((s) => s.bookId === bookId) : allSessions;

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
export function clearReadingStats(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(ANALYTICS_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}
