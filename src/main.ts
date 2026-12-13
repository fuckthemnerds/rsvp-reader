// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import "./styles/app.css";
import {
	attachControls,
	type BookLoader,
	configureSyncFolder,
	createAndSyncAnnotation,
	createAppHubView,
	createAppNotesPanel,
	createAppSidebar,
	createBookLoader,
	createSessionTracker,
	getAnnotationsForBook,
	initializeSyncFromStorage as initSync,
	persistReadingProgress,
	startupApp,
	syncBookNotes,
} from "./app/book-loader";
import { registerCloseFlushHandler } from "./app/close-flush";
import {
	handleSharedIntentPayload,
	registerSharedIntentListener,
} from "./app/shared-intent";
import { buildChunks, findChunkIndexForToken } from "./engine/chunk";
import type { Player, PlayerState } from "./engine/player";
import { createPlayer, createRealClock } from "./engine/player";
import { tokenizeParagraphs } from "./engine/tokenize";
import type {
	Chunk,
	HighlightMode,
	SourceLocator,
	Token,
} from "./engine/types";
import { DEFAULT_WPM, stepWpm } from "./engine/wpm";
import type { Chapter, DocumentBook, Paragraph } from "./ingest/types";
import {
	type Annotation,
	getBook,
	listBooks,
	type StoredBookRecord,
	saveBook,
} from "./storage/db";
import {
	loadReaderSettings,
	type ReaderSettings,
	saveReaderSetting,
} from "./storage/settings";
import {
	type ConflictResolutionChoice,
	checkAndPromptConflicts,
	createSyncEngine,
	type PendingConflict,
	type SyncState,
} from "./sync/index";
import { showConflictDialog } from "./ui/conflict-dialog";
import { createControlsBar } from "./ui/controls-bar";
import { createTopBar } from "./ui/header";
import type { createHubView } from "./ui/hub-view";
import { createLibraryDrawer } from "./ui/library-drawer";
import { createPauseView } from "./ui/pause-view";
import { createSearchBar } from "./ui/search-bar";
import type { createSidebar } from "./ui/sidebar";
import { createTocPanel } from "./ui/toc-panel";
import { createTypographyStudio } from "./ui/typography";
import { createViewport } from "./ui/viewport";

const root =
	document.querySelector<HTMLDivElement>("#app") ??
	document.body.appendChild(
		Object.assign(document.createElement("div"), { id: "app" }),
	);

const doc = document;
let currentBookId = "";
let currentBookTitle = "";
let paragraphs: readonly Paragraph[] = [];
let chapters: readonly Chapter[] = [];
let wordsPerChunk = 3;
let highlightMode: HighlightMode = "orp";
let defaultStartingWpm = DEFAULT_WPM;
let currentWpm = DEFAULT_WPM;
let chunks: readonly Chunk[] = [];
let bookAnnotations: Annotation[] = [];
let player: Player | undefined;
let pauseView: ReturnType<typeof createPauseView> | undefined;
let notesPanel: ReturnType<typeof createAppNotesPanel> | undefined;
let sidebar: ReturnType<typeof createSidebar> | undefined;
let activeView: "hub" | "reader" = "hub";
let hubView: ReturnType<typeof createHubView> | undefined;
let isRebuilding = false;
let wasPlaying = false;

interface PendingProgressPayload {
	readonly bookId: string;
	readonly chunkIndex: number;
	readonly tokenIndex: number;
	readonly locator: SourceLocator;
	readonly wpm: number;
}

const tokenCache = new Map<
	string,
	{
		readonly paragraphs: readonly Paragraph[];
		readonly tokens: readonly Token[];
	}
>();

function getCachedTokens(
	bookId: string,
	bookParagraphs: readonly Paragraph[],
): readonly Token[] {
	const cached = tokenCache.get(bookId);
	if (cached && cached.paragraphs === bookParagraphs) {
		return cached.tokens;
	}
	const tokens = tokenizeParagraphs(bookParagraphs);
	tokenCache.clear();
	tokenCache.set(bookId, { paragraphs: bookParagraphs, tokens });
	return tokens;
}

let progressWriteTimer: ReturnType<typeof setTimeout> | null = null;
let pendingProgressPayload: PendingProgressPayload | null = null;
let lastPersistedKey = "";
let progressPersistence: Promise<void> = Promise.resolve();

async function flushPendingProgress(options?: {
	syncNotes?: boolean;
}): Promise<void> {
	if (progressWriteTimer !== null) {
		clearTimeout(progressWriteTimer);
		progressWriteTimer = null;
	}
	const payload = pendingProgressPayload;
	if (!payload) {
		await progressPersistence;
		return;
	}
	pendingProgressPayload = null;
	const key = `${payload.bookId}:${payload.tokenIndex}:${payload.wpm}`;
	const write = progressPersistence
		.catch(() => {})
		.then(async () => {
			await persistReadingProgress(
				payload.bookId,
				payload.chunkIndex,
				payload.tokenIndex,
				payload.locator,
				payload.wpm,
				bookAnnotations,
				syncEngine,
				options,
			);
			lastPersistedKey = key;
		});
	progressPersistence = write.catch(() => {});
	await write;
}

function scheduleProgressWrite(payload: PendingProgressPayload): void {
	const key = `${payload.bookId}:${payload.tokenIndex}:${payload.wpm}`;
	if (key === lastPersistedKey && pendingProgressPayload === null) {
		return;
	}
	pendingProgressPayload = payload;
	if (progressWriteTimer !== null) {
		clearTimeout(progressWriteTimer);
	}
	progressWriteTimer = setTimeout(() => {
		progressWriteTimer = null;
		void flushPendingProgress({ syncNotes: false });
	}, 250);
}

const settingSaveTimers = new Map<
	keyof ReaderSettings,
	{
		timer: ReturnType<typeof setTimeout>;
		value: ReaderSettings[keyof ReaderSettings];
	}
>();

function saveSettingDebounced<K extends keyof ReaderSettings>(
	key: K,
	value: ReaderSettings[K],
	delayMs = 150,
): void {
	const existing = settingSaveTimers.get(key);
	if (existing !== undefined) {
		clearTimeout(existing.timer);
	}
	settingSaveTimers.set(key, {
		value,
		timer: setTimeout(() => {
			settingSaveTimers.delete(key);
			void saveReaderSetting(key, value);
		}, delayMs),
	});
}

async function flushPendingSettings(): Promise<void> {
	const entries = Array.from(settingSaveTimers.entries());
	settingSaveTimers.clear();
	for (const [key, entry] of entries) {
		clearTimeout(entry.timer);
		await saveReaderSetting(
			key,
			entry.value as ReaderSettings[typeof key],
		).catch(() => {});
	}
}

let playbackCheckpointTimer: ReturnType<typeof setInterval> | null = null;

function stopPlaybackCheckpoint(): void {
	if (playbackCheckpointTimer !== null) {
		clearInterval(playbackCheckpointTimer);
		playbackCheckpointTimer = null;
	}
}

function startPlaybackCheckpoint(): void {
	if (playbackCheckpointTimer !== null) return;
	playbackCheckpointTimer = setInterval(() => {
		const state = player?.getState();
		if (!state?.playing || !state.chunk || currentBookId === "") return;
		const tok = state.chunk.tokens[0];
		const loc: SourceLocator = tok
			? tok.locator
			: { kind: "cfi" as const, cfi: "" };
		pendingProgressPayload = {
			bookId: currentBookId,
			chunkIndex: state.chunkIndex,
			tokenIndex: tok?.index ?? 0,
			locator: loc,
			wpm: state.wpm,
		};
		void flushPendingProgress({ syncNotes: false });
	}, 20_000);
}

export const syncEngine = createSyncEngine();
const sessionTracker = createSessionTracker();
const viewport = createViewport(doc);
const typography = createTypographyStudio(viewport, {
	initialDefaultStartingWpm: defaultStartingWpm,
	onDefaultStartingWpmChange: (wpm) => {
		defaultStartingWpm = wpm;
	},
	onSettingChange: (key, value) => {
		if (
			key === "font_weight" ||
			key === "font_size" ||
			key === "letter_spacing" ||
			key === "reticle_offset"
		) {
			saveSettingDebounced(key, value);
		} else {
			void saveReaderSetting(key, value);
		}
	},
});

function setView(view: "hub" | "reader"): void {
	const nextView = view === "reader" && !currentBookId ? "hub" : view;
	activeView = nextView;
	root.classList.toggle("view-hub", activeView === "hub");
	root.classList.toggle("view-reader", activeView === "reader");
	const isHub = activeView === "hub";
	if (isHub && player?.getState().playing) player.pause();
	topBar.element.style.display = isHub ? "none" : "";
	stage.style.display = isHub ? "none" : "";
	controlsBar.element.style.display = isHub ? "none" : "";
	doc.title = isHub
		? "Dashboard — RSVP Reader"
		: currentBookTitle
			? `${currentBookTitle} — RSVP Reader`
			: "RSVP Reader";
	if (isHub) void hubView?.show();
	else {
		hubView?.hide();
		if (player) render(player.getState());
	}
}

const stage = doc.createElement("main");
stage.className = "stage";
viewport.element.classList.add("viewport-host");
stage.append(viewport.element);

const pauseCue = doc.createElement("div");
pauseCue.className = "rsvp-pause-cue";
pauseCue.setAttribute("role", "status");
pauseCue.setAttribute("aria-live", "polite");
const pauseCueSpan = doc.createElement("span");
pauseCueSpan.textContent = "Paused — tap or hold to read";
pauseCue.append(pauseCueSpan);
stage.append(pauseCue);

function openBookSearch(): void {
	if (activeView !== "reader" || currentBookId === "") return;
	if (player?.getState().playing) player.pause();
	searchBar.open();
}

const topBar = createTopBar(doc, {
	initialTitle: currentBookTitle,
	onToggleMenu: () => sidebar?.toggle(),
	onOpenSearch: openBookSearch,
});

function handleStepWpm(delta: -1 | 1): void {
	if (player !== undefined) {
		currentWpm = stepWpm(player.getState().wpm, delta);
		player.setWpm(currentWpm);
		controlsBar.setWpm(currentWpm);
	}
}

function updateChunkSize(size: number): void {
	wordsPerChunk = Math.max(1, Math.min(4, size));
	controlsBar.setWordsPerChunk(wordsPerChunk);
	void saveReaderSetting("chunk_size", wordsPerChunk);
	const currentToken =
		chunks[player?.getState().chunkIndex ?? 0]?.startIndex ?? 0;
	rebuild(currentToken);
}

const controlsBar = createControlsBar(doc, {
	initialWpm: currentWpm,
	initialChunkSize: wordsPerChunk,
	initialHighlightMode: highlightMode,
	onStepWpm: handleStepWpm,
	onSetWpm: (wpm) => {
		currentWpm = wpm;
		player?.setWpm(wpm);
	},
	onChunkSizeChange: updateChunkSize,
	onHighlightModeChange: (nextMode) => {
		highlightMode = nextMode;
		player?.setHighlightMode(nextMode);
		void saveReaderSetting("highlight_mode", nextMode);
	},
	getCurrentWpm: () => player?.getState().wpm ?? currentWpm ?? DEFAULT_WPM,
	onPrevChunk: () => player?.prev(),
	onNextChunk: () => player?.next(),
	onOpenContext: () => {
		if (player?.getState().playing) player.pause();
		pauseView?.toggle();
	},
});

function render(state: PlayerState): void {
	doc.body.classList.toggle("is-reading", state.playing);
	if (state.chunk !== undefined) {
		const s = state.chunk.startIndex;
		const e = state.chunk.tokens[state.chunk.tokens.length - 1]?.index ?? s;
		const anno = bookAnnotations.find(
			(a) => a.deletedAt === undefined && a.startToken <= e && a.endToken >= s,
		);
		viewport.render(state.chunk, state.highlightMode, anno?.color);
	} else {
		viewport.clear();
	}

	const count = typography.getContextLineCount();
	const idx = state.chunkIndex;
	typography.setContextChunks(
		idx > 0 ? chunks.slice(Math.max(0, idx - count), idx) : [],
		idx >= 0 ? chunks.slice(idx + 1, idx + 1 + count) : [],
	);

	const cachedTokens = getCachedTokens(currentBookId, paragraphs);
	const lastChunkTokenIndex =
		state.chunk?.tokens[state.chunk.tokens.length - 1]?.index ?? -1;
	const remainingTokens =
		cachedTokens.length > 0 && lastChunkTokenIndex >= 0
			? Math.max(0, cachedTokens.length - (lastChunkTokenIndex + 1))
			: undefined;

	controlsBar.setWpm(state.wpm);
	controlsBar.updateProgress(
		idx,
		chunks.length,
		wordsPerChunk,
		state.wpm,
		remainingTokens,
	);
	controlsBar.setWordsPerChunk(wordsPerChunk);
	controlsBar.setHighlightMode(state.highlightMode);
	controlsBar.setPlaying(state.playing);

	const isContextOpen =
		Boolean(pauseView?.isOpen()) ||
		doc.querySelector(".rsvp-reader-context")?.classList.contains("is-open") ===
			true;
	pauseCue.style.display = state.playing || isContextOpen ? "none" : "";

	const transitionedToPaused = wasPlaying && !state.playing;
	wasPlaying = state.playing;

	if (idx >= 0 && state.chunk && currentBookId !== "") {
		const tok = state.chunk.tokens[0];
		const loc: SourceLocator = tok
			? tok.locator
			: { kind: "cfi" as const, cfi: "" };
		if (!state.playing && !isRebuilding) {
			stopPlaybackCheckpoint();
			sessionTracker.end(currentBookId, state, state.chunk);
			const payload: PendingProgressPayload = {
				bookId: currentBookId,
				chunkIndex: idx,
				tokenIndex: tok?.index ?? 0,
				locator: loc,
				wpm: state.wpm,
			};
			if (transitionedToPaused) {
				pendingProgressPayload = payload;
				void flushPendingProgress({ syncNotes: true });
			} else {
				scheduleProgressWrite(payload);
			}
		} else if (state.playing) {
			startPlaybackCheckpoint();
			if (!sessionTracker.isTracking()) {
				sessionTracker.start(state, state.chunk);
			}
		}
	}
}

function rebuild(initialTokenIndex = 0): void {
	isRebuilding = true;
	stopPlaybackCheckpoint();
	try {
		player?.destroy();
		viewport.element.dataset.chunkWords = String(wordsPerChunk);
		chunks = buildChunks(
			getCachedTokens(currentBookId, paragraphs),
			wordsPerChunk,
		);
		player = createPlayer({
			chunks,
			clock: createRealClock(),
			wpm: currentWpm,
			highlightMode,
			onFrame: render,
		});
		if (initialTokenIndex > 0)
			player.seek(findChunkIndexForToken(chunks, initialTokenIndex));
		pauseView?.setPlayer(player);
		pauseView?.setDocument(paragraphs, chunks);
		render(player.getState());
	} finally {
		isRebuilding = false;
	}
}

async function refreshAnnotations(): Promise<void> {
	bookAnnotations = await getAnnotationsForBook(currentBookId);
	pauseView?.setAnnotations(bookAnnotations);
	notesPanel?.update(bookAnnotations);
	if (player) render(player.getState());
}

const addAnnotation = (
	draft: Omit<Annotation, "id" | "bookId" | "createdAt" | "updatedAt">,
) =>
	createAndSyncAnnotation(currentBookId, draft, syncEngine, refreshAnnotations);

function getActiveDraft() {
	const state = player?.getState();
	if (!state?.chunk) return null;
	const startToken = state.chunk.startIndex;
	const endToken =
		state.chunk.tokens[state.chunk.tokens.length - 1]?.index ?? startToken;
	const locator = state.chunk.tokens[0]?.locator ?? {
		kind: "cfi" as const,
		cfi: "",
	};
	return {
		startToken,
		endToken,
		locator,
		selectedText: state.chunk.text,
		color: "yellow" as const,
	};
}

let activeConflictPrompter:
	| ((conflict: PendingConflict) => Promise<ConflictResolutionChoice>)
	| null = null;
export const setConflictPrompter = (
	prompter:
		| ((conflict: PendingConflict) => Promise<ConflictResolutionChoice>)
		| null,
): void => {
	activeConflictPrompter = prompter;
};

const bookLoader: BookLoader = createBookLoader({
	syncEngine,
	getWordsPerChunk: () => wordsPerChunk,
	getCurrentWpm: () => currentWpm,
	getDefaultStartingWpm: () => defaultStartingWpm,
	onConflictPrompt: async (conflict: PendingConflict) => {
		if (activeConflictPrompter) {
			return activeConflictPrompter(conflict);
		}

		return showConflictDialog(doc, {
			bookTitle: currentBookTitle || "Current Book",
			bookMd5: conflict.bookMd5,
			conflictFilename:
				conflict.stateConflicts[0] ?? conflict.notesConflicts[0],
			local: {
				tokenIndex: conflict.localState.tokenIndex,
				totalTokens: getCachedTokens(currentBookId, paragraphs).length,
				lastModified: conflict.localState.lastModified,
				annotationCount: conflict.localAnnotations.length,
				wpm: conflict.localState.wpm,
			},
			remote: {
				tokenIndex:
					conflict.remoteConflictState?.tokenIndex ??
					conflict.localState.tokenIndex,
				totalTokens: getCachedTokens(currentBookId, paragraphs).length,
				lastModified: conflict.remoteConflictState?.lastModified ?? Date.now(),
				annotationCount: conflict.remoteConflictAnnotations?.length ?? 0,
				wpm: conflict.remoteConflictState?.wpm ?? conflict.localState.wpm,
			},
		});
	},
	onBookLoaded: (loaded) => {
		void flushPendingProgress({ syncNotes: false });
		lastPersistedKey = "";
		wasPlaying = false;
		currentBookId = loaded.bookId;
		currentBookTitle = loaded.title;
		topBar.setTitle(loaded.title);
		if (activeView === "reader") {
			doc.title = `${loaded.title} — RSVP Reader`;
		}
		paragraphs = loaded.paragraphs;
		chapters = loaded.chapters;
		bookAnnotations = loaded.annotations;
		currentWpm = loaded.wpm;
		controlsBar.setWpm(loaded.wpm);
		pauseView?.setAnnotations(bookAnnotations);
		notesPanel?.update(bookAnnotations);
		rebuild(loaded.targetTokenIndex);
		searchBar.close();
		searchBar.setTokens(getCachedTokens(currentBookId, paragraphs));
		tocPanel.update({
			chapters,
			paragraphs,
			tokens: getCachedTokens(currentBookId, paragraphs),
			currentTokenIndex: loaded.targetTokenIndex,
		});
		if (activeView === "hub") {
			void hubView?.render().catch(() => {});
		}
	},
});

export const loadDocumentBook = (
	book: StoredBookRecord | DocumentBook,
	resumeTokenIndex?: number,
): Promise<void> => bookLoader.loadDocumentBook(book, resumeTokenIndex);

export const getCurrentBookId = (): string => currentBookId;
export const getActiveView = (): "hub" | "reader" => activeView;

function clearActiveBook(): void {
	stopPlaybackCheckpoint();
	if (progressWriteTimer !== null) {
		clearTimeout(progressWriteTimer);
		progressWriteTimer = null;
	}
	pendingProgressPayload = null;
	lastPersistedKey = "";
	wasPlaying = false;
	currentBookId = "";
	currentBookTitle = "";
	paragraphs = [];
	chapters = [];
	bookAnnotations = [];
	chunks = [];
	topBar.setTitle("");
	pauseView?.close();
	pauseView?.setAnnotations([]);
	notesPanel?.update([]);
	rebuild(0);
	searchBar.close();
	searchBar.setTokens([]);
	tocPanel.update({
		chapters: [],
		paragraphs: [],
		tokens: [],
		currentTokenIndex: 0,
	});
	setView("hub");
}

export async function handleBookDeleted(deletedBookId: string): Promise<void> {
	tokenCache.delete(deletedBookId);
	if (deletedBookId === currentBookId) {
		if (player?.getState().playing) {
			player.pause();
		}
		const remaining = await listBooks();
		const firstRemaining = remaining[0];
		if (firstRemaining) {
			const nextBook = await getBook(firstRemaining.id);
			if (nextBook) {
				await loadDocumentBook(nextBook);
			} else {
				clearActiveBook();
			}
		} else {
			clearActiveBook();
		}
	}
	void hubView?.render().catch(() => {});
}

const libraryDrawer = createLibraryDrawer(doc, {
	onSelectBook: (book) => {
		void loadDocumentBook(book);
		setView("reader");
	},
	onDeleteBook: handleBookDeleted,
	onImportFile: async (file) => {
		await bookLoader.handleFileImport(file);
	},
	onClipUrl: async (url) => {
		if (await bookLoader.handleClipUrl(url)) {
			libraryDrawer.close();
			setView("reader");
		}
	},
});

const searchBar = createSearchBar(doc, {
	getCurrentTokenIndex: () => getCurrentTokenIndex(),
	onJump: (tokenIndex) => {
		setView("reader");
		player?.seek(findChunkIndexForToken(chunks, tokenIndex));
	},
	onMatchChange: (match) => {
		pauseView?.setSearchMatch?.(match);
	},
});

const tocPanel = createTocPanel(doc, {
	onJump: (tokenIndex) => {
		setView("reader");
		player?.seek(findChunkIndexForToken(chunks, tokenIndex));
		sidebar?.close();
	},
});

attachControls(stage, {
	onOpenToc: () => {
		if (activeView !== "reader" || currentBookId === "") return;
		if (player?.getState().playing) player.pause();
		tocPanel.setCurrentTokenIndex(getCurrentTokenIndex());
		sidebar?.open();
		sidebar?.showSubpanel("Table of Contents", tocPanel.element);
		tocPanel.focusFilter();
	},
	onOpenSearch: openBookSearch,
	isSearchActive: () => searchBar.isOpen(),
	onSearchNext: () => {
		searchBar.next();
	},
	onSearchPrev: () => {
		searchBar.prev();
	},
	togglePlay: () =>
		player?.getState().playing ? player.pause() : player?.play(),
	isPlaying: () => Boolean(player?.getState().playing),
	isReaderActive: () => activeView === "reader" && currentBookId !== "",
	stepWpm: (d) => handleStepWpm(d > 0 ? 1 : -1),
	next: () => player?.next(),
	prev: () => player?.prev(),
	restartParagraph: () => player?.restartParagraph(),
	stepChunk: (d) => updateChunkSize(wordsPerChunk + d),
	togglePauseView: () => pauseView?.toggle(),
	toggleSidebar: () => sidebar?.toggle(),
	onQuickHighlight: () => {
		const d = getActiveDraft();
		if (d) void addAnnotation(d);
	},
	onQuickNote: () => {
		player?.pause();
		const d = getActiveDraft();
		if (d) {
			sidebar?.open();
			sidebar?.showSubpanel("Notes & Highlights", notesPanel?.element);
			notesPanel?.openComposer(d);
		}
	},
	onEscape: () => {
		if (searchBar.isOpen()) searchBar.close();
		else if (controlsBar.isHighlightMenuOpen())
			controlsBar.closeHighlightMenu();
		else if (pauseView?.isOpen()) pauseView.close();
		else if (sidebar?.isOpen()) {
			if (sidebar.getSubview() !== "main") sidebar.showMain();
			else sidebar.close();
		} else if (activeView === "reader") setView("hub");
		else if (activeView === "hub" && currentBookId !== "") setView("reader");
	},
});

const onBlur = () => {
	if (player?.getState().playing) player.pause();
};
window.addEventListener("blur", onBlur);
doc.addEventListener("visibilitychange", () => {
	if (doc.visibilityState !== "visible") onBlur();
});
window.addEventListener("beforeunload", () => {
	stopPlaybackCheckpoint();
	void flushPendingSettings();
	void flushPendingProgress({ syncNotes: false });
	void syncEngine.flush();
});

void registerCloseFlushHandler(async () => {
	stopPlaybackCheckpoint();
	await flushPendingSettings();
	await flushPendingProgress({ syncNotes: false });
	await syncEngine.flush();
	if (currentBookId) {
		await syncBookNotes(currentBookId, bookAnnotations, syncEngine);
	}
});

rebuild();
if (player === undefined) throw new Error("player failed to initialize");

pauseView = createPauseView(player, viewport);
pauseView.setDocument(paragraphs, chunks);
pauseView.setAnnotations(bookAnnotations);
pauseView.setOnAddAnnotation(addAnnotation);
pauseView.setOnAutoModeChange?.((enabled) => {
	void saveReaderSetting("show_on_pause", enabled);
});
pauseView.setOnOpenNoteInSidebar?.((d) => {
	sidebar?.open();
	sidebar?.showSubpanel("Notes & Highlights", notesPanel?.element);
	notesPanel?.openComposer({ ...d, color: "yellow" });
});

notesPanel = createAppNotesPanel(doc, {
	getAnnotations: () => bookAnnotations,
	getTitle: () => currentBookTitle,
	getBookId: () => currentBookId,
	syncEngine,
	onRefresh: refreshAnnotations,
	onJump: (a) => {
		setView("reader");
		player?.seek(findChunkIndexForToken(chunks, a.startToken));
		sidebar?.close();
	},
	getActiveDraft,
});

sidebar = createAppSidebar(doc, {
	onOpenLibrary: () => void libraryDrawer.open(),
	onOpenContext: () => {
		setView("reader");
		if (player?.getState().playing) player.pause();
		pauseView?.open();
	},
	onOpenDashboard: () => setView("hub"),
	tocElement: tocPanel.element,
	onOpenToc: () => tocPanel.setCurrentTokenIndex(getCurrentTokenIndex()),
	onSaveSyncFolder: (path) => configureSyncFolder(syncEngine, path),
	getCurrentBookTitle: () => currentBookTitle,
	typographyElement: typography.element,
	notesElement: notesPanel.element,
});

hubView = createAppHubView(doc, {
	syncEngine,
	bookLoader,
	onOpenReader: () => setView("reader"),
	getActiveBookTitle: () => currentBookTitle,
	onDeleteBook: handleBookDeleted,
});

root.append(
	topBar.element,
	stage,
	controlsBar.element,
	typography.element,
	libraryDrawer.element,
	sidebar.element,
	hubView.element,
);
stage.append(pauseView.element, searchBar.element);
setView("hub");

export const initializeSyncFromStorage = (): Promise<void> =>
	initSync(syncEngine);
export const getCurrentWpm = (): number => currentWpm;
export const getPlayer = (): Player | undefined => player;
export const getCurrentTokenIndex = (): number =>
	player?.getState()?.chunk?.tokens[0]?.index ?? 0;

export const checkAndPromptActiveConflicts = async (): Promise<boolean> => {
	if (!currentBookId || !syncEngine.isConfigured()) return false;
	const currentState: SyncState = {
		bookId: currentBookId,
		tokenIndex: getCurrentTokenIndex(),
		locator: { kind: "cfi", cfi: "" },
		wpm: currentWpm,
		bookmarks: [],
		lastModified: Date.now(),
		version: 1,
	};
	const res = await checkAndPromptConflicts(
		currentBookId,
		currentState,
		bookAnnotations,
		syncEngine.getTransport(),
		async (conflict) => {
			return showConflictDialog(doc, {
				bookTitle: currentBookTitle || "Current Book",
				bookMd5: conflict.bookMd5,
				conflictFilename:
					conflict.stateConflicts[0] ?? conflict.notesConflicts[0],
				local: {
					tokenIndex: conflict.localState.tokenIndex,
					lastModified: conflict.localState.lastModified,
					annotationCount: conflict.localAnnotations.length,
					wpm: conflict.localState.wpm,
				},
				remote: {
					tokenIndex: conflict.remoteConflictState?.tokenIndex ?? 0,
					lastModified:
						conflict.remoteConflictState?.lastModified ?? Date.now(),
					annotationCount: conflict.remoteConflictAnnotations?.length ?? 0,
					wpm: conflict.remoteConflictState?.wpm,
				},
			});
		},
	);
	if (res.hasConflict) {
		bookAnnotations = res.annotations;
		pauseView?.setAnnotations(bookAnnotations);
		notesPanel?.update(bookAnnotations);
		if (player) {
			player.seek(findChunkIndexForToken(chunks, res.state.tokenIndex));
			render(player.getState());
		}
	}
	return res.hasConflict;
};

async function restoreReaderSettings(): Promise<void> {
	try {
		const settings = await loadReaderSettings();
		defaultStartingWpm = settings.default_starting_wpm;
		wordsPerChunk = settings.chunk_size;
		highlightMode = settings.highlight_mode;
		typography.applySettings(settings);
		controlsBar.setWordsPerChunk(wordsPerChunk);
		controlsBar.setHighlightMode(highlightMode);
		pauseView?.setAutoMode(settings.show_on_pause, { silent: true });
		if (!player?.getState().playing) {
			currentWpm = defaultStartingWpm;
			controlsBar.setWpm(currentWpm);
		}
		rebuild(getCurrentTokenIndex());
	} catch {
		// Fall back to compile-time defaults if DB is unavailable
	}
}

void registerSharedIntentListener(async (payload) => {
	const ok = await handleSharedIntentPayload(payload, {
		onBook: async (book) => {
			await saveBook(book);
			await loadDocumentBook(book);
		},
		onImportBytes: bookLoader.handleRawFileImport,
	});
	if (ok) {
		setView("reader");
	}
});

void startupApp(syncEngine, loadDocumentBook, restoreReaderSettings, {
	onImportRawFile: bookLoader.handleRawFileImport,
	onSharedContentLoaded: () => setView("reader"),
	onComplete: () => {
		if (activeView === "hub") {
			void hubView?.render().catch(console.error);
		}
	},
});
