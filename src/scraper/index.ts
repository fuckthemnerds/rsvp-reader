// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Unified web clip dispatcher.
 *
 * Routes clips from active Tauri intake methods through Readability:
 * 1. Android Share Intent / CLI args — receives text/plain or URLs
 * 2. Native Rust HTTP fetch — fetches article HTML via Tauri `fetch_url`
 * 3. Direct plain-text paste — wraps pasted paragraphs safely as HTML
 *
 * All routes produce a RawClip → runReadability → WebClipBook.
 */

import { strToU8 } from "fflate";
import type { SourceLocator } from "../engine/types";
import { bookIdFromMd5, virtualLocationCount } from "../ingest/types";
import { isTauriEnvironment } from "../storage/driver";
import { escapeHtml, runReadability, splitIntoParagraphs } from "./readability";
import type {
	RawClip,
	WebClipBook,
	WebClipChapter,
	WebClipResult,
} from "./types";

export { runReadability, splitIntoParagraphs } from "./readability";
export type {
	RawClip,
	ReadabilityResult,
	WebClipBook,
	WebClipChapter,
	WebClipError,
	WebClipParagraph,
	WebClipResult,
} from "./types";

export interface FetchUrlOptions {
	readonly fetchHtml?: (url: string) => Promise<string>;
}

/**
 * Process a raw HTML clip into a WebClipBook.
 */
export async function processWebClip(clip: RawClip): Promise<WebClipResult> {
	try {
		const readability = await runReadability(clip.html, clip.url);
		const paragraphs = splitIntoParagraphs(readability.content);

		if (paragraphs.length === 0) {
			return {
				ok: false,
				error: {
					kind: "no-content",
					reason: "Readability produced no paragraphs",
				},
			};
		}

		const webParagraphs = paragraphs.map((p) => ({
			text: p.text,
			locator: {
				kind: "web-clip",
				url: clip.url,
				charOffset: p.charOffset,
			} as SourceLocator,
		}));

		const chapter: WebClipChapter = {
			id: "chapter-1",
			title: readability.title,
			paragraphs: webParagraphs,
			locator: {
				kind: "web-clip",
				url: clip.url,
				charOffset: 0,
			} as SourceLocator,
		};

		const byteSize = strToU8(clip.html).length;
		const { md5 } = await import("../utils/md5");
		const md5Hex = md5(clip.html);

		const book: WebClipBook = {
			id: bookIdFromMd5(md5Hex),
			title: readability.title,
			author: readability.siteName ?? readability.byline ?? "",
			chapters: [chapter],
			paragraphs: webParagraphs,
			format: "web",
			byteSize,
			virtualLocations: virtualLocationCount(byteSize),
		};

		return { ok: true, book };
	} catch (err) {
		return {
			ok: false,
			error: { kind: "readability-failed", reason: String(err) },
		};
	}
}

/**
 * Process a clip from any active intake route.
 * This is the single entry point for web clip ingestion.
 */
export async function ingestWebClip(clip: RawClip): Promise<WebClipResult> {
	return processWebClip(clip);
}

/**
 * Process a clip from the Android Share Intent.
 * The Android side sends plain text or a URL via Tauri invoke.
 */
export async function ingestAndroidShare(
	input: {
		text?: string;
		url?: string;
		title?: string;
	},
	options?: FetchUrlOptions,
): Promise<WebClipResult> {
	if (input.text && input.text.trim().length > 0) {
		const lines = input.text
			.trim()
			.split(/\n+/)
			.map((l) => l.trim())
			.filter(Boolean);
		const html =
			lines.length > 1
				? lines.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n")
				: `<p>${escapeHtml(input.text.trim())}</p>`;
		const trimmedTitle = input.title?.trim();
		const head = trimmedTitle
			? `<head><title>${escapeHtml(trimmedTitle)}</title></head>`
			: "";
		const clip: RawClip = {
			html: `<html>${head}<body>${html}</body></html>`,
			url: input.url ?? "android-share:text",
			timestamp: Date.now(),
			route: "android-share",
		};
		const res = await processWebClip(clip);
		if (res.ok && trimmedTitle) {
			const updatedChapters = res.book.chapters.map((ch) => ({
				...ch,
				title: trimmedTitle,
			}));
			return {
				ok: true,
				book: {
					...res.book,
					title: trimmedTitle,
					chapters: updatedChapters,
				},
			};
		}
		return res;
	}
	if (input.url) {
		return fetchAndIngestUrl(input.url, options);
	}
	return {
		ok: false,
		error: { kind: "empty-clip", reason: "No text or URL in share intent" },
	};
}

/**
 * Process HTML retrieved from the native Rust HTTP fetch command.
 */
export async function ingestRustHttp(
	html: string,
	url: string,
): Promise<WebClipResult> {
	const clip: RawClip = {
		html,
		url,
		timestamp: Date.now(),
		route: "rust-http",
	};
	return processWebClip(clip);
}

/**
 * Fetch and ingest a URL using native Tauri HTTP (`fetch_url`), or ingest pasted article text directly.
 */
export async function fetchAndIngestUrl(
	url: string,
	options?: FetchUrlOptions,
): Promise<WebClipResult> {
	const trimmed = url.trim();
	if (!trimmed) {
		return {
			ok: false,
			error: { kind: "empty-clip", reason: "URL or text cannot be empty" },
		};
	}

	// Detect direct pasted article text instead of a URL
	if (
		trimmed.includes("\n") ||
		(trimmed.includes(" ") &&
			!/^https?:\/\//i.test(trimmed) &&
			!/^[a-z0-9-]+(\.[a-z0-9-]+)+/i.test(trimmed))
	) {
		const lines = trimmed
			.split(/\n+/)
			.map((l) => l.trim())
			.filter(Boolean);
		const html = lines.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n");
		return processWebClip({
			html: `<html><body>${html}</body></html>`,
			url: "pasted:text",
			timestamp: Date.now(),
			route: "paste",
		});
	}

	const normalizedUrl = /^https?:\/\//i.test(trimmed)
		? trimmed
		: `https://${trimmed}`;

	let html: string;
	try {
		if (options?.fetchHtml) {
			html = await options.fetchHtml(normalizedUrl);
		} else if (isTauriEnvironment()) {
			const mod = await import("@tauri-apps/api/core");
			html = await mod.invoke<string>("fetch_url", { url: normalizedUrl });
		} else {
			return {
				ok: false,
				error: {
					kind: "readability-failed",
					reason:
						"URL clipping requires the Tauri desktop or mobile app. Tip: You can copy and paste the article text directly into this box to speed-read it!",
				},
			};
		}
	} catch (err) {
		const errMsg = String(err);
		if (errMsg.includes("403")) {
			return {
				ok: false,
				error: {
					kind: "readability-failed",
					reason:
						"Access blocked by website (HTTP 403 Forbidden). The site may block automated readers or require login/CAPTCHA. Tip: You can copy and paste the article text directly into this box to speed-read it!",
				},
			};
		}
		return {
			ok: false,
			error: {
				kind: "readability-failed",
				reason: `Failed to fetch URL: ${errMsg}`,
			},
		};
	}
	return ingestRustHttp(html, normalizedUrl);
}

/**
 * Clip and ingest a web URL via native Tauri HTTP.
 */
export async function clipUrl(
	url: string,
	options?: FetchUrlOptions,
): Promise<WebClipResult> {
	return fetchAndIngestUrl(url, options);
}

/**
 * Ingest raw plain text into a readable WebClipBook.
 */
export async function clipText(
	text: string,
	title?: string,
): Promise<WebClipResult> {
	const trimmed = text.trim();
	if (!trimmed) {
		return {
			ok: false,
			error: { kind: "empty-clip", reason: "Shared text cannot be empty" },
		};
	}
	return ingestAndroidShare(
		title !== undefined ? { text: trimmed, title } : { text: trimmed },
	);
}

/**
 * Checks if a string looks like a web URL.
 */
export function isWebUrl(text: string): boolean {
	const trimmed = text.trim();
	if (trimmed.includes("\n")) return false;
	if (/^https?:\/\//i.test(trimmed)) return true;
	if (
		/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/[^\s]*)?$/i.test(trimmed) &&
		!trimmed.includes(" ")
	) {
		return true;
	}
	return false;
}

/**
 * Retrieves initial shared text or URL passed from Android ACTION_SEND intent or CLI arguments.
 */
export async function getInitialSharedText(): Promise<string | null> {
	try {
		const mod = await import("@tauri-apps/api/core").catch(() => null);
		if (!mod || typeof mod.invoke !== "function") return null;
		const text = await mod
			.invoke<string | null>("get_initial_shared_text")
			.catch(() => null);
		return text && text.trim().length > 0 ? text.trim() : null;
	} catch {
		return null;
	}
}

/**
 * Routes shared text or URL into either clipUrl or clipText.
 * If textOrUrl is not provided, queries getInitialSharedText().
 */
export async function handleSharedIntake(
	textOrUrl?: string | null,
	options?: FetchUrlOptions,
): Promise<WebClipResult | null> {
	const input =
		textOrUrl !== undefined ? textOrUrl : await getInitialSharedText();
	if (!input || input.trim().length === 0) return null;
	const trimmed = input.trim();

	if (isWebUrl(trimmed)) {
		return clipUrl(trimmed, options);
	}
	return clipText(trimmed);
}

/**
 * Check for pending Android Share Intent on app startup or resume.
 */
export async function checkAndroidShareIntent(
	options?: FetchUrlOptions,
): Promise<WebClipResult | null> {
	return handleSharedIntake(undefined, options);
}
