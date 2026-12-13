// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { describe, expect, it, vi } from "vitest";
import type { Annotation } from "../../src/storage/db";
import {
	checkAndPromptConflicts,
	findConflictFiles,
	getPendingConflict,
	NOTES_CONFLICT_REGEX,
	type PendingConflict,
	resolveInteractiveConflict,
	resolveNotesConflicts,
	resolveStateConflicts,
	STATE_CONFLICT_REGEX,
} from "../../src/sync/conflicts";
import { SyncEngine } from "../../src/sync/engine";
import type { SyncState, SyncTransportImpl } from "../../src/sync/types";

describe("Syncthing Conflict Detection & Resolution", () => {
	const md5 = "e2fc714c4727ee9395f324cd2e7f331f";
	const otherMd5 = "a1b2c3d4e5f678901234567890abcdef";

	describe("Regex Pattern Matching", () => {
		it("matches valid Syncthing state conflict filenames", () => {
			const valid = `${md5}.sync-conflict-20261105-120000-DEVICE1.json`;
			expect(STATE_CONFLICT_REGEX.test(valid)).toBe(true);

			const match = valid.match(STATE_CONFLICT_REGEX);
			expect(match?.[1]).toBe(md5);
		});

		it("matches valid Syncthing notes conflict filenames", () => {
			const valid = `${md5}.notes.sync-conflict-20261105-120000-DEVICE1.json`;
			expect(NOTES_CONFLICT_REGEX.test(valid)).toBe(true);

			const match = valid.match(NOTES_CONFLICT_REGEX);
			expect(match?.[1]).toBe(md5);
		});

		it("does not cross-match state and notes conflicts", () => {
			const stateConflict = `${md5}.sync-conflict-20261105-120000-DEVICE1.json`;
			const notesConflict = `${md5}.notes.sync-conflict-20261105-120000-DEVICE1.json`;

			expect(NOTES_CONFLICT_REGEX.test(stateConflict)).toBe(false);
			expect(STATE_CONFLICT_REGEX.test(notesConflict)).toBe(false);
		});

		it("rejects regular state files and invalid patterns", () => {
			expect(STATE_CONFLICT_REGEX.test(`${md5}.json`)).toBe(false);
			expect(NOTES_CONFLICT_REGEX.test(`${md5}.notes.json`)).toBe(false);
			expect(
				STATE_CONFLICT_REGEX.test(`${md5}.sync-conflict-2026-11-DEVICE1.json`),
			).toBe(false);
			expect(
				STATE_CONFLICT_REGEX.test(
					`not-a-hash.sync-conflict-20261105-120000-DEV.json`,
				),
			).toBe(false);
			expect(
				STATE_CONFLICT_REGEX.test(
					`${md5}.sync-conflict-20261105-120000-DEV.tmp`,
				),
			).toBe(false);
		});
	});

	describe("findConflictFiles", () => {
		const fileList = [
			`${md5}.json`,
			`${md5}.notes.json`,
			`${md5}.sync-conflict-20261105-120000-DEV1.json`,
			`${md5}.sync-conflict-20261105-130000-DEV2.json`,
			`${md5}.notes.sync-conflict-20261105-120000-DEV1.json`,
			`${otherMd5}.sync-conflict-20261105-120000-DEV1.json`,
			`${otherMd5}.notes.sync-conflict-20261105-120000-DEV1.json`,
			"readme.txt",
		];

		it("isolates state and notes conflicts for a specific book id without foliate: prefix", () => {
			const result = findConflictFiles(fileList, md5);
			expect(result.stateConflicts).toEqual([
				`${md5}.sync-conflict-20261105-120000-DEV1.json`,
				`${md5}.sync-conflict-20261105-130000-DEV2.json`,
			]);
			expect(result.notesConflicts).toEqual([
				`${md5}.notes.sync-conflict-20261105-120000-DEV1.json`,
			]);
		});

		it("isolates conflicts for book id with foliate: prefix", () => {
			const result = findConflictFiles(fileList, `foliate:${md5}`);
			expect(result.stateConflicts).toHaveLength(2);
			expect(result.notesConflicts).toHaveLength(1);
		});

		it("returns empty lists if no conflict files match book", () => {
			const result = findConflictFiles(
				fileList,
				"ffffffffffffffffffffffffffffffff",
			);
			expect(result.stateConflicts).toEqual([]);
			expect(result.notesConflicts).toEqual([]);
		});
	});

	describe("resolveStateConflicts", () => {
		function createMockTransport(files: Record<string, string>): {
			transport: SyncTransportImpl;
			deleted: string[];
			files: Record<string, string>;
		} {
			const fileMap = { ...files };
			const deleted: string[] = [];

			const transport: SyncTransportImpl = {
				read: async () => ({
					ok: false,
					error: { kind: "not-found", bookId: "" },
				}),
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
			locator: { kind: "cfi", cfi: "/6/2" },
			wpm: 300,
			bookmarks: [],
			lastModified: 1000,
			version: 1,
		};

		it("adopts newer state from conflict file and deletes conflict file", async () => {
			const conflictFilename = `${md5}.sync-conflict-20261105-120000-DEV1.json`;
			const newerConflictState: SyncState = {
				bookId: `foliate:${md5}`,
				tokenIndex: 250,
				locator: { kind: "cfi", cfi: "/6/4" },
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

		it("keeps current state if all conflicts are older", async () => {
			const conflictFilename = `${md5}.sync-conflict-20261105-120000-DEV1.json`;
			const olderConflictState: SyncState = {
				bookId: `foliate:${md5}`,
				tokenIndex: 50,
				locator: { kind: "cfi", cfi: "/6/1" },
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

		it("picks the newest state among multiple conflict files", async () => {
			const f1 = `${md5}.sync-conflict-20261105-120000-DEV1.json`;
			const f2 = `${md5}.sync-conflict-20261105-130000-DEV2.json`;
			const s1: SyncState = {
				...currentState,
				tokenIndex: 200,
				lastModified: 1500,
			};
			const s2: SyncState = {
				...currentState,
				tokenIndex: 300,
				lastModified: 2500,
			};

			const { transport, deleted } = createMockTransport({
				[f1]: JSON.stringify(s1),
				[f2]: JSON.stringify(s2),
			});

			const winner = await resolveStateConflicts(
				`foliate:${md5}`,
				currentState,
				[f1, f2],
				transport,
			);

			expect(winner.tokenIndex).toBe(300);
			expect(winner.lastModified).toBe(2500);
			expect(deleted).toContain(f1);
			expect(deleted).toContain(f2);
		});
	});

	describe("resolveNotesConflicts", () => {
		function createMockTransport(files: Record<string, string>): {
			transport: SyncTransportImpl;
			deleted: string[];
			files: Record<string, string>;
		} {
			const fileMap = { ...files };
			const deleted: string[] = [];

			const transport: SyncTransportImpl = {
				read: async () => ({
					ok: false,
					error: { kind: "not-found", bookId: "" },
				}),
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
				id: "note-1",
				bookId: `foliate:${md5}`,
				startToken: 10,
				endToken: 15,
				locator: { kind: "cfi", cfi: "/6/2" },
				color: "yellow",
				selectedText: "Hello world",
				createdAt: 1000,
				updatedAt: 1000,
			},
		];

		it("merges annotations from conflict file, writes to <md5>.notes.json, and deletes conflict file", async () => {
			const conflictFilename = `${md5}.notes.sync-conflict-20261105-120000-DEV1.json`;
			const conflictNotes: Annotation[] = [
				{
					id: "note-2",
					bookId: `foliate:${md5}`,
					startToken: 20,
					endToken: 25,
					locator: { kind: "cfi", cfi: "/6/4" },
					color: "blue",
					selectedText: "Another quote",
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
			expect(merged.map((a) => a.id)).toEqual(["note-1", "note-2"]);
			expect(deleted).toContain(conflictFilename);

			const written = JSON.parse(files[`${md5}.notes.json`] ?? "{}");
			expect(written.annotations).toHaveLength(2);
		});
	});

	describe("Interactive Conflict Resolution", () => {
		function createMockTransport(files: Record<string, string>): {
			transport: SyncTransportImpl;
			deleted: string[];
			writtenFiles: Record<string, string>;
		} {
			const fileMap = { ...files };
			const deleted: string[] = [];

			const transport: SyncTransportImpl = {
				read: async (bookId) => {
					const content = fileMap[`${bookId.replace("foliate:", "")}.json`];
					return content
						? { ok: true, state: JSON.parse(content) }
						: { ok: false, error: { kind: "not-found", bookId } };
				},
				write: async (state) => {
					fileMap[`${state.bookId.replace("foliate:", "")}.json`] =
						JSON.stringify(state);
					return { ok: true, state };
				},
				delete: async (name) => {
					deleted.push(name);
					delete fileMap[name];
				},
				deleteRaw: async (name: string) => {
					deleted.push(name);
					delete fileMap[name];
				},
				list: async () => Object.keys(fileMap),
				listRaw: async () => Object.keys(fileMap),
				readRaw: async (name) => fileMap[name] ?? null,
				writeRaw: async (name, content) => {
					fileMap[name] = content;
				},
			};

			return { transport, deleted, writtenFiles: fileMap };
		}

		const localState: SyncState = {
			bookId: `foliate:${md5}`,
			tokenIndex: 120,
			locator: { kind: "cfi", cfi: "/6/2" },
			wpm: 300,
			bookmarks: [],
			lastModified: 1000,
			version: 1,
		};

		const localAnnotations: Annotation[] = [
			{
				id: "note-local",
				bookId: `foliate:${md5}`,
				startToken: 10,
				endToken: 20,
				locator: { kind: "cfi", cfi: "/6/2" },
				color: "yellow",
				selectedText: "Local text",
				createdAt: 1000,
				updatedAt: 1000,
			},
		];

		const remoteConflictState: SyncState = {
			bookId: `foliate:${md5}`,
			tokenIndex: 450,
			locator: { kind: "cfi", cfi: "/6/6" },
			wpm: 360,
			bookmarks: [],
			lastModified: 2000,
			version: 1,
		};

		const remoteConflictAnnotation: Annotation = {
			id: "note-remote",
			bookId: `foliate:${md5}`,
			startToken: 30,
			endToken: 40,
			locator: { kind: "cfi", cfi: "/6/6" },
			color: "blue",
			selectedText: "Remote text",
			createdAt: 2000,
			updatedAt: 2000,
		};

		const stateConflictName = `${md5}.sync-conflict-20261105-120000-DEV1.json`;
		const notesConflictName = `${md5}.notes.sync-conflict-20261105-120000-DEV1.json`;

		describe("getPendingConflict", () => {
			it("returns null when no conflict files exist", async () => {
				const { transport } = createMockTransport({
					[`${md5}.json`]: JSON.stringify(localState),
				});
				const conflict = await getPendingConflict(
					`foliate:${md5}`,
					localState,
					localAnnotations,
					transport,
				);
				expect(conflict).toBeNull();
			});

			it("detects state and notes conflicts and parses remote data", async () => {
				const { transport } = createMockTransport({
					[stateConflictName]: JSON.stringify(remoteConflictState),
					[notesConflictName]: JSON.stringify({
						bookId: `foliate:${md5}`,
						version: 1,
						lastModified: 2000,
						annotations: [remoteConflictAnnotation],
					}),
				});

				const conflict = await getPendingConflict(
					`foliate:${md5}`,
					localState,
					localAnnotations,
					transport,
				);
				expect(conflict).not.toBeNull();
				expect(conflict?.bookMd5).toBe(md5);
				expect(conflict?.stateConflicts).toEqual([stateConflictName]);
				expect(conflict?.notesConflicts).toEqual([notesConflictName]);
				expect(conflict?.remoteConflictState?.tokenIndex).toBe(450);
				expect(conflict?.remoteConflictAnnotations).toHaveLength(1);
				expect(conflict?.remoteConflictAnnotations?.[0]?.id).toBe(
					"note-remote",
				);
			});
		});

		describe("resolveInteractiveConflict", () => {
			it("executes keep-local by retaining local state/notes and deleting conflict files", async () => {
				const { transport, deleted, writtenFiles } = createMockTransport({
					[stateConflictName]: JSON.stringify(remoteConflictState),
					[notesConflictName]: JSON.stringify({
						bookId: `foliate:${md5}`,
						version: 1,
						lastModified: 2000,
						annotations: [remoteConflictAnnotation],
					}),
				});

				const conflict: PendingConflict = {
					bookId: `foliate:${md5}`,
					bookMd5: md5,
					stateConflicts: [stateConflictName],
					notesConflicts: [notesConflictName],
					localState,
					remoteConflictState,
					localAnnotations,
					remoteConflictAnnotations: [remoteConflictAnnotation],
				};

				const result = await resolveInteractiveConflict(
					"keep-local",
					conflict,
					transport,
				);

				expect(result.state).toEqual(localState);
				expect(result.annotations).toEqual(localAnnotations);
				expect(deleted).toContain(stateConflictName);
				expect(deleted).toContain(notesConflictName);

				const writtenState = JSON.parse(writtenFiles[`${md5}.json`] ?? "{}");
				expect(writtenState.tokenIndex).toBe(120);
				const writtenNotes = JSON.parse(
					writtenFiles[`${md5}.notes.json`] ?? "{}",
				);
				expect(writtenNotes.annotations).toHaveLength(1);
				expect(writtenNotes.annotations[0].id).toBe("note-local");
			});

			it("executes use-remote by applying remote state/notes and deleting conflict files", async () => {
				const { transport, deleted, writtenFiles } = createMockTransport({
					[stateConflictName]: JSON.stringify(remoteConflictState),
					[notesConflictName]: JSON.stringify({
						bookId: `foliate:${md5}`,
						version: 1,
						lastModified: 2000,
						annotations: [remoteConflictAnnotation],
					}),
				});

				const conflict: PendingConflict = {
					bookId: `foliate:${md5}`,
					bookMd5: md5,
					stateConflicts: [stateConflictName],
					notesConflicts: [notesConflictName],
					localState,
					remoteConflictState,
					localAnnotations,
					remoteConflictAnnotations: [remoteConflictAnnotation],
				};

				const result = await resolveInteractiveConflict(
					"use-remote",
					conflict,
					transport,
				);

				expect(result.state).toEqual(remoteConflictState);
				expect(result.annotations).toEqual([remoteConflictAnnotation]);
				expect(deleted).toContain(stateConflictName);
				expect(deleted).toContain(notesConflictName);

				const writtenState = JSON.parse(writtenFiles[`${md5}.json`] ?? "{}");
				expect(writtenState.tokenIndex).toBe(450);
				const writtenNotes = JSON.parse(
					writtenFiles[`${md5}.notes.json`] ?? "{}",
				);
				expect(writtenNotes.annotations).toHaveLength(1);
				expect(writtenNotes.annotations[0].id).toBe("note-remote");
			});

			it("executes merge-both by applying LWW and union merging annotations", async () => {
				const { transport, deleted, writtenFiles } = createMockTransport({
					[stateConflictName]: JSON.stringify(remoteConflictState),
					[notesConflictName]: JSON.stringify({
						bookId: `foliate:${md5}`,
						version: 1,
						lastModified: 2000,
						annotations: [remoteConflictAnnotation],
					}),
				});

				const conflict: PendingConflict = {
					bookId: `foliate:${md5}`,
					bookMd5: md5,
					stateConflicts: [stateConflictName],
					notesConflicts: [notesConflictName],
					localState,
					remoteConflictState,
					localAnnotations,
					remoteConflictAnnotations: [remoteConflictAnnotation],
				};

				const result = await resolveInteractiveConflict(
					"merge-both",
					conflict,
					transport,
				);

				expect(result.state.tokenIndex).toBe(450); // remote was newer (2000 > 1000)
				expect(result.annotations).toHaveLength(2); // union of local and remote
				expect(deleted).toContain(stateConflictName);
				expect(deleted).toContain(notesConflictName);

				const writtenNotes = JSON.parse(
					writtenFiles[`${md5}.notes.json`] ?? "{}",
				);
				expect(writtenNotes.annotations).toHaveLength(2);
			});
		});

		describe("checkAndPromptConflicts", () => {
			it("returns without conflict when none exist", async () => {
				const { transport } = createMockTransport({});
				const res = await checkAndPromptConflicts(
					`foliate:${md5}`,
					localState,
					localAnnotations,
					transport,
				);
				expect(res.hasConflict).toBe(false);
				expect(res.conflict).toBeNull();
			});

			it("prompts user when prompter is supplied and resolves choice", async () => {
				const { transport, deleted } = createMockTransport({
					[stateConflictName]: JSON.stringify(remoteConflictState),
				});

				const prompter = vi.fn(async (conflict: PendingConflict) => {
					expect(conflict.bookMd5).toBe(md5);
					return "use-remote" as const;
				});

				const res = await checkAndPromptConflicts(
					`foliate:${md5}`,
					localState,
					localAnnotations,
					transport,
					prompter,
				);

				expect(prompter).toHaveBeenCalled();
				expect(res.hasConflict).toBe(true);
				expect(res.choice).toBe("use-remote");
				expect(res.state.tokenIndex).toBe(450);
				expect(deleted).toContain(stateConflictName);
			});

			it("falls back to merge-both when prompter is not supplied", async () => {
				const { transport, deleted } = createMockTransport({
					[stateConflictName]: JSON.stringify(remoteConflictState),
				});

				const res = await checkAndPromptConflicts(
					`foliate:${md5}`,
					localState,
					localAnnotations,
					transport,
				);

				expect(res.hasConflict).toBe(true);
				expect(res.choice).toBe("merge-both");
				expect(res.state.tokenIndex).toBe(450);
				expect(deleted).toContain(stateConflictName);
			});

			it("works via SyncEngine.checkConflicts integration", async () => {
				const { transport, deleted } = createMockTransport({
					[stateConflictName]: JSON.stringify(remoteConflictState),
				});

				const engine = new SyncEngine({
					transport: { kind: "local", path: "/sync" },
					transportImpl: transport,
				});

				const res = await engine.checkConflicts(
					`foliate:${md5}`,
					localState,
					localAnnotations,
					async () => "keep-local",
				);

				expect(res.hasConflict).toBe(true);
				expect(res.choice).toBe("keep-local");
				expect(res.state.tokenIndex).toBe(120);
				expect(deleted).toContain(stateConflictName);
			});

			it("preserves conflict files when transport.write fails or writeRaw rejects", async () => {
				const remoteNotesSample: Annotation[] = [
					{
						id: "remote-note-1",
						bookId: `foliate:${md5}`,
						startToken: 30,
						endToken: 35,
						locator: { kind: "cfi", cfi: "/6/6" },
						color: "green",
						selectedText: "Remote note",
						createdAt: 3000,
						updatedAt: 3000,
					},
				];
				const {
					transport: failStateTransport,
					deleted: stateDeleted,
					writtenFiles: stateFiles,
				} = createMockTransport({
					[stateConflictName]: JSON.stringify(remoteConflictState),
				});
				failStateTransport.write = async () => ({
					ok: false,
					error: { kind: "io-error", reason: "disk full" },
				});

				await expect(
					resolveStateConflicts(
						`foliate:${md5}`,
						localState,
						[stateConflictName],
						failStateTransport,
					),
				).rejects.toThrow("io-error");
				expect(stateDeleted).toEqual([]);
				expect(stateFiles[stateConflictName]).toBeDefined();

				const {
					transport: failNotesTransport,
					deleted: notesDeleted,
					writtenFiles: notesFiles,
				} = createMockTransport({
					[notesConflictName]: JSON.stringify({
						bookId: `foliate:${md5}`,
						version: 1,
						lastModified: 3000,
						annotations: remoteNotesSample,
					}),
				});
				failNotesTransport.writeRaw = async () => {
					throw new Error("disk full");
				};

				await expect(
					resolveNotesConflicts(
						`foliate:${md5}`,
						localAnnotations,
						[notesConflictName],
						failNotesTransport,
					),
				).rejects.toThrow("disk full");
				expect(notesDeleted).toEqual([]);
				expect(notesFiles[notesConflictName]).toBeDefined();

				const {
					transport: failInteractiveTransport,
					deleted: interactiveDeleted,
					writtenFiles: interactiveFiles,
				} = createMockTransport({
					[stateConflictName]: JSON.stringify(remoteConflictState),
					[notesConflictName]: JSON.stringify({
						bookId: `foliate:${md5}`,
						version: 1,
						lastModified: 3000,
						annotations: remoteNotesSample,
					}),
				});
				failInteractiveTransport.write = async () => ({
					ok: false,
					error: { kind: "io-error", reason: "disk full" },
				});

				await expect(
					resolveInteractiveConflict(
						"use-remote",
						{
							bookId: `foliate:${md5}`,
							bookMd5: md5,
							stateConflicts: [stateConflictName],
							notesConflicts: [notesConflictName],
							localState,
							remoteConflictState,
							localAnnotations,
							remoteConflictAnnotations: remoteNotesSample,
						},
						failInteractiveTransport,
					),
				).rejects.toThrow("io-error");
				expect(interactiveDeleted).toEqual([]);
				expect(interactiveFiles[stateConflictName]).toBeDefined();
				expect(interactiveFiles[notesConflictName]).toBeDefined();
			});

			it("preserves newer canonical <md5>.json state and canonical <md5>.notes.json entries during merge", async () => {
				const canonicalNewerState: SyncState = {
					...localState,
					tokenIndex: 900,
					lastModified: 5000,
				};
				const canonicalOnlyNote: Annotation = {
					id: "note-canonical-only",
					bookId: `foliate:${md5}`,
					startToken: 50,
					endToken: 60,
					locator: { kind: "cfi", cfi: "/6/10" },
					color: "green",
					selectedText: "Canonical text",
					createdAt: 4000,
					updatedAt: 4000,
				};
				const { transport, writtenFiles } = createMockTransport({
					[`${md5}.json`]: JSON.stringify(canonicalNewerState),
					[`${md5}.notes.json`]: JSON.stringify({
						bookId: `foliate:${md5}`,
						version: 1,
						lastModified: 4000,
						annotations: [canonicalOnlyNote],
					}),
					[stateConflictName]: JSON.stringify(remoteConflictState), // lastModified: 2000
					[notesConflictName]: JSON.stringify({
						bookId: `foliate:${md5}`,
						version: 1,
						lastModified: 2000,
						annotations: [remoteConflictAnnotation],
					}),
				});

				const mergedState = await resolveStateConflicts(
					`foliate:${md5}`,
					localState, // lastModified: 1000
					[stateConflictName],
					transport,
				);
				expect(mergedState.tokenIndex).toBe(900);
				expect(
					(JSON.parse(writtenFiles[`${md5}.json`] ?? "{}") as SyncState)
						.tokenIndex,
				).toBe(900);

				const mergedNotes = await resolveNotesConflicts(
					`foliate:${md5}`,
					localAnnotations,
					[notesConflictName],
					transport,
				);
				expect(mergedNotes.map((a) => a.id)).toEqual([
					"note-local",
					"note-remote",
					"note-canonical-only",
				]);
			});
		});
	});
});
