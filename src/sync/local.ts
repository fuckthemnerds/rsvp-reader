// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Local filesystem sync transport (Syncthing folder).
 *
 * Uses Tauri fs/sync commands on desktop/mobile.
 */

import type { SyncResult, SyncState, SyncTransportImpl } from "./types";

/** Dynamically load Tauri invoke. Returns null if not running in Tauri. */
async function getInvoke(): Promise<
	typeof import("@tauri-apps/api/core").invoke | null
> {
	try {
		if (
			typeof window === "undefined" ||
			!("__TAURI_INTERNALS__" in window || "__TAURI_IPC__" in window)
		) {
			return null;
		}
		const mod = await import("@tauri-apps/api/core");
		return mod.invoke;
	} catch {
		return null;
	}
}

let mockInvokeFn: typeof import("@tauri-apps/api/core").invoke | null = null;

/** Set a mock invoke function for testing outside Tauri. */
export function setMockInvoke(
	fn: typeof import("@tauri-apps/api/core").invoke | null,
): void {
	mockInvokeFn = fn;
}

/** Local transport using Tauri commands for Syncthing directory sync. */
export class LocalSyncTransport implements SyncTransportImpl {
	private basePath: string;
	private invokeFn: typeof import("@tauri-apps/api/core").invoke | null = null;
	private initialized = false;
	private customInvoke: typeof import("@tauri-apps/api/core").invoke | null =
		null;

	constructor(
		basePath: string,
		customInvoke?: typeof import("@tauri-apps/api/core").invoke,
	) {
		this.basePath = basePath;
		this.customInvoke = customInvoke ?? null;
	}

	private async ensureInvoke(): Promise<
		typeof import("@tauri-apps/api/core").invoke | null
	> {
		if (this.customInvoke) return this.customInvoke;
		if (mockInvokeFn) return mockInvokeFn;
		if (!this.initialized) {
			this.invokeFn = await getInvoke();
			this.initialized = true;
		}
		return this.invokeFn;
	}

	/** Get the full path for a book's sync file. */
	private filePath(bookId: string): string {
		const md5 = bookId.startsWith("foliate:") ? bookId.slice(8) : bookId;
		return `${this.basePath}/${md5}.json`;
	}

	/** Read sync state from local file. */
	async read(bookId: string): Promise<SyncResult> {
		const invoke = await this.ensureInvoke();
		if (!invoke) {
			return {
				ok: false,
				error: { kind: "io-error", reason: "Tauri IPC not available" },
			};
		}
		try {
			const content = await invoke<string>("sync_read", {
				path: this.filePath(bookId),
			});
			const state = JSON.parse(content) as SyncState;
			return { ok: true, state };
		} catch (err) {
			const msg = String(err);
			if (
				msg.includes("not found") ||
				msg.includes("ENOENT") ||
				msg.includes("No such file")
			) {
				return { ok: false, error: { kind: "not-found", bookId } };
			}
			return { ok: false, error: { kind: "io-error", reason: msg } };
		}
	}

	/** Write sync state to local file. */
	async write(state: SyncState): Promise<SyncResult> {
		const json = JSON.stringify(state);
		const size = new TextEncoder().encode(json).length;
		if (size > 15_360) {
			return { ok: false, error: { kind: "oversize", size, limit: 15_360 } };
		}

		const invoke = await this.ensureInvoke();
		if (!invoke) {
			return {
				ok: false,
				error: { kind: "io-error", reason: "Tauri IPC not available" },
			};
		}
		try {
			await invoke("sync_write", {
				path: this.filePath(state.bookId),
				content: json,
			});
			return { ok: true, state };
		} catch (err) {
			return { ok: false, error: { kind: "io-error", reason: String(err) } };
		}
	}

	/** Delete sync file. */
	async delete(bookId: string): Promise<void> {
		const invoke = await this.ensureInvoke();
		if (!invoke) {
			return;
		}
		try {
			await invoke("sync_delete", { path: this.filePath(bookId) });
		} catch {
			// ignore
		}
	}

	/** List all sync files in the directory. */
	async list(): Promise<string[]> {
		const invoke = await this.ensureInvoke();
		if (!invoke) {
			return [];
		}
		try {
			const entries = await invoke<string[]>("sync_list", {
				dir: this.basePath,
			});
			return entries
				.filter((e) => e.endsWith(".json"))
				.map((e) => `foliate:${e.slice(0, -5)}`);
		} catch {
			return [];
		}
	}

	/** Read a raw file (e.g. <md5>.notes.json) by relative filename. */
	async readRaw(filename: string): Promise<string | null> {
		const invoke = await this.ensureInvoke();
		if (!invoke) {
			return null;
		}
		try {
			return await invoke<string>("sync_read", {
				path: `${this.basePath}/${filename}`,
			});
		} catch (err) {
			const msg = String(err);
			if (
				msg.includes("not found") ||
				msg.includes("ENOENT") ||
				msg.includes("No such file")
			) {
				return null;
			}
			throw err;
		}
	}

	/** Write a raw file (e.g. <md5>.notes.json) by relative filename. */
	async writeRaw(filename: string, content: string): Promise<void> {
		const invoke = await this.ensureInvoke();
		if (!invoke) {
			return;
		}
		await invoke("sync_write", {
			path: `${this.basePath}/${filename}`,
			content,
		});
	}

	/** Delete a raw file by relative filename. */
	async deleteRaw(filename: string): Promise<void> {
		const invoke = await this.ensureInvoke();
		if (!invoke) {
			return;
		}
		try {
			await invoke("sync_delete", { path: `${this.basePath}/${filename}` });
		} catch {
			// ignore
		}
	}

	/** List all raw entries in the sync directory. */
	async listRaw(): Promise<string[]> {
		const invoke = await this.ensureInvoke();
		if (!invoke) {
			return [];
		}
		try {
			return await invoke<string[]>("sync_list_all", { dir: this.basePath });
		} catch {
			return [];
		}
	}
}

/**
 * Notify the native Tauri backend of the canonical sync root directory so
 * `sync_*` commands enforce path scoping. Safe no-op outside Tauri.
 */
export async function syncRootWithBackend(path: string): Promise<void> {
	const invoke = await getInvoke();
	if (!invoke) return;
	await invoke("set_sync_root", { path: path.trim() });
}

/** Create a LocalSyncTransport from a Tauri fs path. */
export function createLocalTransport(
	path: string,
	customInvoke?: typeof import("@tauri-apps/api/core").invoke,
): LocalSyncTransport {
	return new LocalSyncTransport(path, customInvoke);
}
