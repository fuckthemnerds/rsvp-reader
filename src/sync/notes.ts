// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Notes & highlights sync module.
 *
 * Persists and syncs annotations via a separate `<md5>.notes.json` file on all transports.
 * Keeps the primary `<md5>.json` state file strictly under 15 KB.
 * Handles bidirectional merge with Last-Write-Wins (LWW) and deletion tombstones.
 */

import type { Annotation } from "../storage/db";
import type { SyncTransportImpl } from "./types";

/** Synced notes payload. */
export interface BookNotesSyncState {
	readonly bookId: string;
	readonly version: number;
	readonly lastModified: number;
	readonly annotations: readonly Annotation[];
}

/** Construct relative notes filename `<md5>.notes.json`. */
export function getNotesFilename(bookId: string): string {
	const md5 = bookId.startsWith("foliate:") ? bookId.slice(8) : bookId;
	return `${md5}.notes.json`;
}

/** Validate that an unknown value is a well-formed Annotation entry. */
export function isValidAnnotationEntry(item: unknown): item is Annotation {
	if (!item || typeof item !== "object") return false;
	const o = item as Record<string, unknown>;
	if (typeof o.id !== "string" || o.id.length === 0) return false;
	if (typeof o.bookId !== "string" || o.bookId.length === 0) return false;
	if (
		typeof o.startToken !== "number" ||
		!Number.isFinite(o.startToken) ||
		typeof o.endToken !== "number" ||
		!Number.isFinite(o.endToken) ||
		typeof o.createdAt !== "number" ||
		!Number.isFinite(o.createdAt) ||
		typeof o.updatedAt !== "number" ||
		!Number.isFinite(o.updatedAt)
	) {
		return false;
	}
	if (
		o.deletedAt !== undefined &&
		(typeof o.deletedAt !== "number" || !Number.isFinite(o.deletedAt))
	) {
		return false;
	}
	if (typeof o.color !== "string" || typeof o.selectedText !== "string") {
		return false;
	}
	return true;
}

/**
 * Merge local and remote annotations using Last-Write-Wins (LWW) per annotation id.
 * Deletion tombstones (`deletedAt`) are respected when newer than conflicting edits.
 */
export function mergeAnnotations(
	local: readonly Annotation[],
	remote: readonly Annotation[],
): Annotation[] {
	const map = new Map<string, Annotation>();

	for (const item of local) {
		if (!isValidAnnotationEntry(item)) continue;
		map.set(item.id, item);
	}

	for (const remoteItem of remote) {
		if (!isValidAnnotationEntry(remoteItem)) continue;
		const existing = map.get(remoteItem.id);
		if (!existing) {
			map.set(remoteItem.id, remoteItem);
		} else {
			if (remoteItem.updatedAt > existing.updatedAt) {
				map.set(remoteItem.id, remoteItem);
			} else if (remoteItem.updatedAt === existing.updatedAt) {
				// If timestamps are equal and remote has deletion tombstone, prefer deletion
				if (
					remoteItem.deletedAt !== undefined &&
					existing.deletedAt === undefined
				) {
					map.set(remoteItem.id, remoteItem);
				}
			}
		}
	}

	return Array.from(map.values()).sort((a, b) => a.startToken - b.startToken);
}

export type ReadBookNotesResult =
	| { readonly ok: true; readonly state: BookNotesSyncState }
	| { readonly ok: false; readonly kind: "not-found" }
	| {
			readonly ok: false;
			readonly kind: "io-error" | "corrupt";
			readonly reason: string;
	  };

/** Read notes from sync transport, distinguishing missing files from I/O or parse errors. */
export async function readBookNotesResult(
	bookId: string,
	transport: SyncTransportImpl,
): Promise<ReadBookNotesResult> {
	if (!transport.readRaw) return { ok: false, kind: "not-found" };
	const filename = getNotesFilename(bookId);
	let content: string | null;
	try {
		content = await transport.readRaw(filename);
	} catch (err) {
		return { ok: false, kind: "io-error", reason: String(err) };
	}
	if (content === null) {
		return { ok: false, kind: "not-found" };
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(content);
	} catch (err) {
		return { ok: false, kind: "corrupt", reason: String(err) };
	}
	if (
		!parsed ||
		typeof parsed !== "object" ||
		!Array.isArray((parsed as BookNotesSyncState).annotations)
	) {
		return {
			ok: false,
			kind: "corrupt",
			reason: "Invalid notes sync payload shape",
		};
	}
	const rawState = parsed as BookNotesSyncState;
	const validAnnotations = rawState.annotations.filter(isValidAnnotationEntry);
	return {
		ok: true,
		state: {
			...rawState,
			annotations: validAnnotations,
		},
	};
}

/** Read notes from sync transport. */
export async function readBookNotes(
	bookId: string,
	transport: SyncTransportImpl,
): Promise<BookNotesSyncState | null> {
	const result = await readBookNotesResult(bookId, transport);
	return result.ok ? result.state : null;
}

/** Write notes to sync transport. */
export async function writeBookNotes(
	state: BookNotesSyncState,
	transport: SyncTransportImpl,
): Promise<void> {
	if (!transport.writeRaw) return;
	const filename = getNotesFilename(state.bookId);
	const json = JSON.stringify(state, null, 2);
	await transport.writeRaw(filename, json);
}

/** Sync local annotations with remote notes file and write back merged state. */
export async function syncNotesWithRemote(
	bookId: string,
	localAnnotations: readonly Annotation[],
	transport: SyncTransportImpl,
): Promise<{ merged: Annotation[]; updatedRemote: boolean }> {
	const remoteResult = await readBookNotesResult(bookId, transport);
	if (!remoteResult.ok && remoteResult.kind !== "not-found") {
		return {
			merged: localAnnotations.filter(isValidAnnotationEntry),
			updatedRemote: false,
		};
	}
	const remoteAnnotations = remoteResult.ok
		? remoteResult.state.annotations
		: [];
	const merged = mergeAnnotations(localAnnotations, remoteAnnotations);

	const now = Date.now();
	const newState: BookNotesSyncState = {
		bookId,
		version: 1,
		lastModified: now,
		annotations: merged,
	};

	await writeBookNotes(newState, transport);
	return { merged, updatedRemote: true };
}
