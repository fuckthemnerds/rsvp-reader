// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	createLocalTransport,
	createSyncEngine,
	isSyncStateOversize,
	type SyncState,
	type SyncTransportImpl,
	setMockInvoke,
} from "../src/sync/index";

describe("Sync state limits", () => {
	const validState: SyncState = {
		bookId: "foliate:d41d8cd98f00b204e9800998ecf8427e",
		tokenIndex: 42,
		locator: { kind: "cfi", cfi: "/6/4[chap1]!/4/2/10" },
		wpm: 350,
		bookmarks: [
			{
				id: "bm-1",
				tokenIndex: 10,
				locator: { kind: "cfi", cfi: "/6/4[chap1]!/4/2/2" },
				label: "Great quote",
				createdAt: 1700000000000,
			},
		],
		lastModified: 1700000100000,
		version: 1,
	};

	it("valid state is well within 15 KB", () => {
		expect(isSyncStateOversize(validState)).toBe(false);
		const size = new TextEncoder().encode(JSON.stringify(validState)).length;
		expect(size).toBeLessThan(1000);
	});

	it("detects state exceeding 15 KB limit", () => {
		const hugeBookmarks = Array.from({ length: 500 }, (_, i) => ({
			id: `bm-${i}`,
			tokenIndex: i,
			locator: { kind: "cfi" as const, cfi: `/6/4!/4/2/${i}`.repeat(5) },
			label:
				"A very verbose bookmark label taking up a lot of space in the sync file".repeat(
					3,
				),
			createdAt: 1700000000000 + i,
		}));
		const oversizeState: SyncState = {
			...validState,
			bookmarks: hugeBookmarks,
		};
		expect(isSyncStateOversize(oversizeState)).toBe(true);
	});
});

describe("Local sync transport", () => {
	const memFiles = new Map<string, string>();
	const mockInvoke = async (cmd: string, args: Record<string, unknown>) => {
		if (cmd === "sync_read") {
			const path = args.path as string;
			const val = memFiles.get(path);
			if (!val) throw new Error("File not found");
			return val;
		}
		if (cmd === "sync_write") {
			const path = args.path as string;
			const content = args.content as string;
			memFiles.set(path, content);
			return;
		}
		if (cmd === "sync_delete") {
			const path = args.path as string;
			memFiles.delete(path);
			return;
		}
		if (cmd === "sync_list") {
			const dir = (args.dir as string).replace(/\/$/, "");
			const prefix = dir ? `${dir}/` : "";
			const files: string[] = [];
			for (const p of memFiles.keys()) {
				if (!prefix || p.startsWith(prefix)) {
					files.push(prefix ? p.slice(prefix.length) : p.replace(/^.*\//, ""));
				}
			}
			return files;
		}
		throw new Error(`Unknown command ${cmd}`);
	};

	beforeEach(() => {
		memFiles.clear();
		setMockInvoke(
			mockInvoke as unknown as typeof import("@tauri-apps/api/core").invoke,
		);
	});

	afterEach(() => {
		setMockInvoke(null);
	});

	const state: SyncState = {
		bookId: "foliate:testmd5123",
		tokenIndex: 100,
		locator: { kind: "pdf", page: 5, charOffset: 120 },
		wpm: 400,
		bookmarks: [],
		lastModified: 1700000000000,
		version: 1,
	};

	it("writes and reads back sync state via storage", async () => {
		const transport = createLocalTransport("/mock/sync");
		const writeRes = await transport.write(state);
		expect(writeRes.ok).toBe(true);

		const readRes = await transport.read("foliate:testmd5123");
		expect(readRes.ok).toBe(true);
		if (readRes.ok) {
			expect(readRes.state.tokenIndex).toBe(100);
			expect(readRes.state.wpm).toBe(400);
			expect(readRes.state.bookId).toBe("foliate:testmd5123");
		}
	});

	it("rejects oversize state writes", async () => {
		const transport = createLocalTransport("/mock/sync");
		const hugeString = "x".repeat(16_000);
		const hugeState: SyncState = {
			...state,
			bookmarks: [
				{
					id: "1",
					tokenIndex: 0,
					locator: { kind: "cfi", cfi: hugeString },
					label: hugeString,
					createdAt: 0,
				},
			],
		};

		const res = await transport.write(hugeState);
		expect(res.ok).toBe(false);
		if (!res.ok) {
			expect(res.error.kind).toBe("oversize");
		}
	});

	it("deletes sync state", async () => {
		const transport = createLocalTransport("/mock/sync");
		await transport.write(state);
		await transport.delete("foliate:testmd5123");
		const res = await transport.read("foliate:testmd5123");
		expect(res.ok).toBe(false);
	});

	it("lists stored sync files", async () => {
		const transport = createLocalTransport("/mock/sync");
		await transport.write(state);
		const list = await transport.list();
		expect(list).toContain("foliate:testmd5123");
	});

	it("returns io-error when Tauri IPC is unavailable", async () => {
		setMockInvoke(null);
		const transport = createLocalTransport("/mock/sync");
		const res = await transport.read("foliate:testmd5123");
		expect(res.ok).toBe(false);
		if (!res.ok) {
			expect(res.error.kind).toBe("io-error");
			if (res.error.kind === "io-error") {
				expect(res.error.reason).toContain("Tauri IPC not available");
			}
		}
	});
});

describe("SyncEngine", () => {
	const memFiles = new Map<string, string>();
	const mockInvoke = async (cmd: string, args: Record<string, unknown>) => {
		if (cmd === "sync_read") {
			const path = args.path as string;
			const val = memFiles.get(path);
			if (!val) throw new Error("File not found");
			return val;
		}
		if (cmd === "sync_write") {
			const path = args.path as string;
			const content = args.content as string;
			memFiles.set(path, content);
			return;
		}
		if (cmd === "sync_delete") {
			const path = args.path as string;
			memFiles.delete(path);
			return;
		}
		if (cmd === "sync_list") {
			return Array.from(memFiles.keys());
		}
		throw new Error(`Unknown command ${cmd}`);
	};

	beforeEach(() => {
		memFiles.clear();
		setMockInvoke(
			mockInvoke as unknown as typeof import("@tauri-apps/api/core").invoke,
		);
	});

	afterEach(() => {
		setMockInvoke(null);
	});

	it("manages reading positions, bookmarks, and WPM", () => {
		const engine = createSyncEngine();
		const initial = engine.createInitialState(
			"foliate:book1",
			{ kind: "cfi", cfi: "/6/2" },
			320,
		);
		expect(initial.bookId).toBe("foliate:book1");
		expect(initial.tokenIndex).toBe(0);
		expect(initial.wpm).toBe(320);

		const updatedPos = engine.updatePosition(initial, 50, {
			kind: "cfi",
			cfi: "/6/4",
		});
		expect(updatedPos.tokenIndex).toBe(50);
		expect(updatedPos.lastModified).toBeGreaterThanOrEqual(
			initial.lastModified,
		);

		const updatedWpm = engine.updateWpm(updatedPos, 450);
		expect(updatedWpm.wpm).toBe(450);

		const withBookmark = engine.addBookmark(updatedWpm, {
			tokenIndex: 25,
			locator: { kind: "cfi", cfi: "/6/3" },
			label: "Note",
		});
		expect(withBookmark.bookmarks).toHaveLength(1);
		expect(withBookmark.bookmarks[0]?.label).toBe("Note");

		const bookmarkId = withBookmark.bookmarks[0]?.id ?? "";
		const withoutBookmark = engine.removeBookmark(withBookmark, bookmarkId);
		expect(withoutBookmark.bookmarks).toHaveLength(0);
	});

	it("flush persists latest state even without pending timer", async () => {
		const engine = createSyncEngine({
			autoSync: false,
			transport: { kind: "local", path: "/mock/sync" },
		});
		const state = engine.createInitialState(
			"foliate:flushbook",
			{ kind: "cfi", cfi: "/6/2" },
			300,
		);
		engine.queueSave(state);
		await engine.flush("foliate:flushbook");
		const transport = createLocalTransport("/mock/sync");
		const read = await transport.read("foliate:flushbook");
		expect(read.ok).toBe(true);
	});

	it("treats empty transport path as disabled without writing to root", async () => {
		const engine = createSyncEngine({ transport: { kind: "local", path: "" } });
		expect(engine.isConfigured()).toBe(false);

		const status = engine.getStatus();
		expect(status.status).toBe("disabled");
		expect(status.error).toBeNull();

		const loadRes = await engine.load("foliate:testbook");
		expect(loadRes.ok).toBe(false);
		if (!loadRes.ok) {
			expect(loadRes.error.kind).toBe("not-found");
		}

		const state = engine.createInitialState(
			"foliate:testbook",
			{ kind: "cfi", cfi: "/6/2" },
			300,
		);
		const saveRes = await engine.save(state);
		expect(saveRes.ok).toBe(false);
		if (!saveRes.ok) {
			expect(saveRes.error.kind).toBe("io-error");
			if (saveRes.error.kind === "io-error") {
				expect(saveRes.error.reason).toContain("Sync folder not configured");
			}
		}

		// queueSave and flush should be no-ops without error
		engine.queueSave(state);
		await engine.flush("foliate:testbook");
		expect(memFiles.size).toBe(0);
	});

	it("serializes concurrent saves per book so an older slow save cannot overwrite a newer one", async () => {
		const holder: { stored: SyncState | null; release?: () => void } = {
			stored: null,
		};
		let readCount = 0;

		const slowTransport: SyncTransportImpl = {
			read: async (bookId) => {
				readCount += 1;
				if (readCount === 1) {
					await new Promise<void>((resolve) => {
						holder.release = resolve;
					});
				}
				return holder.stored
					? { ok: true, state: holder.stored }
					: { ok: false, error: { kind: "not-found", bookId } };
			},
			write: async (state) => {
				holder.stored = state;
				return { ok: true, state };
			},
			delete: async () => {},
			list: async () => [],
		};

		const engine = createSyncEngine({
			transport: { kind: "local", path: "/mock/sync" },
			transportImpl: slowTransport,
		});

		const olderState: SyncState = {
			bookId: "foliate:racebook",
			tokenIndex: 100,
			locator: { kind: "cfi", cfi: "/6/2" },
			wpm: 300,
			bookmarks: [],
			lastModified: 1000,
			version: 1,
		};
		const newerState: SyncState = {
			...olderState,
			tokenIndex: 500,
			lastModified: 2000,
		};

		const p1 = engine.save(olderState);
		const p2 = engine.save(newerState);
		await new Promise<void>((r) => setTimeout(r, 10));
		holder.release?.();

		await Promise.all([p1, p2]);
		expect(holder.stored?.tokenIndex).toBe(500);
	});
});
