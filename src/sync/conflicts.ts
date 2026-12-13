// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Syncthing conflict file detection and resolution.
 *
 * Syncthing conflict copies follow the pattern:
 * - State conflict: <md5>.sync-conflict-<YYYYMMDD>-<HHMMSS>-<deviceID>.json
 * - Notes conflict: <md5>.notes.sync-conflict-<YYYYMMDD>-<HHMMSS>-<deviceID>.json
 */

import type { Annotation } from "../storage/db";
import {
	type BookNotesSyncState,
	isValidAnnotationEntry,
	mergeAnnotations,
	readBookNotesResult,
	writeBookNotes,
} from "./notes";
import type { SyncState, SyncTransportImpl } from "./types";

/**
 * Regex for Syncthing state conflict files:
 * e.g. e2fc714c4727ee9395f324cd2e7f331f.sync-conflict-20261105-120000-DEVICE1.json
 */
export const STATE_CONFLICT_REGEX =
	/^([a-f0-9]{32})\.sync-conflict-\d{8}-\d{6}-[A-Za-z0-9]+\.json$/;

/**
 * Regex for Syncthing notes conflict files:
 * e.g. e2fc714c4727ee9395f324cd2e7f331f.notes.sync-conflict-20261105-120000-DEVICE1.json
 */
export const NOTES_CONFLICT_REGEX =
	/^([a-f0-9]{32})\.notes\.sync-conflict-\d{8}-\d{6}-[A-Za-z0-9]+\.json$/;

export interface ConflictFiles {
	readonly stateConflicts: string[];
	readonly notesConflicts: string[];
}

export type ConflictResolutionChoice =
	| "keep-local"
	| "use-remote"
	| "merge-both";

export interface PendingConflict {
	readonly bookId: string;
	readonly bookMd5: string;
	readonly stateConflicts: readonly string[];
	readonly notesConflicts: readonly string[];
	readonly localState: SyncState;
	readonly remoteConflictState?: SyncState | undefined;
	readonly localAnnotations: readonly Annotation[];
	readonly remoteConflictAnnotations?: readonly Annotation[] | undefined;
}

/**
 * Find all state and notes conflict files matching a given book MD5 hash.
 * Accepts either `foliate:<md5>` or raw `<md5>`.
 */
export function findConflictFiles(
	filenames: string[],
	bookMd5: string,
): ConflictFiles {
	const targetMd5 = (
		bookMd5.startsWith("foliate:") ? bookMd5.slice(8) : bookMd5
	).toLowerCase();

	const stateConflicts: string[] = [];
	const notesConflicts: string[] = [];

	for (const filename of filenames) {
		const notesMatch = filename.match(NOTES_CONFLICT_REGEX);
		if (notesMatch && notesMatch[1]?.toLowerCase() === targetMd5) {
			notesConflicts.push(filename);
			continue;
		}

		const stateMatch = filename.match(STATE_CONFLICT_REGEX);
		if (stateMatch && stateMatch[1]?.toLowerCase() === targetMd5) {
			stateConflicts.push(filename);
		}
	}

	return { stateConflicts, notesConflicts };
}

/**
 * Delete a conflict file using raw delete or bookId delete.
 */
export async function deleteConflictFile(
	filename: string,
	transport: SyncTransportImpl,
): Promise<void> {
	if (transport.deleteRaw) {
		await transport.deleteRaw(filename);
	} else {
		await transport.delete(filename);
	}
}

/**
 * Detect pending conflicts for a book and parse remote states without mutating files.
 */
export async function getPendingConflict(
	bookId: string,
	localState: SyncState,
	localAnnotations: readonly Annotation[],
	transport: SyncTransportImpl,
): Promise<PendingConflict | null> {
	const targetMd5 = (
		bookId.startsWith("foliate:") ? bookId.slice(8) : bookId
	).toLowerCase();
	const allFiles = transport.listRaw
		? await transport.listRaw()
		: await transport.list();
	const { stateConflicts, notesConflicts } = findConflictFiles(
		allFiles,
		bookId,
	);

	if (stateConflicts.length === 0 && notesConflicts.length === 0) {
		return null;
	}

	let remoteConflictState: SyncState | undefined;
	for (const filename of stateConflicts) {
		try {
			const content = transport.readRaw
				? await transport.readRaw(filename)
				: null;
			if (content) {
				const parsed = JSON.parse(content) as SyncState;
				if (
					parsed &&
					typeof parsed === "object" &&
					typeof parsed.lastModified === "number" &&
					Number.isFinite(parsed.lastModified)
				) {
					if (
						!remoteConflictState ||
						parsed.lastModified > remoteConflictState.lastModified
					) {
						remoteConflictState = parsed;
					}
				}
			}
		} catch {
			// Ignore parse error
		}
	}

	const remoteNotesMap = new Map<string, Annotation>();
	for (const filename of notesConflicts) {
		try {
			const content = transport.readRaw
				? await transport.readRaw(filename)
				: null;
			if (content) {
				const parsed = JSON.parse(content) as
					| BookNotesSyncState
					| { annotations?: unknown }
					| unknown[];
				let notes: readonly Annotation[] = [];
				if (Array.isArray(parsed)) {
					notes = parsed as Annotation[];
				} else if (
					parsed &&
					typeof parsed === "object" &&
					"annotations" in parsed &&
					Array.isArray(parsed.annotations)
				) {
					notes = parsed.annotations as Annotation[];
				}

				for (const note of notes) {
					if (note?.id) {
						const existing = remoteNotesMap.get(note.id);
						if (!existing || note.updatedAt > existing.updatedAt) {
							remoteNotesMap.set(note.id, note);
						}
					}
				}
			}
		} catch {
			// Ignore parse error
		}
	}

	const remoteConflictAnnotations =
		remoteNotesMap.size > 0 ? Array.from(remoteNotesMap.values()) : undefined;

	return {
		bookId,
		bookMd5: targetMd5,
		stateConflicts,
		notesConflicts,
		localState,
		remoteConflictState,
		localAnnotations,
		remoteConflictAnnotations,
	};
}

/**
 * Resolve state conflict files for a book using Last-Write-Wins (LWW) based on `lastModified`.
 * Reads each conflict file, updates winner if conflict is newer, and deletes the conflict file.
 * Returns the winning SyncState.
 */
export async function resolveStateConflicts(
	bookId: string,
	currentState: SyncState,
	conflictFilenames: string[],
	transport: SyncTransportImpl,
): Promise<SyncState> {
	let winner = currentState;

	const canonical = await transport.read(bookId);
	if (
		canonical.ok &&
		typeof canonical.state.lastModified === "number" &&
		Number.isFinite(canonical.state.lastModified) &&
		canonical.state.lastModified > winner.lastModified
	) {
		winner = canonical.state;
	}

	for (const filename of conflictFilenames) {
		try {
			const content = transport.readRaw
				? await transport.readRaw(filename)
				: null;
			if (content) {
				const parsed = JSON.parse(content) as SyncState;
				if (
					parsed &&
					typeof parsed === "object" &&
					typeof parsed.lastModified === "number" &&
					Number.isFinite(parsed.lastModified)
				) {
					if (parsed.lastModified > winner.lastModified) {
						winner = parsed;
					}
				}
			}
		} catch {
			// Ignore malformed conflict file; cleanup happens after write succeeds
		}
	}

	if (!canonical.ok || winner !== canonical.state) {
		const writeRes = await transport.write(winner);
		if (!writeRes.ok) {
			throw new Error(
				`Failed to write resolved sync state: ${writeRes.error.kind}`,
			);
		}
	}

	for (const filename of conflictFilenames) {
		try {
			await deleteConflictFile(filename, transport);
		} catch {
			// Ignore deletion errors
		}
	}

	return winner;
}

/**
 * Resolve notes conflict files for a book using bidirectional annotation merging.
 * Reads the canonical `<md5>.notes.json` and each conflict file, merges all annotations
 * with local notes, writes merged state to `<md5>.notes.json`, deletes conflict files,
 * and returns the merged annotations.
 */
export async function resolveNotesConflicts(
	bookId: string,
	currentAnnotations: readonly Annotation[],
	conflictFilenames: string[],
	transport: SyncTransportImpl,
): Promise<Annotation[]> {
	let winnerAnnotations = [...currentAnnotations].filter(
		isValidAnnotationEntry,
	);

	const canonicalRes = await readBookNotesResult(bookId, transport);
	if (!canonicalRes.ok && canonicalRes.kind !== "not-found") {
		throw new Error(
			`Cannot merge notes conflict: canonical notes file unreadable (${canonicalRes.kind}): ${canonicalRes.reason}`,
		);
	}
	if (canonicalRes.ok && canonicalRes.state.annotations.length > 0) {
		winnerAnnotations = mergeAnnotations(
			winnerAnnotations,
			canonicalRes.state.annotations,
		);
	}

	for (const filename of conflictFilenames) {
		try {
			const content = transport.readRaw
				? await transport.readRaw(filename)
				: null;
			if (content) {
				const parsed = JSON.parse(content) as
					| BookNotesSyncState
					| { annotations?: unknown }
					| unknown[];
				let conflictNotes: readonly Annotation[] = [];
				if (Array.isArray(parsed)) {
					conflictNotes = parsed as Annotation[];
				} else if (
					parsed &&
					typeof parsed === "object" &&
					"annotations" in parsed &&
					Array.isArray(parsed.annotations)
				) {
					conflictNotes = parsed.annotations as Annotation[];
				}

				if (conflictNotes.length > 0) {
					winnerAnnotations = mergeAnnotations(
						winnerAnnotations,
						conflictNotes,
					);
				}
			}
		} catch {
			// Ignore malformed conflict file; cleanup happens after write succeeds
		}
	}

	const updatedState: BookNotesSyncState = {
		bookId,
		version: 1,
		lastModified: Date.now(),
		annotations: winnerAnnotations,
	};

	await writeBookNotes(updatedState, transport);

	for (const filename of conflictFilenames) {
		try {
			await deleteConflictFile(filename, transport);
		} catch {
			// Ignore deletion errors
		}
	}

	return winnerAnnotations;
}

/**
 * Execute interactive resolution for a pending conflict based on user choice.
 * - 'keep-local': Writes local state and notes to transport, cleans up conflict copies.
 * - 'use-remote': Adopts remote conflict state and notes, writes to transport, cleans up conflict copies.
 * - 'merge-both': Applies LWW progress and annotation union, writes to transport, cleans up conflict copies.
 */
export async function resolveInteractiveConflict(
	choice: ConflictResolutionChoice,
	conflict: PendingConflict,
	transport: SyncTransportImpl,
): Promise<{ state: SyncState; annotations: Annotation[] }> {
	let winnerState: SyncState;
	let winnerAnnotations: Annotation[];

	switch (choice) {
		case "keep-local": {
			winnerState = conflict.localState;
			winnerAnnotations = [...conflict.localAnnotations];
			const stateWrite = await transport.write(winnerState);
			if (!stateWrite.ok) {
				throw new Error(
					`Failed to write resolved sync state: ${stateWrite.error.kind}`,
				);
			}
			const updatedNotes: BookNotesSyncState = {
				bookId: conflict.bookId,
				version: 1,
				lastModified: Date.now(),
				annotations: winnerAnnotations,
			};
			await writeBookNotes(updatedNotes, transport);

			for (const file of conflict.stateConflicts) {
				try {
					await deleteConflictFile(file, transport);
				} catch {}
			}
			for (const file of conflict.notesConflicts) {
				try {
					await deleteConflictFile(file, transport);
				} catch {}
			}
			break;
		}
		case "use-remote": {
			winnerState = conflict.remoteConflictState ?? conflict.localState;
			winnerAnnotations =
				conflict.remoteConflictAnnotations &&
				conflict.remoteConflictAnnotations.length > 0
					? [...conflict.remoteConflictAnnotations]
					: [...conflict.localAnnotations];
			const stateWrite = await transport.write(winnerState);
			if (!stateWrite.ok) {
				throw new Error(
					`Failed to write resolved sync state: ${stateWrite.error.kind}`,
				);
			}
			const updatedNotes: BookNotesSyncState = {
				bookId: conflict.bookId,
				version: 1,
				lastModified: Date.now(),
				annotations: winnerAnnotations,
			};
			await writeBookNotes(updatedNotes, transport);

			for (const file of conflict.stateConflicts) {
				try {
					await deleteConflictFile(file, transport);
				} catch {}
			}
			for (const file of conflict.notesConflicts) {
				try {
					await deleteConflictFile(file, transport);
				} catch {}
			}
			break;
		}
		default: {
			winnerState = await resolveStateConflicts(
				conflict.bookId,
				conflict.localState,
				[...conflict.stateConflicts],
				transport,
			);
			winnerAnnotations = await resolveNotesConflicts(
				conflict.bookId,
				conflict.localAnnotations,
				[...conflict.notesConflicts],
				transport,
			);
			break;
		}
	}

	return { state: winnerState, annotations: winnerAnnotations };
}

/**
 * Check for conflict files on active books and prompt for resolution or use automatic fallback.
 */
export async function checkAndPromptConflicts(
	bookId: string,
	localState: SyncState,
	localAnnotations: readonly Annotation[],
	transport: SyncTransportImpl,
	prompter?: (conflict: PendingConflict) => Promise<ConflictResolutionChoice>,
): Promise<{
	state: SyncState;
	annotations: Annotation[];
	hasConflict: boolean;
	conflict: PendingConflict | null;
	choice?: ConflictResolutionChoice;
}> {
	const pending = await getPendingConflict(
		bookId,
		localState,
		localAnnotations,
		transport,
	);
	if (!pending) {
		return {
			state: localState,
			annotations: [...localAnnotations],
			hasConflict: false,
			conflict: null,
		};
	}

	let choice: ConflictResolutionChoice = "merge-both";
	if (prompter) {
		choice = await prompter(pending);
	}

	const resolved = await resolveInteractiveConflict(choice, pending, transport);

	return {
		state: resolved.state,
		annotations: resolved.annotations,
		hasConflict: true,
		conflict: pending,
		choice,
	};
}
