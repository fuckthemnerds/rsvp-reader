/**
 * Dashboard View component according to IBM Carbon v11.
 *
 * Provides a dedicated, full-screen home view separating reading management
 * from the active RSVP speed reader canvas:
 * - Brand badge, title, sync status indicator, "Continue Reading" button
 * - KPI Summary Grid: Reading time, words read, average WPM, peak WPM
 * - Library & Progress: Intake bar (file import, URL clip), book cards with progress & actions
 * - Reading Velocity & Recent Sessions history list
 * - Sync & Storage Health monitoring with manual sync trigger
 */

import {
	type DashboardData,
	formatDuration,
	formatPercent,
	formatSpeed,
	formatWords,
} from "../storage/dashboard";
import { deleteBook, getAppSetting, setAppSetting } from "../storage/db";
import { createBrandElement } from "./brand";
import { showConfirmDialog } from "./dialog";
import { iconLink, iconTrash, iconUpload } from "./icons";
import { pickSyncDirectory } from "./sidebar";

export interface HubViewOptions {
	readonly fetchData: () => Promise<DashboardData>;
	readonly onSelectBook: (bookId: string) => Promise<void>;
	readonly onDeleteBook?: (bookId: string) => Promise<void> | void;
	readonly onImportFile: (file: File) => Promise<void>;
	readonly onClipUrl?: (url: string) => Promise<void>;
	readonly onSyncNow?: () => Promise<void>;
	readonly onSaveSyncFolder?: (path: string) => Promise<void> | void;
	readonly onBrowseSyncFolder?: () => Promise<string | null>;
	readonly onOpenReader: () => void;
	readonly getActiveBookTitle: () => string;
}

export interface HubViewHandle {
	readonly element: HTMLElement;
	render(): Promise<void>;
	show(): Promise<void>;
	hide(): void;
	isVisible(): boolean;
	destroy(): void;
}

function formatBytes(bytes: number | null): string {
	if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) return "Unknown";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(timestamp: number): string {
	if (!timestamp || timestamp <= 0) return "Never";
	const d = new Date(timestamp);
	return d.toLocaleDateString(undefined, {
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});
}

function appendMetaRows(
	parent: HTMLElement,
	doc: Document,
	rows: ReadonlyArray<readonly [label: string, value: string]>,
): void {
	const nodes = rows.map(([label, value]) => {
		const row = doc.createElement("div");
		const strong = doc.createElement("strong");
		strong.textContent = `${label}:`;
		row.append(strong, doc.createTextNode(` ${value}`));
		return row;
	});
	parent.replaceChildren(...nodes);
}

function renderSkeleton(
	container: HTMLElement,
	doc: Document,
	activeTitle?: string,
	onOpenReader?: () => void,
): void {
	const header = doc.createElement("header");
	header.className = "rsvp-hub-header";

	const headerBrandCol = doc.createElement("div");
	headerBrandCol.className = "rsvp-hub-header-brand";

	const brand = createBrandElement(doc);

	const title = doc.createElement("h1");
	title.className = "rsvp-hub-title";
	title.textContent = "Dashboard";

	const syncStatusPill = doc.createElement("span");
	syncStatusPill.className = "rsvp-hub-sync-pill status-idle";
	syncStatusPill.textContent = "LOCAL • IDLE";

	headerBrandCol.append(brand, title, syncStatusPill);

	const headerActions = doc.createElement("div");
	headerActions.className = "rsvp-hub-header-actions";

	const continueBtn = doc.createElement("button");
	continueBtn.type = "button";
	continueBtn.className =
		"rsvp-hub-btn rsvp-hub-btn-primary rsvp-hub-continue-btn";
	continueBtn.textContent = activeTitle
		? `Continue Reading: ${activeTitle}`
		: "Continue Reading";
	if (onOpenReader) {
		continueBtn.addEventListener("click", () => {
			onOpenReader();
		});
	}

	headerActions.append(continueBtn);
	header.append(headerBrandCol, headerActions);

	const kpiGrid = doc.createElement("section");
	kpiGrid.className = "rsvp-hub-kpis";
	kpiGrid.setAttribute("aria-label", "Reading Key Performance Indicators");

	const defaultKpis = [
		{ label: "Total Reading Time", value: "—" },
		{ label: "Total Words Read", value: "—" },
		{ label: "Average Speed", value: "—" },
		{ label: "Peak Speed", value: "—" },
	];

	for (const k of defaultKpis) {
		const card = doc.createElement("div");
		card.className = "rsvp-hub-card rsvp-hub-kpi-card";
		const label = doc.createElement("div");
		label.className = "rsvp-hub-kpi-label";
		label.textContent = k.label;
		const val = doc.createElement("div");
		val.className = "rsvp-hub-kpi-value";
		val.textContent = k.value;
		card.append(label, val);
		kpiGrid.append(card);
	}

	container.append(header, kpiGrid);
}

export function createHubView(
	doc: Document,
	options: HubViewOptions,
): HubViewHandle {
	let visible = false;
	let isRendering = false;
	let pendingRender = false;

	const element = doc.createElement("div");
	element.className = "rsvp-hub-view";
	element.setAttribute("aria-label", "Dashboard");

	// Internal scrollable container
	const container = doc.createElement("div");
	container.className = "rsvp-hub-container";
	element.append(container);

	// Initialize initial rendered skeleton so container is never blank
	renderSkeleton(
		container,
		doc,
		options.getActiveBookTitle?.(),
		options.onOpenReader,
	);

	async function render(): Promise<void> {
		if (isRendering) {
			pendingRender = true;
			return;
		}
		isRendering = true;

		try {
			const data = await options.fetchData();
			container.replaceChildren();

			// ======================================================================
			// 1. Header
			// ======================================================================
			const header = doc.createElement("header");
			header.className = "rsvp-hub-header";

			const headerBrandCol = doc.createElement("div");
			headerBrandCol.className = "rsvp-hub-header-brand";

			const brand = createBrandElement(doc);

			const title = doc.createElement("h1");
			title.className = "rsvp-hub-title";
			title.textContent = "Dashboard";

			const syncStatusPill = doc.createElement("span");
			syncStatusPill.className = `rsvp-hub-sync-pill status-${data.sync.status}`;
			syncStatusPill.textContent = `${data.sync.transportKind.toUpperCase()} • ${data.sync.status.toUpperCase()}`;

			headerBrandCol.append(brand, title, syncStatusPill);

			const headerActions = doc.createElement("div");
			headerActions.className = "rsvp-hub-header-actions";

			const continueBtn = doc.createElement("button");
			continueBtn.type = "button";
			continueBtn.className =
				"rsvp-hub-btn rsvp-hub-btn-primary rsvp-hub-continue-btn";
			const activeTitle = options.getActiveBookTitle();
			continueBtn.textContent = activeTitle
				? `Continue Reading: ${activeTitle}`
				: "Continue Reading";
			continueBtn.addEventListener("click", () => {
				options.onOpenReader();
			});

			headerActions.append(continueBtn);
			header.append(headerBrandCol, headerActions);
			container.append(header);

			// ======================================================================
			// 2. KPI Summary Grid
			// ======================================================================
			const kpiGrid = doc.createElement("section");
			kpiGrid.className = "rsvp-hub-kpis";
			kpiGrid.setAttribute("aria-label", "Reading Key Performance Indicators");

			const kpis = [
				{
					label: "Total Reading Time",
					value: formatDuration(data.stats.totalSeconds),
					sub: `${data.stats.sessionCount} sessions`,
				},
				{
					label: "Total Words Read",
					value: formatWords(data.stats.totalWords),
					sub: `${data.books.length} books in library`,
				},
				{
					label: "Average Speed",
					value: formatSpeed(data.stats.averageWpm),
					sub: "Across all completed sessions",
				},
				{
					label: "Peak Speed",
					value: formatSpeed(data.peakWpm),
					sub: "Fastest recorded speed",
				},
			];

			for (const kpi of kpis) {
				const card = doc.createElement("div");
				card.className = "rsvp-hub-card rsvp-hub-kpi-card";

				const kpiLabel = doc.createElement("div");
				kpiLabel.className = "rsvp-hub-kpi-label";
				kpiLabel.textContent = kpi.label;

				const kpiValue = doc.createElement("div");
				kpiValue.className = "rsvp-hub-kpi-value";
				kpiValue.textContent = kpi.value;

				const kpiSub = doc.createElement("div");
				kpiSub.className = "rsvp-hub-kpi-sub";
				kpiSub.textContent = kpi.sub;

				card.append(kpiLabel, kpiValue, kpiSub);
				kpiGrid.append(card);
			}

			container.append(kpiGrid);

			// ======================================================================
			// 3. Library & Progress Section
			// ======================================================================
			const libSection = doc.createElement("section");
			libSection.className = "rsvp-hub-section rsvp-hub-library";

			const libHeaderRow = doc.createElement("div");
			libHeaderRow.className = "rsvp-hub-section-header";

			const libTitle = doc.createElement("h2");
			libTitle.textContent = "Library & Progress";

			libHeaderRow.append(libTitle);

			// Intake Bar
			const intakeBar = doc.createElement("div");
			intakeBar.className = "rsvp-hub-intake";

			const fileInput = doc.createElement("input");
			fileInput.type = "file";
			fileInput.className = "rsvp-hub-file-input";
			fileInput.accept =
				".epub,.pdf,.txt,application/epub+zip,application/pdf,text/plain";
			fileInput.style.display = "none";
			fileInput.addEventListener("change", async () => {
				const file = fileInput.files?.[0];
				if (file) {
					await options.onImportFile(file);
					fileInput.value = "";
					await render();
				}
			});

			const importBtn = doc.createElement("button");
			importBtn.type = "button";
			importBtn.className = "rsvp-hub-btn rsvp-hub-import-btn";
			importBtn.append(iconUpload(), doc.createTextNode(" Import Book"));
			importBtn.addEventListener("click", () => fileInput.click());

			const clipGroup = doc.createElement("div");
			clipGroup.className = "rsvp-hub-clip-group";

			const urlInput = doc.createElement("input");
			urlInput.type = "url";
			urlInput.className = "rsvp-hub-url-input";
			urlInput.placeholder = "Paste URL to clip & read…";
			urlInput.setAttribute("aria-label", "Article URL to clip");

			const clipBtn = doc.createElement("button");
			clipBtn.type = "button";
			clipBtn.className = "rsvp-hub-btn rsvp-hub-clip-btn";
			clipBtn.append(iconLink(), doc.createTextNode(" Clip"));

			const handleClip = async () => {
				const url = urlInput.value.trim();
				if (url && options.onClipUrl) {
					clipBtn.disabled = true;
					clipBtn.textContent = "Clipping…";
					try {
						await options.onClipUrl(url);
						urlInput.value = "";
						await render();
					} finally {
						clipBtn.disabled = false;
						clipBtn.replaceChildren(iconLink(), doc.createTextNode(" Clip"));
					}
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

			clipGroup.append(urlInput, clipBtn);
			intakeBar.append(fileInput, importBtn, clipGroup);

			libSection.append(libHeaderRow, intakeBar);

			// Books Grid
			const booksGrid = doc.createElement("div");
			booksGrid.className = "rsvp-hub-books-grid";

			if (data.books.length === 0) {
				const emptyState = doc.createElement("div");
				emptyState.className = "rsvp-hub-empty-state";
				emptyState.textContent =
					"No books in library yet. Import an EPUB, PDF, or text file above.";
				booksGrid.append(emptyState);
			} else {
				for (const book of data.books) {
					const card = doc.createElement("div");
					card.className = "rsvp-hub-book-card";
					card.dataset.bookId = book.bookId;

					const bookInfo = doc.createElement("div");
					bookInfo.className = "rsvp-hub-book-info";

					const bookTitle = doc.createElement("h3");
					bookTitle.className = "rsvp-hub-book-title";
					bookTitle.textContent = book.title;
					bookTitle.title = book.title;

					const bookAuthor = doc.createElement("div");
					bookAuthor.className = "rsvp-hub-book-author";
					bookAuthor.textContent = book.author || "Unknown Author";

					bookInfo.append(bookTitle, bookAuthor);

					// Progress bar
					const progressGroup = doc.createElement("div");
					progressGroup.className = "rsvp-hub-book-progress-group";

					const track = doc.createElement("div");
					track.className = "rsvp-hub-book-progress-track";

					const fill = doc.createElement("div");
					fill.className = "rsvp-hub-book-progress-fill";
					fill.style.width = `${Math.min(100, Math.max(0, book.percentComplete))}%`;
					track.append(fill);

					const progressMeta = doc.createElement("div");
					progressMeta.className = "rsvp-hub-book-meta";

					const pctSpan = doc.createElement("span");
					pctSpan.className = "rsvp-hub-book-pct";
					pctSpan.textContent = formatPercent(book.percentComplete);

					const lastReadSpan = doc.createElement("span");
					lastReadSpan.className = "rsvp-hub-book-last-read";
					lastReadSpan.textContent = `Last read: ${formatDate(book.lastReadAt)}`;

					progressMeta.append(pctSpan, lastReadSpan);
					progressGroup.append(track, progressMeta);

					// Actions
					const actions = doc.createElement("div");
					actions.className = "rsvp-hub-book-actions";

					const readBtn = doc.createElement("button");
					readBtn.type = "button";
					readBtn.className = "rsvp-hub-btn rsvp-hub-btn-read";
					readBtn.textContent = "Read";
					readBtn.addEventListener("click", async () => {
						await options.onSelectBook(book.bookId);
						options.onOpenReader();
					});

					const delBtn = doc.createElement("button");
					delBtn.type = "button";
					delBtn.className = "rsvp-hub-btn-icon rsvp-hub-btn-delete";
					delBtn.title = `Delete ${book.title}`;
					delBtn.setAttribute("aria-label", `Delete ${book.title}`);
					delBtn.append(iconTrash());
					delBtn.addEventListener("click", async () => {
						const confirmed = await showConfirmDialog(container, {
							title: "Remove Book",
							message: `Remove "${book.title}" from your library?`,
							confirmText: "Remove",
							variant: "danger",
						});
						if (confirmed) {
							await deleteBook(book.bookId);
							await options.onDeleteBook?.(book.bookId);
							await render();
						}
					});

					actions.append(readBtn, delBtn);
					card.append(bookInfo, progressGroup, actions);
					booksGrid.append(card);
				}
			}

			libSection.append(booksGrid);
			container.append(libSection);

			// ======================================================================
			// 4. Reading Velocity & Recent Sessions Section
			// ======================================================================
			const sessionsSection = doc.createElement("section");
			sessionsSection.className = "rsvp-hub-section rsvp-hub-sessions";

			const sessionsHeader = doc.createElement("div");
			sessionsHeader.className = "rsvp-hub-section-header";

			const sessionsTitle = doc.createElement("h2");
			sessionsTitle.textContent = "Recent Reading Sessions";

			sessionsHeader.append(sessionsTitle);
			sessionsSection.append(sessionsHeader);

			if (data.stats.sessions.length === 0) {
				const emptySessions = doc.createElement("div");
				emptySessions.className = "rsvp-hub-empty-state";
				emptySessions.textContent =
					"No reading sessions recorded yet. Start reading to track velocity!";
				sessionsSection.append(emptySessions);
			} else {
				const table = doc.createElement("table");
				table.className = "rsvp-hub-sessions-table";

				const caption = doc.createElement("caption");
				caption.className = "visually-hidden";
				caption.textContent = "Recent Reading Sessions";

				const thead = doc.createElement("thead");
				const headerRow = doc.createElement("tr");
				for (const colLabel of ["Date & Time", "Duration", "Words", "Speed"]) {
					const th = doc.createElement("th");
					th.scope = "col";
					th.textContent = colLabel;
					headerRow.append(th);
				}
				thead.append(headerRow);
				table.append(caption, thead);

				const tbody = doc.createElement("tbody");
				const recentSessions = data.stats.sessions.toReversed().slice(0, 10);

				for (const session of recentSessions) {
					const tr = doc.createElement("tr");
					const dateCell = doc.createElement("td");
					dateCell.textContent = formatDate(session.startedAt);

					const durCell = doc.createElement("td");
					durCell.textContent = formatDuration(session.durationSeconds);

					const wordsCell = doc.createElement("td");
					wordsCell.textContent = formatWords(session.wordsRead);

					const speedCell = doc.createElement("td");
					speedCell.textContent = formatSpeed(session.wpm);

					tr.append(dateCell, durCell, wordsCell, speedCell);
					tbody.append(tr);
				}

				table.append(tbody);
				sessionsSection.append(table);
			}

			container.append(sessionsSection);

			// ======================================================================
			// 5. Sync & Storage Health Section
			// ======================================================================
			const healthSection = doc.createElement("section");
			healthSection.className = "rsvp-hub-section rsvp-hub-health";

			const healthHeader = doc.createElement("div");
			healthHeader.className = "rsvp-hub-section-header";

			const healthTitle = doc.createElement("h2");
			healthTitle.textContent = "Sync & Storage Health";

			healthHeader.append(healthTitle);

			const healthGrid = doc.createElement("div");
			healthGrid.className = "rsvp-hub-health-grid";

			// Sync Card
			const syncCard = doc.createElement("div");
			syncCard.className = "rsvp-hub-card rsvp-hub-sync-card";

			const syncCardTitle = doc.createElement("h3");
			syncCardTitle.textContent = "Sync Engine";

			const syncMeta = doc.createElement("div");
			syncMeta.className = "rsvp-hub-health-meta";

			const transportRow = doc.createElement("div");
			const transportLabel = doc.createElement("strong");
			transportLabel.textContent = "Transport:";
			const transportBadge = doc.createElement("span");
			transportBadge.className = "rsvp-hub-badge";
			transportBadge.textContent = data.sync.transportKind.toUpperCase();
			transportRow.append(transportLabel, doc.createTextNode(" "), transportBadge);

			const statusRow = doc.createElement("div");
			const statusLabel = doc.createElement("strong");
			statusLabel.textContent = "Status:";
			const statusSpan = doc.createElement("span");
			statusSpan.classList.add(
				"rsvp-hub-status-text",
				`status-${data.sync.status}`,
			);
			statusSpan.textContent = data.sync.status;
			statusRow.append(statusLabel, doc.createTextNode(" "), statusSpan);

			syncMeta.append(transportRow, statusRow);
			if (data.sync.errorSummary) {
				const errDiv = doc.createElement("div");
				errDiv.className = "rsvp-hub-error-text";
				errDiv.textContent = data.sync.errorSummary;
				syncMeta.append(errDiv);
			}

			const syncBtn = doc.createElement("button");
			syncBtn.type = "button";
			syncBtn.className = "rsvp-hub-btn rsvp-hub-sync-btn";
			syncBtn.textContent = "Sync Now";
			syncBtn.addEventListener("click", async () => {
				if (options.onSyncNow) {
					syncBtn.disabled = true;
					syncBtn.textContent = "Syncing…";
					try {
						await options.onSyncNow();
						await render();
					} finally {
						syncBtn.disabled = false;
						syncBtn.textContent = "Sync Now";
					}
				}
			});

			// Sync Folder Configuration
			const syncFolderSection = doc.createElement("div");
			syncFolderSection.className = "rsvp-hub-sync-folder-section";
			syncFolderSection.style.marginTop = "0.75rem";
			syncFolderSection.style.marginBottom = "0.75rem";

			const folderLabel = doc.createElement("label");
			folderLabel.className = "rsvp-hub-sync-folder-label";
			folderLabel.textContent = "Sync Folder";
			folderLabel.style.display = "block";
			folderLabel.style.fontSize = "0.75rem";
			folderLabel.style.fontWeight = "600";
			folderLabel.style.color = "var(--cds-text-secondary, #8d8d8d)";
			folderLabel.style.marginBottom = "0.25rem";

			const folderRow = doc.createElement("div");
			folderRow.className = "rsvp-hub-sync-folder-row";

			const folderInput = doc.createElement("input");
			folderInput.type = "text";
			folderInput.className = "rsvp-hub-input rsvp-sync-folder-input";
			folderInput.placeholder = "Syncthing directory path...";
			folderInput.setAttribute("aria-label", "Sync Folder Path");
			folderInput.style.flex = "1";
			folderInput.style.minWidth = "0";
			folderInput.style.background = "var(--cds-field, #262626)";
			folderInput.style.color = "var(--cds-text-primary, #f4f4f4)";

			const folderBrowseBtn = doc.createElement("button");
			folderBrowseBtn.type = "button";
			folderBrowseBtn.className = "rsvp-hub-btn rsvp-sync-folder-browse-btn";
			folderBrowseBtn.textContent = "Browse";
			folderBrowseBtn.setAttribute("aria-label", "Browse sync directory");
			folderBrowseBtn.title = "Browse sync directory";

			const folderSaveBtn = doc.createElement("button");
			folderSaveBtn.type = "button";
			folderSaveBtn.className = "rsvp-hub-btn rsvp-sync-folder-save-btn";
			folderSaveBtn.textContent = "Save";
			folderSaveBtn.setAttribute("aria-label", "Save sync folder");
			folderSaveBtn.title = "Save sync folder";

			const folderLockBtn = doc.createElement("button");
			folderLockBtn.type = "button";
			folderLockBtn.className = "rsvp-hub-btn rsvp-sync-folder-lock-btn";
			folderLockBtn.setAttribute("aria-label", "Lock sync folder");
			folderLockBtn.title = "Lock sync folder";
			folderLockBtn.textContent = "🔓";

			let isFolderLocked = false;
			const updateLockState = () => {
				folderInput.disabled = isFolderLocked;
				folderBrowseBtn.disabled = isFolderLocked;
				folderSaveBtn.disabled = isFolderLocked;
				if (isFolderLocked) {
					folderLockBtn.setAttribute("aria-label", "Unlock sync folder");
					folderLockBtn.title = "Unlock sync folder";
					folderLockBtn.textContent = "🔒";
					folderLockBtn.classList.add("is-locked");
				} else {
					folderLockBtn.setAttribute("aria-label", "Lock sync folder");
					folderLockBtn.title = "Lock sync folder";
					folderLockBtn.textContent = "🔓";
					folderLockBtn.classList.remove("is-locked");
				}
			};

			void getAppSetting("sync_folder_locked").then((stored) => {
				isFolderLocked = stored === "true";
				updateLockState();
			});

			void getAppSetting("sync_folder").then((stored) => {
				if (stored) folderInput.value = stored;
			});

			folderBrowseBtn.addEventListener("click", async () => {
				if (isFolderLocked) return;
				const selected = options.onBrowseSyncFolder
					? await options.onBrowseSyncFolder()
					: await pickSyncDirectory(doc);
				if (selected) {
					folderInput.value = selected;
					await setAppSetting("sync_folder", selected);
					await options.onSaveSyncFolder?.(selected);
					void render();
				}
			});

			folderSaveBtn.addEventListener("click", async () => {
				if (isFolderLocked) return;
				const val = folderInput.value.trim();
				folderSaveBtn.disabled = true;
				folderSaveBtn.textContent = "Saving…";
				try {
					await setAppSetting("sync_folder", val);
					await options.onSaveSyncFolder?.(val);
					folderSaveBtn.textContent = "Saved!";
					setTimeout(() => {
						folderSaveBtn.disabled = isFolderLocked;
						folderSaveBtn.textContent = "Save";
						void render();
					}, 800);
				} catch {
					folderSaveBtn.disabled = isFolderLocked;
					folderSaveBtn.textContent = "Save";
				}
			});

			folderLockBtn.addEventListener("click", () => {
				if (!isFolderLocked) {
					showConfirmDialog(container, {
						title: "Lock Syncthing Folder?",
						message:
							"Locking the Syncthing folder prevents accidental changes to your sync path. You can unlock it at any time.",
						confirmText: "Lock Folder",
						confirmVariant: "primary",
						onConfirm: async () => {
							isFolderLocked = true;
							updateLockState();
							await setAppSetting("sync_folder_locked", "true");
						},
					});
				} else {
					showConfirmDialog(container, {
						title: "Unlock Syncthing Folder?",
						message:
							"Are you sure you want to unlock the sync folder? This will allow editing or changing the synchronization directory.",
						confirmText: "Unlock Folder",
						confirmVariant: "primary",
						onConfirm: async () => {
							isFolderLocked = false;
							updateLockState();
							await setAppSetting("sync_folder_locked", "false");
						},
					});
				}
			});

			folderRow.append(
				folderInput,
				folderBrowseBtn,
				folderSaveBtn,
				folderLockBtn,
			);
			syncFolderSection.append(folderLabel, folderRow);

			syncCard.append(syncCardTitle, syncMeta, syncFolderSection, syncBtn);

			// Storage Card
			const storageCard = doc.createElement("div");
			storageCard.className = "rsvp-hub-card rsvp-hub-storage-card";

			const storageCardTitle = doc.createElement("h3");
			storageCardTitle.textContent = "Local Storage Health";

			const storageMeta = doc.createElement("div");
			storageMeta.className = "rsvp-hub-health-meta";
			const quotaSuffix = data.storage.quotaBytes
				? ` / ${formatBytes(data.storage.quotaBytes)}`
				: "";
			appendMetaRows(storageMeta, doc, [
				[
					"Analytics Sessions",
					`${data.storage.sessionCount} / ${data.storage.maxSessions}`,
				],
				["Stored Books", `${data.storage.bookCount} stored books`],
				[
					"Storage Usage",
					`${formatBytes(data.storage.usageBytes)}${quotaSuffix}`,
				],
			]);

			storageCard.append(storageCardTitle, storageMeta);

			// Platform & Graphics Engine Card
			const platformCard = doc.createElement("div");
			platformCard.className = "rsvp-hub-card rsvp-hub-platform-card";

			const platformCardTitle = doc.createElement("h3");
			platformCardTitle.textContent = "Graphics & Display Engine";

			const platformMeta = doc.createElement("div");
			platformMeta.className = "rsvp-hub-health-meta";

			if (data.platform) {
				const osLabel =
					data.platform.os.charAt(0).toUpperCase() + data.platform.os.slice(1);
				const displayLabel = data.platform.wayland_active
					? "Wayland (Native)"
					: "X11 / Fallback";
				const gpuLabel = data.platform.nvidia_detected
					? "NVIDIA Proprietary"
					: "AMD / Intel / Standard";
				const dmabufLabel = data.platform.dmabuf_disabled
					? "Disabled (Fallback)"
					: "Enabled (Hardware Accel)";
				const syncLabel = data.platform.explicit_sync_disabled
					? "Disabled (__NV Guard)"
					: "Standard";

				appendMetaRows(platformMeta, doc, [
					["Operating System", osLabel],
					["Display Protocol", displayLabel],
					["GPU Driver", gpuLabel],
					["DMABUF Hardware Accel", dmabufLabel],
					["Explicit Sync", syncLabel],
				]);
			} else {
				appendMetaRows(platformMeta, doc, [
					["Operating System", "Native / Standard Platform"],
					["Display Protocol", "WebKit / Tauri Engine"],
					["Telemetry", "Standalone or Diagnostics Inactive"],
				]);
			}

			platformCard.append(platformCardTitle, platformMeta);

			healthGrid.append(syncCard, storageCard, platformCard);
			healthSection.append(healthHeader, healthGrid);
			container.append(healthSection);
		} catch (err) {
			console.error("Failed to render Dashboard:", err);
			container.replaceChildren();
			renderSkeleton(
				container,
				doc,
				options.getActiveBookTitle?.(),
				options.onOpenReader,
			);

			const errorCard = doc.createElement("div");
			errorCard.className = "rsvp-hub-card rsvp-hub-error-card";
			errorCard.setAttribute("role", "alert");

			const errorTitle = doc.createElement("h3");
			errorTitle.textContent = "Unable to load Dashboard data";

			const errorMsg = doc.createElement("p");
			errorMsg.className = "rsvp-hub-error-text";
			errorMsg.textContent =
				err instanceof Error ? err.message : String(err);

			const retryBtn = doc.createElement("button");
			retryBtn.type = "button";
			retryBtn.className = "rsvp-hub-btn rsvp-hub-btn-primary rsvp-hub-retry-btn";
			retryBtn.textContent = "Retry";
			retryBtn.addEventListener("click", () => {
				void render();
			});

			errorCard.append(errorTitle, errorMsg, retryBtn);
			container.append(errorCard);
		} finally {
			isRendering = false;
			if (pendingRender) {
				pendingRender = false;
				void render();
			}
		}
	}

	return {
		get element() {
			return element;
		},
		render,
		async show() {
			visible = true;
			element.classList.add("is-active");
			await render();
		},
		hide() {
			visible = false;
			element.classList.remove("is-active");
		},
		isVisible() {
			return visible;
		},
		destroy() {
			element.remove();
		},
	};
}
