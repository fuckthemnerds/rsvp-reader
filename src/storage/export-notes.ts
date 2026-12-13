// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Markdown Export Utility for Notes & Highlights.
 *
 * Formats annotations into human-readable Markdown and triggers
 * clean file downloads across browser, PWA, and desktop WebKit.
 */

import type { Annotation } from "./db";
import { isTauriEnvironment } from "./driver";

export interface SaveTextFileOptions {
	readonly mimeType?: string;
	readonly filterName?: string;
	readonly extensions?: readonly string[];
}

export interface ExportDepsForTesting {
	readonly saveDialog?: (options: {
		defaultPath?: string;
		filters?: Array<{ name: string; extensions: string[] }>;
	}) => Promise<string | null>;
	readonly invokeWrite?: (path: string, content: string) => Promise<void>;
}

let exportDepsForTesting: ExportDepsForTesting | null = null;

export function setExportDepsForTesting(
	deps: ExportDepsForTesting | null,
): void {
	exportDepsForTesting = deps;
}

/**
 * Format a list of annotations for a book into a structured Markdown document.
 * Filters out deleted annotations and sorts in reading order (startToken).
 */
export function formatNotesAsMarkdown(
	bookTitle: string,
	annotations: readonly Annotation[],
	now: Date | number = Date.now(),
): string {
	const exportDateStr = new Date(now).toISOString().slice(0, 10);
	const title = bookTitle.trim() || "Untitled Document";

	const active = annotations
		.filter((a) => a.deletedAt === undefined)
		.sort((a, b) => a.startToken - b.startToken || a.createdAt - b.createdAt);

	const header = [
		`# Notes & Highlights: ${title}`,
		`*Exported from RSVP Reader on ${exportDateStr}*`,
		"",
		"---",
	].join("\n");

	if (active.length === 0) {
		return `${header}\n\n*No notes or highlights.*`;
	}

	const sections = active.map((anno) => {
		const start = anno.startToken + 1;
		const end = anno.endToken + 1;
		const createdStr = new Date(anno.createdAt).toISOString().slice(0, 10);
		const escapedQuote = anno.selectedText.replace(/\n/g, "\n> ");

		const lines: string[] = [
			`### Highlight (tokens ${start}-${end}) [${anno.color}]`,
			`> "${escapedQuote}"`,
			"",
		];

		if (anno.note && anno.note.trim().length > 0) {
			lines.push(`**Note:** ${anno.note.trim()}`);
		}

		lines.push(`*Created on ${createdStr}*`);
		return lines.join("\n");
	});

	return `${header}\n\n${sections.join("\n\n---\n\n")}`;
}

/**
 * Trigger browser download of a Markdown file from a text string.
 */
export function downloadMarkdownFile(filename: string, content: string): void {
	triggerBlobDownload(filename, content, "text/markdown;charset=utf-8");
}

function triggerBlobDownload(
	filename: string,
	content: string,
	mimeType: string,
): void {
	const blob = new Blob([content], { type: mimeType });
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = filename;
	document.body.append(a);
	a.click();
	a.remove();
	URL.revokeObjectURL(url);
}

/**
 * Save a text file via Tauri native save dialog + atomic Rust write when
 * running in Tauri, or fall back to a browser blob download outside Tauri.
 */
export async function saveTextFile(
	filename: string,
	content: string,
	options?: SaveTextFileOptions,
): Promise<boolean> {
	const useTauri = exportDepsForTesting !== null || isTauriEnvironment();
	if (useTauri) {
		const saveFn =
			exportDepsForTesting?.saveDialog ??
			(await import("@tauri-apps/plugin-dialog")).save;
		const dialogOptions: {
			defaultPath: string;
			filters?: Array<{ name: string; extensions: string[] }>;
		} = { defaultPath: filename };
		if (options?.extensions && options.extensions.length > 0) {
			dialogOptions.filters = [
				{
					name: options.filterName ?? "File",
					extensions: [...options.extensions],
				},
			];
		}

		const selectedPath = await saveFn(dialogOptions);
		if (!selectedPath) {
			return false;
		}

		if (exportDepsForTesting?.invokeWrite) {
			await exportDepsForTesting.invokeWrite(selectedPath, content);
		} else {
			const { invoke } = await import("@tauri-apps/api/core");
			await invoke("write_export_file", {
				path: selectedPath,
				content,
			});
		}
		return true;
	}

	triggerBlobDownload(
		filename,
		content,
		options?.mimeType ?? "text/plain;charset=utf-8",
	);
	return true;
}
