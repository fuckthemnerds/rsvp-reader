import { buildChunks, findChunkIndexForToken } from "../engine/chunk";
import type { PlayerState } from "../engine/player";
import { tokenizeParagraphs } from "../engine/tokenize";
import type { Chunk, SourceLocator } from "../engine/types";
import type { Chapter, Paragraph } from "../ingest/types";
import { hashDocumentInWorker, ingestInWorker } from "../ingest/worker-client";
import { fetchAndIngestUrl, handleSharedIntake } from "../scraper/index";
import { recordReadingSession } from "../storage/analytics";
import {
	type Annotation,
	deleteAnnotation,
	getAllAnnotationsForBookIncludingDeleted,
	getAppSetting,
	getBook,
	getDbDriver,
	getProgress,
	listBooks,
	type StoredBookRecord,
	saveAnnotation,
	saveBook,
	saveProgress,
} from "../storage/db";
import {
	getInitialSharedIntent,
	handleSharedIntentPayload,
	type SharedFileImportInput,
} from "./shared-intent";

export { getAnnotationsForBook } from "../storage/db";

import type { DocumentBook } from "../ingest/index";

import { fetchDashboardData } from "../storage/dashboard";
import { formatNotesAsMarkdown, saveTextFile } from "../storage/export-notes";
import { migrateLegacyDataToSqlite } from "../storage/migrate-idb";
import {
	type ConflictResolutionChoice,
	checkAndPromptConflicts,
	type PendingConflict,
	type SyncEngine,
	type SyncState,
	syncNotesWithRemote,
	syncRootWithBackend,
} from "../sync/index";
import { showAlertDialog } from "../ui/dialog";
import { createHubView } from "../ui/hub-view";
import { attachKeyboardControls } from "../ui/key-bindings";
import { createNotesPanel, createSidebar } from "../ui/sidebar";
import { attachTouchControls } from "../ui/touch";

export interface BookLoadedPayload {
	bookId: string;
	title: string;
	paragraphs: readonly Paragraph[];
	chapters: readonly Chapter[];
	annotations: Annotation[];
	targetTokenIndex: number;
	wpm: number;
}

export interface BookLoaderContext {
	syncEngine: SyncEngine;
	getWordsPerChunk: () => number;
	getCurrentWpm: () => number;
	getDefaultStartingWpm?: () => number;
	onConflictPrompt?: (
		conflict: PendingConflict,
	) => Promise<ConflictResolutionChoice>;
	onBookLoaded: (payload: BookLoadedPayload) => void;
}

export interface BookLoader {
	loadDocumentBook(
		book: StoredBookRecord | DocumentBook,
		resumeTokenIndex?: number,
	): Promise<void>;
	handleFileImport(file: File): Promise<boolean>;
	handleRawFileImport(input: SharedFileImportInput): Promise<boolean>;
	handleClipUrl(url: string): Promise<boolean>;
}

export function createBookLoader(context: BookLoaderContext): BookLoader {
	async function loadDocumentBook(
		book: StoredBookRecord | DocumentBook,
		resumeTokenIndex?: number,
	): Promise<void> {
		try {
			const existing = await getBook(book.id);
			if (!existing) {
				await saveBook(book);
			}
		} catch (err) {
			console.error("Failed to ensure book is saved in SQLite:", err);
		}

		let allAnnotations = await getAllAnnotationsForBookIncludingDeleted(
			book.id,
		);
		let targetTokenIndex = resumeTokenIndex ?? 0;
		let currentWpm = context.getDefaultStartingWpm
			? context.getDefaultStartingWpm()
			: context.getCurrentWpm();
		const wordsPerChunk = context.getWordsPerChunk();

		const saved = await getProgress(book.id);
		if (resumeTokenIndex === undefined && saved) {
			targetTokenIndex = saved.tokenIndex ?? saved.chunkIndex * wordsPerChunk;
			currentWpm = saved.wpm;
		}

		const syncEngine = context.syncEngine;
		if (syncEngine.isConfigured()) {
			const transport = syncEngine.getTransport();

			// 1. Scan for and resolve any Syncthing conflict files for book.id
			try {
				const baseState: SyncState = {
					bookId: book.id,
					tokenIndex: targetTokenIndex,
					locator: saved?.locator ?? { kind: "cfi", cfi: "" },
					wpm: currentWpm,
					bookmarks: [],
					lastModified: saved?.lastReadAt ?? 0,
					version: 1,
				};

				const conflictResult = await checkAndPromptConflicts(
					book.id,
					baseState,
					allAnnotations,
					transport,
					context.onConflictPrompt,
				);

				if (conflictResult.hasConflict) {
					targetTokenIndex = conflictResult.state.tokenIndex;
					currentWpm = conflictResult.state.wpm;
					allAnnotations = conflictResult.annotations;
					for (const anno of allAnnotations) {
						await saveAnnotation(anno);
					}
					await saveProgress({
						bookId: book.id,
						chunkIndex: 0,
						tokenIndex: targetTokenIndex,
						locator: conflictResult.state.locator,
						wpm: currentWpm,
						lastReadAt: conflictResult.state.lastModified,
					});
				}
			} catch {
				// ignore conflict merge errors
			}

			// 2. Pull remote state
			try {
				const remote = await syncEngine.load(book.id);
				if (remote.ok) {
					const currentSaved = await getProgress(book.id);
					const localLastRead =
						currentSaved?.lastReadAt ?? saved?.lastReadAt ?? 0;
					if (remote.state.lastModified > localLastRead) {
						targetTokenIndex = remote.state.tokenIndex;
						currentWpm = remote.state.wpm;
						const tokens = tokenizeParagraphs(book.paragraphs);
						const tempChunks = buildChunks(tokens, wordsPerChunk);
						const chunkIndex = findChunkIndexForToken(
							tempChunks,
							targetTokenIndex,
						);
						await saveProgress({
							bookId: book.id,
							chunkIndex,
							tokenIndex: targetTokenIndex,
							locator: remote.state.locator,
							wpm: remote.state.wpm,
							lastReadAt: remote.state.lastModified,
						});
					}
				}
			} catch {
				// ignore remote pull errors
			}

			// 3. Sync notes (including soft-deleted tombstones)
			try {
				const { merged } = await syncNotesWithRemote(
					book.id,
					allAnnotations,
					transport,
				);
				allAnnotations = merged;
				for (const anno of merged) {
					await saveAnnotation(anno);
				}
			} catch {
				// ignore notes sync errors
			}
		}

		const bookAnnotations = allAnnotations.filter(
			(a) => a.deletedAt === undefined,
		);

		context.onBookLoaded({
			bookId: book.id,
			title: book.title,
			paragraphs: book.paragraphs,
			chapters: book.chapters ?? [],
			annotations: bookAnnotations,
			targetTokenIndex,
			wpm: currentWpm,
		});
	}

	async function handleRawFileImport(
		input: SharedFileImportInput,
	): Promise<boolean> {
		try {
			const md5Hex = await hashDocumentInWorker(new Uint8Array(input.bytes));

			const res = await ingestInWorker({
				bytes: input.bytes,
				md5Hex,
				mime: input.mime || "application/octet-stream",
				filename: input.filename,
			});

			if (!res.ok) {
				await showAlertDialog({
					title: "Import Error",
					message: `Ingestion failed: ${res.error.kind} ${"reason" in res.error ? res.error.reason : ""}`,
					variant: "error",
				});
				return false;
			}

			await saveBook(res.book);
			await loadDocumentBook(res.book);
			return true;
		} catch (err) {
			await showAlertDialog({
				title: "Import Error",
				message: `Import error: ${String(err)}`,
				variant: "error",
			});
			return false;
		}
	}

	async function handleFileImport(file: File): Promise<boolean> {
		const buffer = await file.arrayBuffer();
		return handleRawFileImport({
			bytes: new Uint8Array(buffer),
			filename: file.name,
			mime: file.type || "application/octet-stream",
		});
	}

	async function handleClipUrl(url: string): Promise<boolean> {
		const res = await fetchAndIngestUrl(url);
		if (res.ok) {
			await saveBook(res.book);
			await loadDocumentBook(res.book);
			return true;
		}
		await showAlertDialog({
			title: "Import Error",
			message: `Failed to clip URL: ${res.error.reason}`,
			variant: "error",
		});
		return false;
	}

	return {
		loadDocumentBook,
		handleFileImport,
		handleRawFileImport,
		handleClipUrl,
	};
}

export async function configureSyncFolder(
	syncEngine: SyncEngine,
	path: string,
): Promise<void> {
	await syncRootWithBackend(path);
	syncEngine.setTransport({ kind: "local", path });
}

export async function initializeSyncFromStorage(
	syncEngine: SyncEngine,
): Promise<void> {
	const syncFolder = await getAppSetting("sync_folder");
	if (syncFolder) {
		await configureSyncFolder(syncEngine, syncFolder);
	} else {
		await syncRootWithBackend("");
	}
}

export async function startupApp(
	syncEngine: SyncEngine,
	loadBook: (book: StoredBookRecord | DocumentBook) => Promise<void>,
	onBeforeLoadBook?: () => Promise<void>,
	options?: {
		readonly onImportRawFile?: (
			input: SharedFileImportInput,
		) => Promise<boolean>;
		readonly onSharedContentLoaded?: () => void;
		readonly onComplete?: () => void;
	},
): Promise<void> {
	try {
		const driver = await getDbDriver();
		await migrateLegacyDataToSqlite(driver);
		await initializeSyncFromStorage(syncEngine);
		await onBeforeLoadBook?.();
		const books = await listBooks();
		const first = books[0];
		if (first) {
			const full = await getBook(first.id);
			if (full) {
				await loadBook(full);
			}
		}
	} catch {
		// Leave library empty on startup failure rather than seeding sample content
	}

	const initialIntent = await getInitialSharedIntent();
	if (initialIntent) {
		const handled = await handleSharedIntentPayload(initialIntent, {
			onBook: async (book) => {
				await saveBook(book);
				await loadBook(book);
			},
			onImportBytes: options?.onImportRawFile ?? (async () => false),
		});
		if (handled) {
			options?.onSharedContentLoaded?.();
			return;
		}
	}

	const shared = await handleSharedIntake();
	if (shared?.ok) {
		await saveBook(shared.book);
		await loadBook(shared.book);
		options?.onSharedContentLoaded?.();
		return;
	}

	options?.onComplete?.();
}

export async function syncBookNotes(
	bookId: string,
	annotations: readonly Annotation[],
	syncEngine: SyncEngine,
): Promise<void> {
	if (!syncEngine.isConfigured()) return;
	try {
		const allAnnos = await getAllAnnotationsForBookIncludingDeleted(bookId);
		await syncNotesWithRemote(
			bookId,
			allAnnos.length > 0 ? allAnnos : annotations,
			syncEngine.getTransport(),
		);
	} catch {
		// ignore background notes sync failures
	}
}

export async function persistReadingProgress(
	bookId: string,
	chunkIndex: number,
	tokenIndex: number,
	locator: SourceLocator,
	wpm: number,
	annotations: Annotation[],
	syncEngine: SyncEngine,
	options?: { syncNotes?: boolean },
): Promise<void> {
	await saveProgress({
		bookId,
		chunkIndex,
		tokenIndex,
		locator,
		wpm,
		lastReadAt: Date.now(),
	}).catch(() => {});

	const syncState: SyncState = {
		bookId,
		tokenIndex,
		locator,
		wpm,
		bookmarks: [],
		lastModified: Date.now(),
		version: 1,
	};
	syncEngine.queueSave(syncState);
	if (options?.syncNotes === true) {
		void syncBookNotes(bookId, annotations, syncEngine);
	}
}

export async function createAndSyncAnnotation(
	bookId: string,
	draft: Omit<Annotation, "id" | "bookId" | "createdAt" | "updatedAt">,
	syncEngine: SyncEngine,
	onRefresh: () => Promise<void>,
): Promise<Annotation> {
	const id = `anno-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
	const fullAnno: Annotation = {
		...draft,
		id,
		bookId,
		createdAt: Date.now(),
		updatedAt: Date.now(),
	};
	await saveAnnotation(fullAnno);
	await onRefresh();
	if (syncEngine.isConfigured()) {
		const annotations = await getAllAnnotationsForBookIncludingDeleted(bookId);
		void syncNotesWithRemote(
			bookId,
			annotations,
			syncEngine.getTransport(),
		).catch((err) => {
			console.error("Failed to sync notes with remote:", err);
		});
	}
	return fullAnno;
}

export async function editAndSyncAnnotation(
	bookId: string,
	anno: Annotation,
	syncEngine: SyncEngine,
	onRefresh: () => Promise<void>,
): Promise<void> {
	await saveAnnotation(anno);
	await onRefresh();
	if (syncEngine.isConfigured()) {
		const annotations = await getAllAnnotationsForBookIncludingDeleted(bookId);
		void syncNotesWithRemote(
			bookId,
			annotations,
			syncEngine.getTransport(),
		).catch(() => {});
	}
}

export async function deleteAndSyncAnnotation(
	bookId: string,
	annoId: string,
	syncEngine: SyncEngine,
	onRefresh: () => Promise<void>,
): Promise<void> {
	await deleteAnnotation(annoId);
	await onRefresh();
	if (syncEngine.isConfigured()) {
		const annotations = await getAllAnnotationsForBookIncludingDeleted(bookId);
		void syncNotesWithRemote(
			bookId,
			annotations,
			syncEngine.getTransport(),
		).catch(() => {});
	}
}

export function exportNotesAsMarkdown(
	title: string,
	annotations: Annotation[],
): void {
	const md = formatNotesAsMarkdown(title, annotations);
	const safeTitle =
		title
			.toLowerCase()
			.replace(/[^a-z0-9_-]+/g, "-")
			.replace(/^-|-$/g, "") || "notes";
	void saveTextFile(`${safeTitle}-notes.md`, md, {
		mimeType: "text/markdown;charset=utf-8",
		filterName: "Markdown",
		extensions: ["md"],
	});
}

export interface SessionTracker {
	start(state: PlayerState, chunk?: Chunk): void;
	end(bookId: string, state: PlayerState, chunk?: Chunk): void;
	isTracking(): boolean;
}

export function createSessionTracker(): SessionTracker {
	let sessionStartTime = 0;
	let sessionStartWordIndex = 0;
	return {
		start(_state: PlayerState, chunk?: Chunk): void {
			sessionStartTime = Date.now();
			sessionStartWordIndex = chunk?.tokens[0]?.index ?? 0;
		},
		end(bookId: string, state: PlayerState, chunk?: Chunk): void {
			if (sessionStartTime > 0) {
				const elapsedSeconds = (Date.now() - sessionStartTime) / 1000;
				const currentTokenIndex =
					chunk?.tokens[0]?.index ?? sessionStartWordIndex;
				const wordsRead = Math.max(
					0,
					currentTokenIndex - sessionStartWordIndex,
				);
				if (elapsedSeconds >= 1 && wordsRead > 0) {
					recordReadingSession(bookId, elapsedSeconds, wordsRead, state.wpm);
				}
				sessionStartTime = 0;
			}
		},
		isTracking(): boolean {
			return sessionStartTime > 0;
		},
	};
}

export function createAppNotesPanel(
	doc: Document,
	options: {
		getAnnotations: () => Annotation[];
		getTitle: () => string;
		getBookId: () => string;
		syncEngine: SyncEngine;
		onRefresh: () => Promise<void>;
		onJump: (anno: Annotation) => void;
		getActiveDraft: () => Omit<
			Annotation,
			"id" | "bookId" | "createdAt" | "updatedAt"
		> | null;
	},
): ReturnType<typeof createNotesPanel> {
	const panel: ReturnType<typeof createNotesPanel> = createNotesPanel(doc, {
		annotations: options.getAnnotations(),
		onJump: options.onJump,
		onAddAnnotation: async (draft) => {
			await createAndSyncAnnotation(
				options.getBookId(),
				draft,
				options.syncEngine,
				options.onRefresh,
			);
		},
		onRequestAddNote: () => {
			const draft = options.getActiveDraft();
			if (draft) panel.openComposer(draft);
		},
		onEdit: (anno) =>
			editAndSyncAnnotation(
				options.getBookId(),
				anno,
				options.syncEngine,
				options.onRefresh,
			),
		onDelete: (anno) =>
			deleteAndSyncAnnotation(
				options.getBookId(),
				anno.id,
				options.syncEngine,
				options.onRefresh,
			),
		onExport: () =>
			exportNotesAsMarkdown(options.getTitle(), options.getAnnotations()),
	});
	return panel;
}

export function createAppSidebar(
	doc: Document,
	options: {
		onOpenLibrary: () => void;
		onOpenContext: () => void;
		onOpenDashboard: () => void;
		onOpenToc?: () => void;
		tocElement?: HTMLElement;
		onSaveSyncFolder: (path: string) => Promise<void> | void;
		getCurrentBookTitle: () => string;
		typographyElement: HTMLElement;
		notesElement: HTMLElement;
	},
): ReturnType<typeof createSidebar> {
	const sidebar: ReturnType<typeof createSidebar> = createSidebar(doc, {
		onOpenLibrary: options.onOpenLibrary,
		onOpenContext: options.onOpenContext,
		onOpenNotes: () =>
			sidebar.showSubpanel("Notes & Highlights", options.notesElement),
		onOpenDisplay: () =>
			sidebar.showSubpanel("Display & Typography", options.typographyElement),
		onOpenDashboard: options.onOpenDashboard,
		...(options.onOpenToc ? { onOpenToc: options.onOpenToc } : {}),
		...(options.tocElement ? { tocContent: options.tocElement } : {}),
		onSaveSyncFolder: options.onSaveSyncFolder,
		getCurrentBookTitle: options.getCurrentBookTitle,
		typographyContent: options.typographyElement,
		notesContent: options.notesElement,
	});
	return sidebar;
}

export function createAppHubView(
	doc: Document,
	options: {
		syncEngine: SyncEngine;
		bookLoader: BookLoader;
		onOpenReader: () => void;
		getActiveBookTitle: () => string;
		onDeleteBook?: (bookId: string) => Promise<void> | void;
	},
): ReturnType<typeof createHubView> {
	return createHubView(doc, {
		fetchData: () => fetchDashboardData(options.syncEngine),
		onSelectBook: async (id) => {
			const b = await getBook(id);
			if (b) {
				await options.bookLoader.loadDocumentBook(b);
				options.onOpenReader();
			}
		},
		...(options.onDeleteBook ? { onDeleteBook: options.onDeleteBook } : {}),
		onImportFile: async (f) => {
			if (await options.bookLoader.handleFileImport(f)) {
				options.onOpenReader();
			}
		},
		onClipUrl: async (u) => {
			if (await options.bookLoader.handleClipUrl(u)) options.onOpenReader();
		},
		onSaveSyncFolder: (path) => configureSyncFolder(options.syncEngine, path),
		onSyncNow: () => options.syncEngine.flush(),
		onOpenReader: options.onOpenReader,
		getActiveBookTitle: options.getActiveBookTitle,
	});
}

export function attachControls(
	stage: HTMLElement,
	options: {
		togglePlay: () => void;
		isPlaying?: () => boolean;
		isReaderActive?: () => boolean;
		stepWpm: (d: -1 | 1) => void;
		next: () => void;
		prev: () => void;
		restartParagraph: () => void;
		stepChunk: (d: -1 | 1) => void;
		togglePauseView: () => void;
		toggleSidebar: () => void;
		onQuickHighlight: () => void;
		onQuickNote: () => void;
		onEscape: () => void;
		onOpenToc?: () => void;
		onOpenSearch?: () => void;
		onSearchNext?: () => void;
		onSearchPrev?: () => void;
		isSearchActive?: () => boolean;
	},
): void {
	attachTouchControls(stage, {
		onTogglePlay: options.togglePlay,
		onLongPressStart: () => {
			if (!options.isPlaying?.()) options.togglePlay();
		},
		onLongPressEnd: () => {
			if (options.isPlaying?.()) options.togglePlay();
		},
		onStepWpm: (delta: number) => options.stepWpm(delta > 0 ? 1 : -1),
		onNextChunk: options.next,
		onPrevChunk: options.prev,
		onRestartParagraph: options.restartParagraph,
	});
	attachKeyboardControls({
		onTogglePlay: options.togglePlay,
		onStepWpm: options.stepWpm,
		onPrev: options.prev,
		onNext: options.next,
		onStepChunk: options.stepChunk,
		onRestartParagraph: options.restartParagraph,
		onTogglePauseView: options.togglePauseView,
		onToggleSidebar: options.toggleSidebar,
		onQuickHighlight: options.onQuickHighlight,
		onQuickNote: options.onQuickNote,
		onEscape: options.onEscape,
		...(options.onOpenToc ? { onOpenToc: options.onOpenToc } : {}),
		...(options.onOpenSearch ? { onOpenSearch: options.onOpenSearch } : {}),
		...(options.onSearchNext ? { onSearchNext: options.onSearchNext } : {}),
		...(options.onSearchPrev ? { onSearchPrev: options.onSearchPrev } : {}),
		...(options.isSearchActive
			? { isSearchActive: options.isSearchActive }
			: {}),
		...(options.isReaderActive
			? { isReaderActive: options.isReaderActive }
			: {}),
	});
}
