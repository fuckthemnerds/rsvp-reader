/**
 * Dashboard data aggregation layer and formatting utilities.
 *
 * Aggregates reading analytics, per-book library progress, sync engine status,
 * and storage usage for the Carbon v11 Hub Dashboard.
 */

import { getReadingStats, MAX_SESSIONS, type ReadingStats } from './analytics';
import {
  listBooks,
  getBook,
  getProgress,
  type BookSummary,
  type StoredBookRecord,
  type ReadingProgressRecord,
} from './db';
import type { SyncEngine } from '../sync/engine';
import { LocalSyncTransport } from '../sync/local';

export interface BookProgressSummary {
  readonly bookId: string;
  readonly title: string;
  readonly author: string;
  readonly totalParagraphs: number;
  readonly currentParagraph: number;
  readonly percentComplete: number;
  readonly lastReadAt: number;
}

export interface SyncDashboardInfo {
  readonly status: 'idle' | 'syncing' | 'success' | 'error' | 'disabled';
  readonly transportKind: 'local';
  readonly errorSummary: string | null;
}

export interface StorageHealthInfo {
  readonly sessionCount: number;
  readonly maxSessions: number;
  readonly bookCount: number;
  readonly quotaBytes: number | null;
  readonly usageBytes: number | null;
}

export interface PlatformDiagnostics {
  readonly os: string;
  readonly wayland_active: boolean;
  readonly nvidia_detected: boolean;
  readonly dmabuf_disabled: boolean;
  readonly explicit_sync_disabled: boolean;
}

export interface DashboardData {
  readonly stats: ReadingStats;
  readonly peakWpm: number;
  readonly books: readonly BookProgressSummary[];
  readonly sync: SyncDashboardInfo;
  readonly storage: StorageHealthInfo;
  readonly platform: PlatformDiagnostics | null;
}

let mockPlatformDiagnostics: PlatformDiagnostics | null | undefined;

/** Set a mock platform diagnostics object for testing outside Tauri. */
export function setMockPlatformDiagnostics(
  diagnostics: PlatformDiagnostics | null | undefined,
): void {
  mockPlatformDiagnostics = diagnostics;
}

/** Query native Tauri platform diagnostics telemetry. */
export async function getPlatformDiagnostics(
  customInvoke?: typeof import('@tauri-apps/api/core').invoke,
): Promise<PlatformDiagnostics | null> {
  if (mockPlatformDiagnostics !== undefined) {
    return mockPlatformDiagnostics;
  }
  try {
    const invoke = customInvoke ?? (await import('@tauri-apps/api/core')).invoke;
    if (typeof invoke === 'function') {
      return await invoke<PlatformDiagnostics>('get_platform_diagnostics');
    }
  } catch {
    // Non-Tauri or invoke failed
  }
  return null;
}

/**
 * Format duration in seconds into human-readable shorthand:
 * - < 60s -> "45s", "0s"
 * - < 3600s -> "5m 12s", "5m"
 * - >= 3600s -> "2h 30m", "2h"
 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0s';
  const totalSeconds = Math.max(0, Math.floor(seconds));
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  if (totalSeconds < 3600) {
    const minutes = Math.floor(totalSeconds / 60);
    const remainingSeconds = totalSeconds % 60;
    return remainingSeconds > 0 ? `${minutes}m ${remainingSeconds}s` : `${minutes}m`;
  }
  const hours = Math.floor(totalSeconds / 3600);
  const remainingMinutes = Math.floor((totalSeconds % 3600) / 60);
  return remainingMinutes > 0 ? `${hours}h ${remainingMinutes}m` : `${hours}h`;
}

/**
 * Format word count with locale commas: e.g. "14,250 words", "0 words".
 */
export function formatWords(words: number): string {
  if (!Number.isFinite(words) || words <= 0) return '0 words';
  const rounded = Math.round(words);
  return `${rounded.toLocaleString('en-US')} words`;
}

/**
 * Format reading speed in words per minute: e.g. "320 WPM", "0 WPM".
 */
export function formatSpeed(wpm: number): string {
  if (!Number.isFinite(wpm) || wpm <= 0) return '0 WPM';
  return `${Math.round(wpm)} WPM`;
}

/**
 * Format percentage clamped 0-100%: accepts either a fraction (0.45 -> "45%")
 * or an integer percentage (45 -> "45%").
 */
export function formatPercent(fraction: number): string {
  if (!Number.isFinite(fraction) || fraction <= 0) return '0%';
  const raw = fraction <= 1 ? fraction * 100 : fraction;
  const clamped = Math.min(100, Math.max(0, Math.round(raw)));
  return `${clamped}%`;
}

function extractSyncInfo(syncEngine?: SyncEngine): SyncDashboardInfo {
  if (!syncEngine) {
    return {
      status: 'idle',
      transportKind: 'local',
      errorSummary: null,
    };
  }

  const engineAny = syncEngine as unknown as {
    getTransportKind?: () => 'local';
    transportKind?: 'local';
    transport?: unknown;
  };

  let transportKind: 'local' = 'local';
  if (typeof engineAny.getTransportKind === 'function') {
    transportKind = engineAny.getTransportKind();
  } else if (engineAny.transportKind) {
    transportKind = engineAny.transportKind;
  } else if (engineAny.transport instanceof LocalSyncTransport) {
    transportKind = 'local';
  }

  const { status, error } = syncEngine.getStatus();
  let errorSummary: string | null = null;
  if (error) {
    switch (error.kind) {
      case 'not-found':
        errorSummary = `Book not found on remote (${error.bookId})`;
        break;
      case 'io-error':
        errorSummary = `IO error: ${error.reason}`;
        break;
      case 'conflict':
        errorSummary = 'Conflict: remote state is newer';
        break;
      case 'oversize':
        errorSummary = `State exceeds ${error.limit} bytes`;
        break;
      case 'auth-failed':
        errorSummary = `Authentication failed: ${error.reason}`;
        break;
      default:
        errorSummary = 'Sync error';
        break;
    }
  }

  return {
    status,
    transportKind,
    errorSummary,
  };
}

/**
 * Fetch and aggregate all dashboard metrics across analytics, library books,
 * sync engine, and browser storage estimates.
 */
export async function fetchDashboardData(
  syncEngine?: SyncEngine,
  customDiagnostics?: PlatformDiagnostics | null,
): Promise<DashboardData> {
  const stats = await getReadingStats();
  const peakWpm = stats.sessions.reduce((max, s) => Math.max(max, s.wpm), 0);

  let bookSummaries: BookSummary[] = [];
  try {
    bookSummaries = await listBooks();
  } catch {
    bookSummaries = [];
  }

  const books: BookProgressSummary[] = await Promise.all(
    bookSummaries.map(async (book) => {
      let progress: ReadingProgressRecord | null = null;
      try {
        progress = await getProgress(book.id).catch(() => null);
      } catch {
        // ignore
      }

      const summaryWithParagraphs = book as BookSummary & { totalParagraphs?: number };
      let totalParagraphs = summaryWithParagraphs.totalParagraphs ?? 0;
      let fullBook: StoredBookRecord | null = null;

      // Only fetch full book if paragraph count is missing
      if (totalParagraphs <= 0) {
        try {
          fullBook = await getBook(book.id).catch(() => null);
          totalParagraphs = fullBook?.paragraphs?.length ?? 0;
        } catch {
          // ignore
        }
      }

      let currentParagraph = 0;
      let percentComplete = 0;

      if (progress && totalParagraphs > 0) {
        if (fullBook?.paragraphs) {
        const matchIndex = fullBook.paragraphs.findIndex((p) => {
          if (p.locator.kind === 'cfi' && progress.locator.kind === 'cfi') {
            return p.locator.cfi === progress.locator.cfi;
          }
          if (p.locator.kind === 'pdf' && progress.locator.kind === 'pdf') {
            return (
              p.locator.page === progress.locator.page &&
              p.locator.charOffset === progress.locator.charOffset
            );
          }
          if (p.locator.kind === 'web-clip' && progress.locator.kind === 'web-clip') {
            return p.locator.url === progress.locator.url;
          }
          try {
            return JSON.stringify(p.locator) === JSON.stringify(progress.locator);
          } catch {
            return false;
          }
        });

        if (matchIndex >= 0) {
          currentParagraph = matchIndex + 1;
        } else if (progress.chunkIndex > 0) {
          currentParagraph = Math.min(
            totalParagraphs,
            Math.max(
              1,
              Math.round(
                (progress.chunkIndex / Math.max(1, totalParagraphs * 3)) * totalParagraphs,
              ),
            ),
          );
        }
      } else if (progress.chunkIndex > 0) {
        currentParagraph = Math.min(
          totalParagraphs,
          Math.max(
            1,
            Math.round(
              (progress.chunkIndex / Math.max(1, totalParagraphs * 3)) * totalParagraphs,
            ),
          ),
        );
      }

      percentComplete = Math.min(
        100,
        Math.max(0, Math.round((currentParagraph / totalParagraphs) * 100)),
      );
    }

      const lastReadAt = progress?.lastReadAt ?? book.lastReadAt;

      return {
        bookId: book.id,
        title: book.title,
        author: book.author,
        totalParagraphs,
        currentParagraph,
        percentComplete,
        lastReadAt,
      };
    }),
  );

  books.sort((a, b) => b.lastReadAt - a.lastReadAt);

  const sync = extractSyncInfo(syncEngine);

  let quotaBytes: number | null = null;
  let usageBytes: number | null = null;
  if (
    typeof navigator !== 'undefined' &&
    navigator.storage &&
    typeof navigator.storage.estimate === 'function'
  ) {
    try {
      const estimate = await navigator.storage.estimate();
      if (typeof estimate.quota === 'number') quotaBytes = estimate.quota;
      if (typeof estimate.usage === 'number') usageBytes = estimate.usage;
    } catch {
      // ignore storage estimation error
    }
  }

  const storage: StorageHealthInfo = {
    sessionCount: stats.sessionCount,
    maxSessions: MAX_SESSIONS,
    bookCount: bookSummaries.length,
    quotaBytes,
    usageBytes,
  };

  const platform =
    customDiagnostics !== undefined ? customDiagnostics : await getPlatformDiagnostics();

  return {
    stats,
    peakWpm,
    books,
    sync,
    storage,
    platform,
  };
}
