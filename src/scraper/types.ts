// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Web clip ingestion contract.
 *
 * All web clip routes (`android-share`, `rust-http`, `paste`) funnel
 * through Mozilla Readability before tokenizing. This file defines the shape
 * of the raw clip and the processed book.
 */

import type { SourceLocator } from "../engine/types";

/** Raw HTML clip from any intake route. */
export interface RawClip {
	readonly html: string;
	readonly url: string;
	readonly timestamp: number; // epoch ms
	readonly route: "android-share" | "rust-http" | "paste";
}

/** Result of running Mozilla Readability on a raw clip. */
export interface ReadabilityResult {
	readonly title: string;
	readonly byline: string | null;
	readonly content: string; // sanitized HTML
	readonly textContent: string; // plain text
	readonly length: number;
	readonly excerpt: string;
	readonly siteName: string | null;
}

/** Web clip processed into engine-ready paragraphs. */
export interface WebClipParagraph {
	readonly text: string;
	readonly locator: SourceLocator; // character offset within clip
}

export interface WebClipChapter {
	readonly id: string;
	readonly title: string;
	readonly paragraphs: readonly WebClipParagraph[];
	readonly locator: SourceLocator;
}

/** A web clip ingested as a DocumentBook (format: 'web'). */
export interface WebClipBook {
	readonly id: string; // `foliate:<md5>`
	readonly title: string;
	readonly author: string; // siteName or ''
	readonly chapters: readonly WebClipChapter[];
	readonly paragraphs: readonly WebClipParagraph[];
	readonly format: "web";
	readonly byteSize: number;
	readonly virtualLocations: number;
}

/** Error kinds specific to web clipping. */
export type WebClipError =
	| { readonly kind: "empty-clip"; readonly reason: string }
	| { readonly kind: "readability-failed"; readonly reason: string }
	| { readonly kind: "sanitization-failed"; readonly reason: string }
	| { readonly kind: "no-content"; readonly reason: string };

/** Discriminated result of a web clip ingest. */
export type WebClipResult =
	| { readonly ok: true; readonly book: WebClipBook }
	| { readonly ok: false; readonly error: WebClipError };
