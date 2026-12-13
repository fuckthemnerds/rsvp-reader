// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Library drawer UI component according to IBM Carbon v11.
 *
 * Allows users to:
 * - Pick local files (.epub, .pdf, .txt) to ingest into IndexedDB
 * - Clip articles from the web via URL paste (Mozilla Readability pipeline)
 * - Browse the library of stored books
 * - Resume reading any stored book
 * - Delete books
 * - Export / import library backups
 */

import {
	type BookSummary,
	deleteBook,
	exportBackup,
	getBook,
	importBackup,
	listBooks,
	type StoredBookRecord,
} from "../storage/db";
import { saveTextFile } from "../storage/export-notes";
import { showAlertDialog, showConfirmDialog } from "./dialog";
import { iconClose, iconLink, iconTrash, iconUpload } from "./icons";

export interface LibraryDrawerHandle {
	readonly element: HTMLElement;
	open(): Promise<void>;
	close(): void;
	toggle(): Promise<boolean>;
	refresh(): Promise<void>;
	destroy(): void;
}

export interface LibraryDrawerOptions {
	readonly onSelectBook: (book: StoredBookRecord) => void;
	readonly onDeleteBook?: (bookId: string) => Promise<void> | void;
	readonly onImportFile: (file: File) => Promise<void>;
	readonly onClipUrl?: (url: string) => Promise<void>;
}

export function createLibraryDrawer(
	doc: Document,
	options: LibraryDrawerOptions,
): LibraryDrawerHandle {
	let open = false;

	const element = doc.createElement("section");
	element.className = "rsvp-library-drawer";
	element.setAttribute("aria-label", "Library drawer");

	const header = doc.createElement("h2");
	const headerTitle = doc.createElement("span");
	headerTitle.textContent = "Library";

	const closeButton = doc.createElement("button");
	closeButton.className = "rsvp-lib-close";
	closeButton.type = "button";
	closeButton.title = "Close library";
	closeButton.setAttribute("aria-label", "Close library");
	closeButton.append(iconClose());
	closeButton.addEventListener("click", () => closeDrawer());

	header.append(headerTitle, closeButton);

	// Intake Section (File Import + Web Clip)
	const intakeSection = doc.createElement("div");
	intakeSection.className = "rsvp-lib-intake";

	const fileInput = doc.createElement("input");
	fileInput.type = "file";
	fileInput.accept =
		".epub,.pdf,.txt,application/epub+zip,application/pdf,text/plain";
	fileInput.style.display = "none";
	fileInput.addEventListener("change", async () => {
		const file = fileInput.files?.[0];
		if (file) {
			await options.onImportFile(file);
			fileInput.value = "";
			await refreshList();
		}
	});

	const uploadBtn = doc.createElement("button");
	uploadBtn.className = "rsvp-lib-btn";
	uploadBtn.type = "button";
	uploadBtn.append(iconUpload(), doc.createTextNode(" Import File"));
	uploadBtn.addEventListener("click", () => fileInput.click());

	// Web clip input row
	const clipRow = doc.createElement("div");
	clipRow.className = "rsvp-lib-clip-row";

	const urlInput = doc.createElement("input");
	urlInput.type = "url";
	urlInput.className = "rsvp-lib-url-input";
	urlInput.placeholder = "Paste URL to scrape & read…";
	urlInput.setAttribute("aria-label", "Article URL to clip");

	const clipBtn = doc.createElement("button");
	clipBtn.className = "rsvp-lib-clip-btn";
	clipBtn.type = "button";
	clipBtn.append(iconLink(), doc.createTextNode(" Clip"));

	const handleClip = async () => {
		const url = urlInput.value.trim();
		if (!url || !options.onClipUrl) return;
		clipBtn.disabled = true;
		const _prevText = clipBtn.textContent;
		clipBtn.textContent = "Fetching…";
		try {
			await options.onClipUrl(url);
			urlInput.value = "";
			await refreshList();
		} finally {
			clipBtn.disabled = false;
			clipBtn.textContent = "";
			clipBtn.append(iconLink(), doc.createTextNode(" Clip"));
		}
	};

	clipBtn.addEventListener("click", () => void handleClip());
	urlInput.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			if (e.isComposing || e.keyCode === 229) return;
			void handleClip();
		}
	});

	clipRow.append(urlInput, clipBtn);
	intakeSection.append(uploadBtn, clipRow);

	// Backup & Restore Actions
	const backupActions = doc.createElement("div");
	backupActions.className = "rsvp-lib-backup-row";

	const backupBtn = doc.createElement("button");
	backupBtn.className = "rsvp-lib-secondary-btn";
	backupBtn.type = "button";
	backupBtn.textContent = "Export JSON";
	backupBtn.title = "Export entire library backup as JSON";
	backupBtn.addEventListener("click", async () => {
		try {
			const json = await exportBackup();
			await saveTextFile(`rsvp-library-backup-${Date.now()}.json`, json, {
				mimeType: "application/json;charset=utf-8",
				filterName: "JSON Backup",
				extensions: ["json"],
			});
		} catch (err) {
			await showAlertDialog(element, {
				title: "Export Failed",
				message: `Export failed: ${String(err)}`,
				variant: "error",
			});
		}
	});

	const restoreInput = doc.createElement("input");
	restoreInput.type = "file";
	restoreInput.accept = ".json,application/json";
	restoreInput.style.display = "none";
	restoreInput.addEventListener("change", async () => {
		const file = restoreInput.files?.[0];
		if (file) {
			try {
				const text = await file.text();
				const res = await importBackup(text);
				await showAlertDialog(element, {
					title: "Backup Restored",
					message: `Restored ${res.importedBooks} books and ${res.importedProgress} progress entries.`,
					variant: "info",
				});
				restoreInput.value = "";
				await refreshList();
			} catch (err) {
				await showAlertDialog(element, {
					title: "Restore Failed",
					message: `Restore failed: ${String(err)}`,
					variant: "error",
				});
			}
		}
	});

	const restoreBtn = doc.createElement("button");
	restoreBtn.className = "rsvp-lib-secondary-btn";
	restoreBtn.type = "button";
	restoreBtn.textContent = "Import JSON";
	restoreBtn.title = "Restore library from JSON backup";
	restoreBtn.addEventListener("click", () => restoreInput.click());

	backupActions.append(backupBtn, restoreBtn, fileInput, restoreInput);

	// Books List Container
	const listHeading = doc.createElement("div");
	listHeading.className = "rsvp-lib-section-title";
	listHeading.textContent = "STORED BOOKS";

	const listContainer = doc.createElement("ul");
	listContainer.className = "rsvp-lib-list";

	element.append(
		header,
		intakeSection,
		backupActions,
		listHeading,
		listContainer,
	);

	async function refreshList(): Promise<void> {
		listContainer.replaceChildren();
		try {
			const books: BookSummary[] = await listBooks();
			if (books.length === 0) {
				const empty = doc.createElement("div");
				empty.className = "rsvp-lib-empty";
				empty.textContent =
					"No books in library. Import an EPUB/PDF or paste a URL above.";
				listContainer.append(empty);
				return;
			}

			for (const book of books) {
				const item = doc.createElement("li");
				item.className = "rsvp-lib-item";

				const info = doc.createElement("div");
				info.className = "rsvp-lib-info";

				const titleRow = doc.createElement("div");
				titleRow.className = "rsvp-lib-title";

				const badge = doc.createElement("span");
				badge.className = "rsvp-lib-badge";
				badge.textContent = book.format;
				titleRow.append(badge, doc.createTextNode(book.title));

				const metaRow = doc.createElement("div");
				metaRow.className = "rsvp-lib-meta";
				const dateStr = new Date(book.lastReadAt).toLocaleDateString();
				metaRow.textContent = `${book.author || "Unknown author"} • ${book.virtualLocations} locs • ${dateStr}`;

				info.append(titleRow, metaRow);

				info.addEventListener("click", async () => {
					const fullBook = await getBook(book.id);
					if (fullBook) {
						options.onSelectBook(fullBook);
						closeDrawer();
					}
				});

				const delBtn = doc.createElement("button");
				delBtn.className = "rsvp-lib-delete";
				delBtn.type = "button";
				delBtn.title = `Delete "${book.title}"`;
				delBtn.setAttribute("aria-label", `Delete ${book.title}`);
				delBtn.append(iconTrash());
				delBtn.addEventListener("click", async (e) => {
					e.stopPropagation();
					const confirmed = await showConfirmDialog(element, {
						title: "Delete Book",
						message: `Delete "${book.title}" from library?`,
						confirmText: "Delete",
						variant: "danger",
					});
					if (confirmed) {
						await deleteBook(book.id);
						await options.onDeleteBook?.(book.id);
						await refreshList();
					}
				});

				item.append(info, delBtn);
				listContainer.append(item);
			}
		} catch {
			const empty = doc.createElement("div");
			empty.className = "rsvp-lib-empty";
			empty.textContent = "Library storage initializing…";
			listContainer.append(empty);
		}
	}

	function openDrawer(): Promise<void> {
		open = true;
		element.classList.add("is-open");
		return refreshList();
	}

	function closeDrawer(): void {
		open = false;
		element.classList.remove("is-open");
	}

	async function toggleDrawer(): Promise<boolean> {
		if (open) {
			closeDrawer();
			return false;
		}
		await openDrawer();
		return true;
	}

	return {
		element,
		open: openDrawer,
		close: closeDrawer,
		toggle: toggleDrawer,
		refresh: refreshList,
		destroy: () => element.remove(),
	};
}
