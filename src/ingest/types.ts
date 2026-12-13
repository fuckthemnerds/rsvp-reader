// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Unified document ingestion contract.
 *
 * Every parser (EPUB, PDF-selectable, PDF-OCR, web clip) produces one
 * {@link DocumentBook}. The RSVP engine then tokenizes the book's chapters
 * without knowing which format the source was. This file is the contract that
 * all ingest workers and the UI agree on; write it before any fan-out, same
 * pattern as `src/engine/types.ts`.
 */

import type { SourceLocator } from "../engine/types";

/** One paragraph of source text, with its locator. */
export interface Paragraph {
	readonly text: string;
	readonly locator: SourceLocator;
}

/** One chapter/section of a document. */
export interface Chapter {
	readonly id: string;
	readonly title: string;
	readonly paragraphs: readonly Paragraph[];
	/** EPUB CFI or PDF page range anchoring the chapter. */
	readonly locator: SourceLocator;
	/** Nesting depth in the table of contents (0 = top level). */
	readonly level?: number;
}

/** A fully ingested, engine-ready document. */
export interface DocumentBook {
	readonly id: string; // `foliate:<md5>` for sync matching
	readonly title: string;
	readonly author: string;
	readonly chapters: readonly Chapter[];
	/** Flat paragraph array across all chapters, for tokenization. */
	readonly paragraphs: readonly Paragraph[];
	/** Source format the book was parsed from. */
	readonly format: "epub" | "pdf" | "web" | "text";
	/** Total byte size of the source (for the 1,500-byte virtual location math). */
	readonly byteSize: number;
	/** Number of 1,500-byte virtual locations (Foliate pattern). */
	readonly virtualLocations: number;
}

/** Metadata extracted during ingestion. */
export interface BookMetadata {
	readonly title: string;
	readonly author: string;
	readonly language: string | null;
	readonly coverBlobUrl: string | null;
}

/** Discriminated result of an ingest attempt. */
export type IngestResult =
	| { readonly ok: true; readonly book: DocumentBook }
	| { readonly ok: false; readonly error: IngestError };

/** Discriminated failure reasons. */
export type IngestError =
	| { readonly kind: "unsupported-format"; readonly mime: string }
	| { readonly kind: "parse-failed"; readonly reason: string }
	| { readonly kind: "drm-protected"; readonly reason: string }
	| { readonly kind: "empty-document"; readonly reason: string }
	| { readonly kind: "io-error"; readonly reason: string };

/** 1,500 bytes per virtual location, per Foliate. */
export const VIRTUAL_LOCATION_BYTES = 1500;

/** Compute virtual location count for a byte size. */
export function virtualLocationCount(byteSize: number): number {
	if (byteSize <= 0) return 0;
	return Math.ceil(byteSize / VIRTUAL_LOCATION_BYTES);
}

/** Build a stable book id from an MD5 hex digest. */
export function bookIdFromMd5(md5Hex: string): string {
	return `foliate:${md5Hex}`;
}
