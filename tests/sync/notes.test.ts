// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { describe, expect, it, vi } from "vitest";
import type { Annotation } from "../../src/storage/db";
import {
	type BookNotesSyncState,
	getNotesFilename,
	mergeAnnotations,
	readBookNotes,
	syncNotesWithRemote,
} from "../../src/sync/notes";
import type { SyncTransportImpl } from "../../src/sync/types";

describe("Notes Sync & LWW Merge", () => {
	it("generates consistent notes filename with .notes.json", () => {
		expect(getNotesFilename("foliate:abcdef123456")).toBe(
			"abcdef123456.notes.json",
		);
		expect(getNotesFilename("123456abcdef")).toBe("123456abcdef.notes.json");
	});

	const baseAnno: Annotation = {
		id: "a1",
		bookId: "foliate:test",
		startToken: 10,
		endToken: 12,
		locator: { kind: "cfi", cfi: "/6/2" },
		color: "yellow",
		selectedText: "sample text",
		createdAt: 1000,
		updatedAt: 1000,
	};

	it("combines non-conflicting annotations from local and remote in reading order", () => {
		const local = [baseAnno];
		const remoteAnno: Annotation = {
			id: "a2",
			bookId: "foliate:test",
			startToken: 2,
			endToken: 4,
			locator: { kind: "cfi", cfi: "/6/2" },
			color: "blue",
			selectedText: "first text",
			createdAt: 1001,
			updatedAt: 1001,
		};

		const merged = mergeAnnotations(local, [remoteAnno]);
		expect(merged).toHaveLength(2);
		expect(merged[0]?.id).toBe("a2");
		expect(merged[1]?.id).toBe("a1");
	});

	it("resolves conflicting edits via Last-Write-Wins", () => {
		const local = [{ ...baseAnno, note: "Local edit", updatedAt: 2000 }];
		const remote = [
			{ ...baseAnno, note: "Remote newer edit", updatedAt: 3000 },
		];

		const merged = mergeAnnotations(local, remote);
		expect(merged).toHaveLength(1);
		expect(merged[0]?.note).toBe("Remote newer edit");
	});

	it("respects deletion tombstones when deletion is newer than edit", () => {
		const local = [{ ...baseAnno, updatedAt: 1500 }];
		const remote = [{ ...baseAnno, updatedAt: 2000, deletedAt: 2000 }];

		const merged = mergeAnnotations(local, remote);
		expect(merged).toHaveLength(1);
		expect(merged[0]?.deletedAt).toBe(2000);
	});

	it("allows un-deleting/re-editing an annotation with newer updatedAt", () => {
		const local = [
			{ ...baseAnno, note: "Re-created after delete", updatedAt: 2500 },
		];
		const remote = [{ ...baseAnno, updatedAt: 2000, deletedAt: 2000 }];

		const merged = mergeAnnotations(local, remote);
		expect(merged).toHaveLength(1);
		expect(merged[0]?.note).toBe("Re-created after delete");
		expect(merged[0]?.deletedAt).toBeUndefined();
	});

	it("syncs with transport readRaw and writeRaw", async () => {
		const storage = new Map<string, string>();
		const mockTransport: SyncTransportImpl = {
			read: async () => ({
				ok: false,
				error: { kind: "not-found", bookId: "" },
			}),
			write: async () => ({
				ok: false,
				error: { kind: "not-found", bookId: "" },
			}),
			delete: async () => {},
			list: async () => [],
			readRaw: async (file) => storage.get(file) ?? null,
			writeRaw: async (file, content) => {
				storage.set(file, content);
			},
		};

		const localAnnos: Annotation[] = [baseAnno];
		const res = await syncNotesWithRemote(
			"foliate:test",
			localAnnos,
			mockTransport,
		);
		expect(res.merged).toHaveLength(1);
		expect(res.updatedRemote).toBe(true);

		const savedRaw = storage.get("test.notes.json");
		expect(savedRaw).toBeDefined();
		const parsed = JSON.parse(savedRaw ?? "{}") as BookNotesSyncState;
		expect(parsed.annotations[0]?.id).toBe("a1");

		// Read back
		const readBack = await readBookNotes("foliate:test", mockTransport);
		expect(readBack).not.toBeNull();
		expect(readBack?.annotations).toHaveLength(1);
	});

	it("aborts without overwriting when remote notes file is unreadable or corrupt, and skips null entries", async () => {
		const writeRaw = vi.fn(async () => {});
		const ioErrorTransport: SyncTransportImpl = {
			read: async () => ({
				ok: false,
				error: { kind: "not-found", bookId: "" },
			}),
			write: async () => ({
				ok: false,
				error: { kind: "not-found", bookId: "" },
			}),
			delete: async () => {},
			list: async () => [],
			readRaw: async () => {
				throw new Error("EACCES: permission denied");
			},
			writeRaw,
		};

		const ioRes = await syncNotesWithRemote(
			"foliate:test",
			[baseAnno],
			ioErrorTransport,
		);
		expect(ioRes.updatedRemote).toBe(false);
		expect(writeRaw).not.toHaveBeenCalled();

		const corruptTransport: SyncTransportImpl = {
			...ioErrorTransport,
			readRaw: async () => "{not valid json",
		};
		const corruptRes = await syncNotesWithRemote(
			"foliate:test",
			[baseAnno],
			corruptTransport,
		);
		expect(corruptRes.updatedRemote).toBe(false);
		expect(writeRaw).not.toHaveBeenCalled();

		const nullEntryTransport: SyncTransportImpl = {
			...ioErrorTransport,
			readRaw: async () =>
				JSON.stringify({
					bookId: "foliate:test",
					version: 1,
					lastModified: 2000,
					annotations: [null, baseAnno],
				}),
		};
		const validRes = await syncNotesWithRemote(
			"foliate:test",
			[],
			nullEntryTransport,
		);
		expect(validRes.updatedRemote).toBe(true);
		expect(validRes.merged).toHaveLength(1);
		expect(validRes.merged[0]?.id).toBe("a1");
	});
});
