// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import {
	clipText,
	clipUrl,
	isWebUrl,
	type WebClipBook,
} from "../scraper/index";
import { isTauriEnvironment } from "../storage/driver";

export const SHARED_INTENT_EVENT = "shared-intent" as const;

export type SharedIntentPayload =
	| {
			readonly kind: "text";
			readonly text: string;
			readonly subject?: string;
	  }
	| {
			readonly kind: "file";
			readonly path: string;
			readonly filename: string;
			readonly mime: string;
			readonly uri?: string;
	  };

export type InvokeFn = (
	cmd: string,
	args?: Record<string, unknown>,
) => Promise<unknown>;

export type ListenFn = (
	event: string,
	handler: (event: { readonly payload: unknown }) => void,
) => Promise<() => void>;

export interface SharedFileImportInput {
	readonly bytes: Uint8Array;
	readonly filename: string;
	readonly mime: string;
}

export interface SharedIntentHandlers {
	readonly onBook: (book: WebClipBook) => Promise<void> | void;
	readonly onImportBytes: (
		input: SharedFileImportInput,
	) => Promise<boolean> | boolean;
	readonly fetchHtml?: (url: string) => Promise<string>;
	readonly readFile?: (path: string) => Promise<Uint8Array>;
}

/**
 * Runtime type guard for payloads sent by `share_intent` / `ShareIntentPlugin.kt`.
 */
export function isValidSharedIntentPayload(
	value: unknown,
): value is SharedIntentPayload {
	if (value === null || typeof value !== "object") {
		return false;
	}
	const record = value as Record<string, unknown>;
	if (record.kind === "text") {
		if (typeof record.text !== "string") return false;
		if (record.subject !== undefined && typeof record.subject !== "string") {
			return false;
		}
		return true;
	}
	if (record.kind === "file") {
		if (
			typeof record.path !== "string" ||
			typeof record.filename !== "string" ||
			typeof record.mime !== "string"
		) {
			return false;
		}
		if (record.uri !== undefined && typeof record.uri !== "string") {
			return false;
		}
		return true;
	}
	return false;
}

function resolveInvokeFn(customInvoke?: InvokeFn): InvokeFn {
	if (customInvoke) {
		return customInvoke;
	}
	return async (cmd: string, args?: Record<string, unknown>) => {
		const mod = await import("@tauri-apps/api/core");
		return mod.invoke(cmd, args);
	};
}

/**
 * Queries the initial cold-start shared intent (text, URL, or staged document file).
 * Safe no-op returning `null` outside the Tauri runtime.
 */
export async function getInitialSharedIntent(
	customInvoke?: InvokeFn,
): Promise<SharedIntentPayload | null> {
	if (!customInvoke && !isTauriEnvironment()) {
		return null;
	}
	try {
		const invokeFn = resolveInvokeFn(customInvoke);
		const raw = await invokeFn("get_initial_shared_intent");
		return isValidSharedIntentPayload(raw) ? raw : null;
	} catch {
		return null;
	}
}

/**
 * Reads bytes for a backend-authorized shared file via the `read_shared_file` IPC command.
 */
export async function readSharedFileBytes(
	path: string,
	customInvoke?: InvokeFn,
): Promise<Uint8Array> {
	if (!customInvoke && !isTauriEnvironment()) {
		throw new Error("Shared file reading requires the Tauri runtime");
	}
	const invokeFn = resolveInvokeFn(customInvoke);
	const raw = await invokeFn("read_shared_file", { path });
	if (raw instanceof Uint8Array) {
		return raw;
	}
	if (raw instanceof ArrayBuffer) {
		return new Uint8Array(raw);
	}
	if (Array.isArray(raw)) {
		return Uint8Array.from(raw);
	}
	throw new Error("Unexpected binary payload from read_shared_file");
}

/**
 * Routes a validated shared intent payload to either web/text clipping or document ingestion.
 */
export async function handleSharedIntentPayload(
	payload: SharedIntentPayload,
	handlers: SharedIntentHandlers,
): Promise<boolean> {
	if (payload.kind === "text") {
		const trimmed = payload.text.trim();
		if (!trimmed) {
			return false;
		}
		const result = isWebUrl(trimmed)
			? await clipUrl(
					trimmed,
					handlers.fetchHtml ? { fetchHtml: handlers.fetchHtml } : undefined,
				)
			: await clipText(trimmed, payload.subject);
		if (!result.ok) {
			return false;
		}
		await handlers.onBook(result.book);
		return true;
	}

	if (!payload.path.trim()) {
		return false;
	}
	const readFile =
		handlers.readFile ?? ((filePath: string) => readSharedFileBytes(filePath));
	const bytes = await readFile(payload.path);
	return Boolean(
		await handlers.onImportBytes({
			bytes,
			filename: payload.filename,
			mime: payload.mime,
		}),
	);
}

/**
 * Subscribes to warm-start runtime `shared-intent` Tauri events emitted by `onNewIntent`.
 * Safe no-op returning `null` outside the Tauri runtime.
 */
export async function registerSharedIntentListener(
	onIntent: (payload: SharedIntentPayload) => void | Promise<void>,
	customListen?: ListenFn,
): Promise<(() => void) | null> {
	if (!customListen && !isTauriEnvironment()) {
		return null;
	}
	try {
		const listenFn: ListenFn =
			customListen ??
			(async (
				event: string,
				handler: (e: { readonly payload: unknown }) => void,
			) => {
				const mod = await import("@tauri-apps/api/event");
				return mod.listen<unknown>(event, handler);
			});
		return await listenFn(SHARED_INTENT_EVENT, (event) => {
			if (isValidSharedIntentPayload(event.payload)) {
				void onIntent(event.payload);
			}
		});
	} catch {
		return null;
	}
}
