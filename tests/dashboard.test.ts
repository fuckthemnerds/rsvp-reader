import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentBook } from "../src/ingest/types";
import {
	clearReadingStats,
	recordReadingSession,
} from "../src/storage/analytics";
import {
	fetchDashboardData,
	formatDuration,
	formatPercent,
	formatSpeed,
	formatWords,
} from "../src/storage/dashboard";
import { saveBook, saveProgress } from "../src/storage/db";
import { createSyncEngine, type SyncEngine } from "../src/sync/engine";
import type { SyncError } from "../src/sync/types";

// In-memory IndexedDB mock
function createMockIndexedDB() {
	const stores = new Map<string, Map<string, unknown>>();

	function getStore(name: string): Map<string, unknown> {
		let s = stores.get(name);
		if (!s) {
			s = new Map<string, unknown>();
			stores.set(name, s);
		}
		return s;
	}

	const mockDb = {
		objectStoreNames: {
			contains: (name: string) => stores.has(name),
		},
		createObjectStore: (name: string) => {
			getStore(name);
			return {
				createIndex: () => {},
			};
		},
		transaction: (_storeNames: string[], _mode: string) => {
			let pendingRequests = 0;
			const tx = {
				objectStore: (name: string) => {
					const storeMap = getStore(name);
					return {
						get: (key: string) => {
							pendingRequests += 1;
							const req: {
								result?: unknown;
								error?: unknown;
								onsuccess?: () => void;
								onerror?: () => void;
							} = {};
							setTimeout(() => {
								req.result = storeMap.get(key);
								req.onsuccess?.();
								pendingRequests -= 1;
								if (pendingRequests === 0) tx.oncomplete?.();
							}, 0);
							return req;
						},
						getAll: () => {
							pendingRequests += 1;
							const req: {
								result?: unknown;
								error?: unknown;
								onsuccess?: () => void;
								onerror?: () => void;
							} = {};
							setTimeout(() => {
								req.result = Array.from(storeMap.values());
								req.onsuccess?.();
								pendingRequests -= 1;
								if (pendingRequests === 0) tx.oncomplete?.();
							}, 0);
							return req;
						},
						put: (val: Record<string, unknown>) => {
							pendingRequests += 1;
							const req: {
								result?: unknown;
								error?: unknown;
								onsuccess?: () => void;
								onerror?: () => void;
							} = {};
							const key = (val.id ?? val.bookId) as string;
							storeMap.set(key, val);
							setTimeout(() => {
								req.onsuccess?.();
								pendingRequests -= 1;
								if (pendingRequests === 0) tx.oncomplete?.();
							}, 0);
							return req;
						},
						delete: (key: string) => {
							pendingRequests += 1;
							storeMap.delete(key);
							setTimeout(() => {
								pendingRequests -= 1;
								if (pendingRequests === 0) tx.oncomplete?.();
							}, 0);
						},
					};
				},
				oncomplete: null as (() => void) | null,
				onerror: null as (() => void) | null,
			};
			return tx;
		},
	};

	return {
		open: (_name: string, _version: number) => {
			const req: {
				result?: unknown;
				error?: unknown;
				onupgradeneeded?: () => void;
				onsuccess?: () => void;
				onerror?: () => void;
			} = {};
			setTimeout(() => {
				req.result = mockDb;
				req.onupgradeneeded?.();
				req.onsuccess?.();
			}, 0);
			return req;
		},
	};
}

describe("Dashboard formatters", () => {
	describe("formatDuration", () => {
		it("handles 0s and non-positive/non-finite values", () => {
			expect(formatDuration(0)).toBe("0s");
			expect(formatDuration(-15)).toBe("0s");
			expect(formatDuration(Number.NaN)).toBe("0s");
			expect(formatDuration(Number.POSITIVE_INFINITY)).toBe("0s");
		});

		it("handles seconds only (under 60s)", () => {
			expect(formatDuration(45)).toBe("45s");
			expect(formatDuration(1)).toBe("1s");
			expect(formatDuration(59.9)).toBe("59s");
		});

		it("handles minutes and seconds", () => {
			expect(formatDuration(312)).toBe("5m 12s");
			expect(formatDuration(300)).toBe("5m");
			expect(formatDuration(61)).toBe("1m 1s");
		});

		it("handles hours and minutes", () => {
			expect(formatDuration(9000)).toBe("2h 30m");
			expect(formatDuration(7200)).toBe("2h");
			expect(formatDuration(8100)).toBe("2h 15m");
		});
	});

	describe("formatWords", () => {
		it("handles 0 and negative words", () => {
			expect(formatWords(0)).toBe("0 words");
			expect(formatWords(-100)).toBe("0 words");
			expect(formatWords(Number.NaN)).toBe("0 words");
		});

		it("formats with locale commas", () => {
			expect(formatWords(12345)).toBe("12,345 words");
			expect(formatWords(14250)).toBe("14,250 words");
			expect(formatWords(1000000)).toBe("1,000,000 words");
		});
	});

	describe("formatSpeed", () => {
		it("formats as X WPM", () => {
			expect(formatSpeed(320)).toBe("320 WPM");
			expect(formatSpeed(0)).toBe("0 WPM");
			expect(formatSpeed(-50)).toBe("0 WPM");
			expect(formatSpeed(450.4)).toBe("450 WPM");
		});
	});

	describe("formatPercent", () => {
		it("formats fractions (0 to 1) and whole percentages (1 to 100)", () => {
			expect(formatPercent(0.45)).toBe("45%");
			expect(formatPercent(45)).toBe("45%");
			expect(formatPercent(0)).toBe("0%");
			expect(formatPercent(1)).toBe("100%");
			expect(formatPercent(100)).toBe("100%");
		});

		it("clamps values out of range [0, 100]", () => {
			expect(formatPercent(-0.5)).toBe("0%");
			expect(formatPercent(-10)).toBe("0%");
			expect(formatPercent(105)).toBe("100%");
			expect(formatPercent(150)).toBe("100%");
		});
	});
});

describe("Dashboard data aggregation", () => {
	const originalIndexedDb = globalThis.indexedDB;
	const originalNavigator = globalThis.navigator;
	const mem = new Map<string, string>();
	const mockLocalStorage = {
		getItem: (k: string) => mem.get(k) ?? null,
		setItem: (k: string, v: string) => mem.set(k, v),
		removeItem: (k: string) => mem.delete(k),
		clear: () => mem.clear(),
	};

	beforeEach(() => {
		(
			globalThis as unknown as { localStorage: typeof mockLocalStorage }
		).localStorage = mockLocalStorage;
		(globalThis as unknown as { indexedDB: unknown }).indexedDB =
			createMockIndexedDB();
		clearReadingStats();
	});

	afterEach(() => {
		(globalThis as unknown as { indexedDB: unknown }).indexedDB =
			originalIndexedDb;
		Object.defineProperty(globalThis, "navigator", {
			value: originalNavigator,
			writable: true,
			configurable: true,
		});
		vi.restoreAllMocks();
	});

	it("aggregates empty state with clean defaults", async () => {
		const data = await fetchDashboardData();

		expect(data.stats.totalWords).toBe(0);
		expect(data.stats.totalSeconds).toBe(0);
		expect(data.stats.averageWpm).toBe(0);
		expect(data.stats.sessionCount).toBe(0);
		expect(data.peakWpm).toBe(0);
		expect(data.books).toEqual([]);

		expect(data.sync.status).toBe("idle");
		expect(data.sync.transportKind).toBe("local");
		expect(data.sync.errorSummary).toBeNull();

		expect(data.storage.sessionCount).toBe(0);
		expect(data.storage.maxSessions).toBe(200);
		expect(data.storage.bookCount).toBe(0);
		expect(data.storage.quotaBytes).toBeNull();
		expect(data.storage.usageBytes).toBeNull();
	});

	it("aggregates populated reading analytics and calculates peak WPM", async () => {
		recordReadingSession("book-1", 60, 300, 300);
		recordReadingSession("book-2", 120, 900, 450);

		const data = await fetchDashboardData();

		expect(data.stats.sessionCount).toBe(2);
		expect(data.stats.totalSeconds).toBe(180);
		expect(data.stats.totalWords).toBe(1200);
		expect(data.stats.averageWpm).toBe(400); // (300*60 + 450*120)/180 = (18000 + 54000)/180 = 400
		expect(data.peakWpm).toBe(450);
		expect(data.storage.sessionCount).toBe(2);
	});

	it("maps book progress and sorts by lastReadAt descending", async () => {
		const book1: DocumentBook = {
			id: "foliate:book111111111111111111111111111",
			title: "Book One",
			author: "Author A",
			format: "epub",
			byteSize: 10000,
			virtualLocations: 7,
			chapters: [],
			paragraphs: [
				{ text: "P1", locator: { kind: "cfi", cfi: "/6/2" } },
				{ text: "P2", locator: { kind: "cfi", cfi: "/6/4" } },
				{ text: "P3", locator: { kind: "cfi", cfi: "/6/6" } },
				{ text: "P4", locator: { kind: "cfi", cfi: "/6/8" } },
			],
		};

		const book2: DocumentBook = {
			id: "foliate:book222222222222222222222222222",
			title: "Book Two",
			author: "Author B",
			format: "pdf",
			byteSize: 20000,
			virtualLocations: 14,
			chapters: [],
			paragraphs: [
				{ text: "P1", locator: { kind: "pdf", page: 1, charOffset: 0 } },
				{ text: "P2", locator: { kind: "pdf", page: 2, charOffset: 0 } },
			],
		};

		await saveBook(book1);
		await saveBook(book2);

		// Book 1: 4 tokens total, at token 3 of 4 (75%), read earlier at t=1000
		await saveProgress({
			bookId: book1.id,
			chunkIndex: 3,
			tokenIndex: 3,
			locator: { kind: "cfi", cfi: "/6/6" },
			wpm: 320,
			lastReadAt: 1000,
		});

		// Book 2: 2 tokens total, at token 2 of 2 (100%), read more recently at t=2000
		await saveProgress({
			bookId: book2.id,
			chunkIndex: 2,
			tokenIndex: 2,
			locator: { kind: "pdf", page: 2, charOffset: 0 },
			wpm: 380,
			lastReadAt: 2000,
		});

		const data = await fetchDashboardData();

		expect(data.books).toHaveLength(2);
		// Ordered by lastReadAt descending: Book Two first
		expect(data.books[0]?.bookId).toBe(book2.id);
		expect(data.books[0]?.title).toBe("Book Two");
		expect(data.books[0]?.totalParagraphs).toBe(2);
		expect(data.books[0]?.currentParagraph).toBe(2);
		expect(data.books[0]?.percentComplete).toBe(100);
		expect(data.books[0]?.lastReadAt).toBe(2000);

		// Book One second
		expect(data.books[1]?.bookId).toBe(book1.id);
		expect(data.books[1]?.title).toBe("Book One");
		expect(data.books[1]?.totalParagraphs).toBe(4);
		expect(data.books[1]?.currentParagraph).toBe(3);
		expect(data.books[1]?.percentComplete).toBe(75);
		expect(data.books[1]?.lastReadAt).toBe(1000);
	});

	it("computes token-based percentComplete for multi-word paragraphs without fetching full books", async () => {
		const { getDbDriver, resetDbForTesting } = await import(
			"../src/storage/db"
		);
		resetDbForTesting();
		const multiWordBook: DocumentBook = {
			id: "foliate:multiword1111111111111111111111",
			title: "Multi-Word Book",
			author: "Author C",
			format: "epub",
			byteSize: 4096,
			virtualLocations: 3,
			chapters: [],
			paragraphs: [
				{
					text: "One two three four five",
					locator: { kind: "cfi", cfi: "/6/2" },
				},
				{
					text: "Six seven eight nine ten",
					locator: { kind: "cfi", cfi: "/6/4" },
				},
			],
		};
		await saveBook(multiWordBook);
		await saveProgress({
			bookId: multiWordBook.id,
			chunkIndex: 1,
			tokenIndex: 4,
			locator: { kind: "cfi", cfi: "/6/2" },
			wpm: 300,
			lastReadAt: 5000,
		});

		const driver = await getDbDriver();
		const selectSpy = vi.spyOn(driver, "select");
		try {
			const data = await fetchDashboardData(undefined, null);
			expect(data.books).toHaveLength(1);
			expect(data.books[0]?.totalParagraphs).toBe(2);
			expect(data.books[0]?.percentComplete).toBe(40);
			const queries = selectSpy.mock.calls.map(([sql]) => sql);
			expect(
				queries.some((sql) => sql.includes("FROM books WHERE id =")),
			).toBe(false);
		} finally {
			selectSpy.mockRestore();
			resetDbForTesting();
		}
	});

	it("integrates with SyncEngine to report status, transportKind, and errors", async () => {
		// 1. Mock engine in success state
		const mockSuccessEngine = {
			getStatus: () => ({ status: "success" as const, error: null }),
			getTransportKind: () => "local" as const,
		} as unknown as SyncEngine;

		const data1 = await fetchDashboardData(mockSuccessEngine);
		expect(data1.sync.status).toBe("success");
		expect(data1.sync.transportKind).toBe("local");
		expect(data1.sync.errorSummary).toBeNull();

		// 2. Mock engine in conflict error state
		const conflictError: SyncError = {
			kind: "conflict",
			local: {
				bookId: "b1",
				tokenIndex: 1,
				locator: { kind: "cfi", cfi: "" },
				wpm: 300,
				bookmarks: [],
				lastModified: 100,
				version: 1,
			},
			remote: {
				bookId: "b1",
				tokenIndex: 5,
				locator: { kind: "cfi", cfi: "" },
				wpm: 300,
				bookmarks: [],
				lastModified: 200,
				version: 1,
			},
		};
		const mockConflictEngine = {
			getStatus: () => ({ status: "error" as const, error: conflictError }),
			getTransportKind: () => "local" as const,
		} as unknown as SyncEngine;

		const data2 = await fetchDashboardData(mockConflictEngine);
		expect(data2.sync.status).toBe("error");
		expect(data2.sync.transportKind).toBe("local");
		expect(data2.sync.errorSummary).toContain("Conflict");

		// 3. Real SyncEngine instance
		const realEngine = createSyncEngine({
			transport: { kind: "local", path: "/test/path" },
		});
		const data3 = await fetchDashboardData(realEngine);
		expect(data3.sync.status).toBe("idle");
		expect(data3.sync.transportKind).toBe("local");
		expect(data3.sync.errorSummary).toBeNull();
	});

	it("safely queries and handles storage estimates when available or missing", async () => {
		// With navigator.storage.estimate returning values
		Object.defineProperty(globalThis, "navigator", {
			value: {
				storage: {
					estimate: vi.fn().mockResolvedValue({
						quota: 500_000_000,
						usage: 50_000_000,
					}),
				},
			},
			writable: true,
			configurable: true,
		});

		const dataWithStorage = await fetchDashboardData();
		expect(dataWithStorage.storage.quotaBytes).toBe(500_000_000);
		expect(dataWithStorage.storage.usageBytes).toBe(50_000_000);

		// With navigator.storage.estimate rejecting
		Object.defineProperty(globalThis, "navigator", {
			value: {
				storage: {
					estimate: vi
						.fn()
						.mockRejectedValue(new Error("Storage permission denied")),
				},
			},
			writable: true,
			configurable: true,
		});

		const dataWithStorageError = await fetchDashboardData();
		expect(dataWithStorageError.storage.quotaBytes).toBeNull();
		expect(dataWithStorageError.storage.usageBytes).toBeNull();
	});

	it("degrades gracefully when analytics or library SQLite queries fail", async () => {
		const { resetDbForTesting } = await import("../src/storage/db");
		const failingDriver = {
			execute: async () => {
				throw new Error("database is locked");
			},
			select: async () => {
				throw new Error("database is locked");
			},
			close: async () => {},
		};
		resetDbForTesting(failingDriver);

		try {
			const data = await fetchDashboardData(undefined, null);
			expect(data.stats.totalSeconds).toBe(0);
			expect(data.stats.sessions).toEqual([]);
			expect(data.books).toEqual([]);
			expect(data.storage.bookCount).toBe(0);
		} finally {
			resetDbForTesting();
		}
	});
});
