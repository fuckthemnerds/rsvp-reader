import './styles/app.css';
import { buildChunks, findChunkIndexForToken } from './engine/chunk';
import { createPlayer, createRealClock } from './engine/player';
import type { Player, PlayerState } from './engine/player';
import { tokenizeParagraphs } from './engine/tokenize';
import type { Chunk, SourceLocator } from './engine/types';
import { HIGHLIGHT_MODES, type HighlightMode } from './engine/types';
import { DEFAULT_WPM, stepWpm } from './engine/wpm';
import { createViewport } from './ui/viewport';
import { createTypographyStudio } from './ui/typography';
import { createPauseView } from './ui/pause-view';
import { createLibraryDrawer } from './ui/library-drawer';
import { createSidebar, createNotesPanel } from './ui/sidebar';
import { createHubView } from './ui/hub-view';
import { createBadgeControls } from './ui/controls';
import { attachTouchControls } from './ui/touch';
import {
  iconMenu,
  iconFullscreen,
  iconFullscreenExit,
  iconSubtract,
  iconAdd,
} from './ui/icons';
import { ingestInWorker } from './ingest/index';
import type { DocumentBook, Paragraph } from './ingest/types';
import { SAMPLE_BOOK } from './data/sample-book';
import { hashDocument } from './utils/md5';
import {
  getBook,
  getProgress,
  saveBook,
  saveProgress,
  getAnnotationsForBook,
  saveAnnotation,
  deleteAnnotation,
  getAppSetting,
  setAppSetting,
  type Annotation,
  type StoredBookRecord,
  listBooks,
} from './storage/db';
import { downloadMarkdownFile, formatNotesAsMarkdown } from './storage/export-notes';
import {
  createSyncEngine,
  findConflictFiles,
  resolveStateConflicts,
  resolveNotesConflicts,
  syncNotesWithRemote,
  type SyncState,
} from './sync/index';
import { checkAndroidShareIntent, fetchAndIngestUrl } from './scraper/index';
import { recordReadingSession } from './storage/analytics';
import { fetchDashboardData } from './storage/dashboard';
import { getSqlDriver } from './storage/driver';
import { migrateLegacyDataToSqlite } from './storage/migrate-idb';

let rawRoot = typeof document !== 'undefined' ? document.querySelector<HTMLDivElement>('#app') : null;
if (!rawRoot && typeof document !== 'undefined') {
  rawRoot = document.createElement('div');
  rawRoot.id = 'app';
  document.body.append(rawRoot);
}
if (rawRoot === null) {
  throw new Error('mount point #app is missing from index.html');
}
const root: HTMLDivElement = rawRoot;

const doc = document;

let currentBookId = SAMPLE_BOOK.id;
let currentBookTitle = SAMPLE_BOOK.title;
let paragraphs: readonly Paragraph[] = SAMPLE_BOOK.paragraphs;

const viewport = createViewport(doc);
const typography = createTypographyStudio(viewport);
export const syncEngine = createSyncEngine();

let wordsPerChunk = 3;
let highlightMode: HighlightMode = 'orp';
let currentWpm = DEFAULT_WPM;
let chunks: readonly Chunk[] = [];
let bookAnnotations: Annotation[] = [];
let player: Player | undefined;
let pauseView: ReturnType<typeof createPauseView> | undefined;
let notesPanel: ReturnType<typeof createNotesPanel> | undefined;
let sidebar: ReturnType<typeof createSidebar> | undefined;

let activeView: 'hub' | 'reader' = 'reader';
let hubView: ReturnType<typeof createHubView> | undefined;
let isRebuilding = false;

function setView(view: 'hub' | 'reader'): void {
  activeView = view;
  root.classList.toggle('view-hub', activeView === 'hub');
  root.classList.toggle('view-reader', activeView === 'reader');
  if (activeView === 'hub') {
    if (player?.getState().playing) {
      player.pause();
    }
    topBar.style.display = 'none';
    stage.style.display = 'none';
    controlsWrapper.style.display = 'none';
    void hubView?.show();
  } else {
    hubView?.hide();
    topBar.style.display = '';
    stage.style.display = '';
    controlsWrapper.style.display = '';
    if (player) {
      render(player.getState());
    }
  }
}

let sessionStartTime = 0;
let sessionStartWordIndex = 0;

const stage = doc.createElement('main');
stage.className = 'stage';
root.append(stage);

viewport.element.classList.add('viewport-host');
stage.append(viewport.element);

// Fullscreen Toggle Helper
function toggleFullscreen(): void {
  if (!doc.fullscreenElement) {
    doc.documentElement.requestFullscreen().catch(() => {});
  } else {
    doc.exitFullscreen().catch(() => {});
  }
}

// ==========================================================================
// Carbon UI Shell Header (.top-bar)
// ==========================================================================
const topBar = doc.createElement('header');
topBar.className = 'top-bar';

const topBarLeft = doc.createElement('div');
topBarLeft.className = 'top-bar-left';

// Left Navigation Sidebar Button (Hamburger)
const menuBtn = doc.createElement('button');
menuBtn.type = 'button';
menuBtn.className = 'rsvp-menu-btn';
menuBtn.title = 'Open Menu / Sidebar (M)';
menuBtn.setAttribute('aria-label', 'Open navigation menu');
menuBtn.append(iconMenu());
menuBtn.addEventListener('click', () => {
  sidebar?.toggle();
});

const brand = doc.createElement('div');
brand.className = 'app-brand';
brand.innerHTML = 'RSVP <span class="app-brand-badge">SPEED</span>';

const divider = doc.createElement('span');
divider.className = 'top-bar-divider';
divider.textContent = '/';

const headerBookTitle = doc.createElement('span');
headerBookTitle.className = 'header-book-title';
headerBookTitle.textContent = currentBookTitle;
headerBookTitle.title = currentBookTitle;

topBarLeft.append(menuBtn, brand, divider, headerBookTitle);

const topBarRight = doc.createElement('div');
topBarRight.className = 'top-bar-right';

// Fullscreen Button
const fullscreenButton = doc.createElement('button');
fullscreenButton.type = 'button';
fullscreenButton.className = 'rsvp-top-btn';
fullscreenButton.title = 'Toggle Fullscreen';
fullscreenButton.setAttribute('aria-label', 'Toggle fullscreen');
fullscreenButton.append(iconFullscreen());
fullscreenButton.addEventListener('click', toggleFullscreen);

doc.addEventListener('fullscreenchange', () => {
  fullscreenButton.innerHTML = '';
  if (doc.fullscreenElement) {
    fullscreenButton.append(iconFullscreenExit());
  } else {
    fullscreenButton.append(iconFullscreen());
  }
});

topBarRight.append(fullscreenButton);
topBar.append(topBarLeft, topBarRight);
root.prepend(topBar);

// ==========================================================================
// Controls HUD (.controls-wrapper)
// ==========================================================================
const controlsWrapper = doc.createElement('div');
controlsWrapper.className = 'controls-wrapper';

const controls = doc.createElement('div');
controls.className = 'controls';

const controlsLeft = doc.createElement('div');
controlsLeft.className = 'controls-left';

// Speed Stepper Group (±10 WPM)
const wpmControlGroup = doc.createElement('div');
wpmControlGroup.className = 'wpm-control-group';

const wpmMinusBtn = doc.createElement('button');
wpmMinusBtn.type = 'button';
wpmMinusBtn.className = 'wpm-step-btn';
wpmMinusBtn.title = 'Decrease speed by 10 WPM (Down Arrow)';
wpmMinusBtn.append(iconSubtract());
wpmMinusBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (player !== undefined) {
    const next = stepWpm(player.getState().wpm, -1);
    currentWpm = next;
    player.setWpm(next);
  }
});

const wpmLabel = doc.createElement('button');
wpmLabel.className = 'wpm-readout';
wpmLabel.type = 'button';
wpmLabel.title = 'Click to type exact WPM (50-1500)';

const wpmPlusBtn = doc.createElement('button');
wpmPlusBtn.type = 'button';
wpmPlusBtn.className = 'wpm-step-btn';
wpmPlusBtn.title = 'Increase speed by 10 WPM (Up Arrow)';
wpmPlusBtn.append(iconAdd());
wpmPlusBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (player !== undefined) {
    const next = stepWpm(player.getState().wpm, 1);
    currentWpm = next;
    player.setWpm(next);
  }
});

wpmControlGroup.append(wpmMinusBtn, wpmLabel, wpmPlusBtn);

// Badge controls (Chunk size numeric input & Highlight mode popover)
const badgeControls = createBadgeControls(doc, {
  initialChunkSize: wordsPerChunk,
  initialHighlightMode: highlightMode,
  onChunkSizeChange: (nextChunkSize) => {
    const currentTokenIndex = chunks[player?.getState().chunkIndex ?? 0]?.startIndex ?? 0;
    wordsPerChunk = nextChunkSize;
    rebuild(currentTokenIndex);
  },
  onHighlightModeChange: (nextMode) => {
    highlightMode = nextMode;
    player?.setHighlightMode(nextMode);
  },
});

controlsLeft.append(wpmControlGroup, badgeControls.element);

// Progress section
const progressSection = doc.createElement('div');
progressSection.className = 'progress-section';

const progressLabel = doc.createElement('div');
progressLabel.className = 'progress';

const progressTrack = doc.createElement('div');
progressTrack.className = 'progress-track';
const progressFill = doc.createElement('div');
progressFill.className = 'progress-fill';
progressTrack.append(progressFill);
progressSection.append(progressLabel, progressTrack);

controls.append(controlsLeft, progressSection);
controlsWrapper.append(controls);
root.append(controlsWrapper);

// ==========================================================================
// Reading Session Analytics
// ==========================================================================
function handleSessionStart(state: PlayerState): void {
  sessionStartTime = Date.now();
  const token = chunks[state.chunkIndex]?.tokens[0];
  sessionStartWordIndex = token?.index ?? 0;
}

function handleSessionEnd(state: PlayerState): void {
  if (sessionStartTime > 0) {
    const elapsedSeconds = (Date.now() - sessionStartTime) / 1000;
    const currentToken = chunks[state.chunkIndex]?.tokens[0];
    const currentTokenIndex = currentToken?.index ?? sessionStartWordIndex;
    const wordsRead = Math.max(0, currentTokenIndex - sessionStartWordIndex);
    if (elapsedSeconds >= 1 && wordsRead > 0) {
      recordReadingSession(currentBookId, elapsedSeconds, wordsRead, state.wpm);
    }
    sessionStartTime = 0;
  }
}

// ==========================================================================
// Render State Machine
// ==========================================================================
function render(state: PlayerState): void {
  doc.body.classList.toggle('is-reading', state.playing);

  if (state.chunk !== undefined) {
    const startTok = state.chunk.startIndex;
    const endTok = state.chunk.tokens[state.chunk.tokens.length - 1]?.index ?? startTok;
    const anno = bookAnnotations.find(
      (a) => a.deletedAt === undefined && a.startToken <= endTok && a.endToken >= startTok,
    );
    viewport.render(state.chunk, state.highlightMode, anno?.color);
  }

  const count = typography.getContextLineCount();
  const index = state.chunkIndex;
  const previousChunks = index > 0 ? chunks.slice(Math.max(0, index - count), index) : [];
  const nextChunks = index >= 0 ? chunks.slice(index + 1, index + 1 + count) : [];
  typography.setContextChunks(previousChunks, nextChunks);

  wpmLabel.textContent = `${state.wpm} WPM`;
  const pct = chunks.length > 0 && index >= 0 ? Math.round(((index + 1) / chunks.length) * 100) : 0;
  progressFill.style.width = `${pct}%`;

  const remainingWords = Math.max(0, chunks.length - (index + 1)) * wordsPerChunk;
  const wpm = state.wpm > 0 ? state.wpm : DEFAULT_WPM;
  const remainingMinutes = remainingWords / wpm;
  let timeLeftStr: string;
  if (remainingMinutes < 1) {
    timeLeftStr = '< 1 min left';
  } else if (remainingMinutes < 60) {
    timeLeftStr = `${Math.ceil(remainingMinutes)} min left`;
  } else {
    timeLeftStr = `${Math.floor(remainingMinutes / 60)}h ${Math.round(remainingMinutes % 60)}m left`;
  }

  progressLabel.textContent =
    state.chunkIndex < 0
      ? '0 / 0'
      : `${pct}% • ${timeLeftStr} (${state.chunkIndex + 1}/${chunks.length})`;

  badgeControls.chunkControl.setWordsPerChunk(wordsPerChunk);
  badgeControls.highlightControl.setMode(state.highlightMode);

  // Progress and sync updates on state change
  if (index >= 0 && state.chunk) {
    const token = state.chunk.tokens[0];
    const locator: SourceLocator = token ? token.locator : { kind: 'cfi' as const, cfi: '' };

    if (!state.playing && !isRebuilding) {
      handleSessionEnd(state);
      void saveProgress({
        bookId: currentBookId,
        chunkIndex: index,
        tokenIndex: token?.index ?? 0,
        locator,
        wpm: state.wpm,
        lastReadAt: Date.now(),
      }).catch(() => {});

      const syncState: SyncState = {
        bookId: currentBookId,
        tokenIndex: token?.index ?? 0,
        locator,
        wpm: state.wpm,
        bookmarks: [],
        lastModified: Date.now(),
        version: 1,
      };
      syncEngine.queueSave(syncState);
      if (syncEngine.isConfigured()) {
        void syncNotesWithRemote(currentBookId, bookAnnotations, syncEngine.getTransport()).catch(() => {});
      }
    } else if (sessionStartTime === 0) {
      handleSessionStart(state);
    }
  }
}

function rebuild(initialTokenIndex: number = 0): void {
  isRebuilding = true;
  try {
    player?.destroy();
    const tokens = tokenizeParagraphs(paragraphs);
    chunks = buildChunks(tokens, wordsPerChunk);
    player = createPlayer({
      chunks,
      clock: createRealClock(),
      wpm: currentWpm,
      highlightMode,
      onFrame: render,
    });
    if (initialTokenIndex > 0) {
      const targetChunkIndex = findChunkIndexForToken(chunks, initialTokenIndex);
      player.seek(targetChunkIndex);
    }
    pauseView?.setPlayer(player);
    pauseView?.setParagraphs(paragraphs);
    pauseView?.setChunks(chunks);
    render(player.getState());
  } finally {
    isRebuilding = false;
  }
}

async function refreshAnnotations(): Promise<void> {
  bookAnnotations = await getAnnotationsForBook(currentBookId);
  pauseView?.setAnnotations(bookAnnotations);
  notesPanel?.update(bookAnnotations);
  if (player) {
    render(player.getState());
  }
}

export async function loadDocumentBook(
  book: StoredBookRecord | DocumentBook,
  resumeTokenIndex?: number,
): Promise<void> {
  try {
    const existing = await getBook(book.id);
    if (!existing) {
      await saveBook(book);
    }
  } catch (err) {
    console.error('Failed to ensure book is saved in SQLite:', err);
  }

  currentBookId = book.id;
  currentBookTitle = book.title;
  headerBookTitle.textContent = book.title;
  headerBookTitle.title = book.title;
  doc.title = `${book.title} — RSVP Reader`;
  paragraphs = book.paragraphs;

  bookAnnotations = await getAnnotationsForBook(book.id);

  let targetTokenIndex = resumeTokenIndex ?? 0;
  const saved = await getProgress(book.id);
  if (resumeTokenIndex === undefined && saved) {
    targetTokenIndex = saved.tokenIndex ?? (saved.chunkIndex * wordsPerChunk);
    currentWpm = saved.wpm;
  }

  if (syncEngine.isConfigured()) {
    const transport = syncEngine.getTransport();

    // 1. Scan for and merge any Syncthing conflict files for book.id
    try {
      const allFiles = transport.listRaw ? await transport.listRaw() : [];
      if (allFiles.length > 0) {
        const { stateConflicts, notesConflicts } = findConflictFiles(allFiles, book.id);
        if (stateConflicts.length > 0) {
          const existingRemote = await syncEngine.load(book.id);
          const baseState = existingRemote.ok
            ? existingRemote.state
            : syncEngine.createInitialState(
                book.id,
                saved?.locator ?? { kind: 'cfi', cfi: '' },
                currentWpm,
              );
          await resolveStateConflicts(book.id, baseState, stateConflicts, transport);
        }
        if (notesConflicts.length > 0) {
          bookAnnotations = await resolveNotesConflicts(
            book.id,
            bookAnnotations,
            notesConflicts,
            transport,
          );
          for (const anno of bookAnnotations) {
            await saveAnnotation(anno);
          }
        }
      }
    } catch {
      // ignore conflict merge errors
    }

    // 2. Pull remote state
    try {
      const remote = await syncEngine.load(book.id);
      if (remote.ok) {
        const localLastRead = saved?.lastReadAt ?? 0;
        if (remote.state.lastModified > localLastRead) {
          targetTokenIndex = remote.state.tokenIndex;
          currentWpm = remote.state.wpm;
          const tokens = tokenizeParagraphs(paragraphs);
          const tempChunks = buildChunks(tokens, wordsPerChunk);
          const chunkIndex = findChunkIndexForToken(tempChunks, targetTokenIndex);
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

    // 3. Sync notes
    try {
      const { merged } = await syncNotesWithRemote(book.id, bookAnnotations, transport);
      bookAnnotations = merged;
      for (const anno of merged) {
        await saveAnnotation(anno);
      }
    } catch {
      // ignore notes sync errors
    }
  }

  pauseView?.setAnnotations(bookAnnotations);
  notesPanel?.update(bookAnnotations);
  rebuild(targetTokenIndex);
}

async function handleFileImport(file: File): Promise<void> {
  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const md5Hex = hashDocument(bytes);

    const res = await ingestInWorker({
      bytes,
      md5Hex,
      mime: file.type || 'application/octet-stream',
      filename: file.name,
    });

    if (!res.ok) {
      alert(`Ingestion failed: ${res.error.kind} ${'reason' in res.error ? res.error.reason : ''}`);
      return;
    }

    await saveBook(res.book);
    await loadDocumentBook(res.book);
  } catch (err) {
    alert(`Import error: ${String(err)}`);
  }
}

// Unified Library Drawer (With Web Clip URL intake)
const libraryDrawer = createLibraryDrawer(doc, {
  onSelectBook: (book) => {
    void loadDocumentBook(book);
    setView('reader');
  },
  onImportFile: handleFileImport,
  onClipUrl: async (url) => {
    const res = await fetchAndIngestUrl(url);
    if (res.ok) {
      await saveBook(res.book);
      await loadDocumentBook(res.book);
      libraryDrawer.close();
      setView('reader');
    } else {
      alert(`Failed to clip URL: ${res.error.reason}`);
    }
  },
});

function cycleHighlightMode(): void {
  const index = HIGHLIGHT_MODES.indexOf(highlightMode);
  const next = HIGHLIGHT_MODES[(index + 1) % HIGHLIGHT_MODES.length];
  if (next === undefined) return;
  highlightMode = next;
  badgeControls.highlightControl.setMode(next);
  player?.setHighlightMode(next);
}

let isEditingWpm = false;

wpmLabel.addEventListener('click', () => {
  if (isEditingWpm) return;
  isEditingWpm = true;

  const current = player?.getState().wpm ?? currentWpm ?? DEFAULT_WPM;
  const input = doc.createElement('input');
  input.type = 'number';
  input.min = '50';
  input.max = '1500';
  input.value = String(current);
  input.className = 'wpm-inline-input';

  let committed = false;

  const finish = (save: boolean) => {
    if (committed) return;
    committed = true;
    let clamped: number | undefined;
    if (save) {
      const parsed = Number.parseInt(input.value, 10);
      if (!Number.isNaN(parsed)) {
        clamped = Math.max(50, Math.min(1500, parsed));
        currentWpm = clamped;
      }
    }
    if (input.parentNode) {
      input.replaceWith(wpmLabel);
    }
    isEditingWpm = false;
    if (clamped !== undefined) {
      player?.setWpm(clamped);
      wpmLabel.textContent = `${clamped} WPM`;
    }
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      finish(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      finish(false);
    }
  });

  input.addEventListener('blur', () => {
    finish(true);
  });

  wpmLabel.replaceWith(input);
  input.focus();
  input.select();
});

// ==========================================================================
// Tap-to-Read Touch & Screen Controls
// ==========================================================================
attachTouchControls(stage, {
  onTogglePlay: () => {
    if (player?.getState().playing) {
      player.pause();
    } else {
      player?.play();
    }
  },
  onStepWpm: (delta) => {
    if (player !== undefined) {
      const step: -1 | 1 = delta > 0 ? 1 : -1;
      const next = stepWpm(player.getState().wpm, step);
      currentWpm = next;
      player.setWpm(next);
    }
  },
  onNextChunk: () => player?.next(),
  onPrevChunk: () => player?.prev(),
  onRestartParagraph: () => player?.restartParagraph(),
});

// ==========================================================================
// Keyboard Controls
// ==========================================================================
window.addEventListener('keydown', (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;

  if (event.key === ' ') {
    event.preventDefault();
    if (event.repeat) return;
    if (!player?.getState().playing) {
      player?.play();
    }
    return;
  }

  switch (event.key) {
    case 'w':
    case 'W':
    case 'k':
    case 'K':
    case 'ArrowUp':
      event.preventDefault();
      if (player !== undefined) {
        const next = stepWpm(player.getState().wpm, 1);
        currentWpm = next;
        player.setWpm(next);
      }
      break;
    case 's':
    case 'S':
    case 'j':
    case 'J':
    case 'ArrowDown':
      event.preventDefault();
      if (player !== undefined) {
        const next = stepWpm(player.getState().wpm, -1);
        currentWpm = next;
        player.setWpm(next);
      }
      break;
    case 'a':
    case 'A':
    case 'h':
    case 'H':
    case 'ArrowLeft':
      event.preventDefault();
      player?.prev();
      break;
    case 'd':
    case 'D':
    case 'l':
    case 'L':
    case 'ArrowRight':
      event.preventDefault();
      player?.next();
      break;
    case '[': {
      const currentTokenIndex = chunks[player?.getState().chunkIndex ?? 0]?.startIndex ?? 0;
      wordsPerChunk = Math.max(1, wordsPerChunk - 1);
      badgeControls.chunkControl.setWordsPerChunk(wordsPerChunk);
      rebuild(currentTokenIndex);
      break;
    }
    case ']': {
      const currentTokenIndex = chunks[player?.getState().chunkIndex ?? 0]?.startIndex ?? 0;
      wordsPerChunk = Math.min(4, wordsPerChunk + 1);
      badgeControls.chunkControl.setWordsPerChunk(wordsPerChunk);
      rebuild(currentTokenIndex);
      break;
    }
    case 'r':
    case 'R':
      player?.restartParagraph();
      break;
    case 'f':
    case 'F':
    case 'v':
    case 'V':
      event.preventDefault();
      pauseView?.toggle();
      break;
    case 'm':
    case 'M':
      event.preventDefault();
      sidebar?.toggle();
      break;
    case 'b':
    case 'B': {
      const state = player?.getState();
      if (state && state.chunk) {
        const startToken = state.chunk.startIndex;
        const endToken = state.chunk.tokens[state.chunk.tokens.length - 1]?.index ?? startToken;
        const locator = state.chunk.tokens[0]?.locator ?? { kind: 'cfi' as const, cfi: '' };
        const id = `anno-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const anno: Annotation = {
          id,
          bookId: currentBookId,
          startToken,
          endToken,
          locator,
          color: 'yellow',
          selectedText: state.chunk.text,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        void saveAnnotation(anno).then(refreshAnnotations);
      }
      break;
    }
    case 'n':
    case 'N': {
      player?.pause();
      const state = player?.getState();
      if (state && state.chunk) {
        const startToken = state.chunk.startIndex;
        const endToken = state.chunk.tokens[state.chunk.tokens.length - 1]?.index ?? startToken;
        const locator = state.chunk.tokens[0]?.locator ?? { kind: 'cfi' as const, cfi: '' };
        sidebar?.open();
        sidebar?.showSubpanel('Notes & Highlights', notesPanel?.element);
        notesPanel?.openComposer({
          startToken,
          endToken,
          locator,
          selectedText: state.chunk.text,
          color: 'yellow',
        });
      }
      break;
    }
    case 'Escape':
      if (badgeControls.highlightControl.isOpen()) {
        badgeControls.highlightControl.close();
      } else if (pauseView?.isOpen()) {
        pauseView.close();
      } else if (sidebar?.isOpen()) {
        if (sidebar.getSubview() !== 'main') {
          sidebar.showMain();
        } else {
          sidebar.close();
        }
      } else if (activeView === 'reader') {
        setView('hub');
      } else if (activeView === 'hub') {
        setView('reader');
      }
      break;
    default:
      break;
  }
});

// Hold-to-read with Space: releasing Space pauses playback
window.addEventListener('keyup', (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;

  if (event.key === ' ') {
    event.preventDefault();
    if (player?.getState().playing) {
      player.pause();
    }
  }
});

// ==========================================================================
// Focus Loss & Visibility Change Guards
// ==========================================================================
const handleFocusLost = () => {
  if (player?.getState().playing) {
    player.pause();
  }
};

window.addEventListener('blur', handleFocusLost);
doc.addEventListener('visibilitychange', () => {
  if (doc.visibilityState !== 'visible') {
    handleFocusLost();
  }
});

window.addEventListener('beforeunload', () => {
  void syncEngine.flush();
});

rebuild();

if (player === undefined) {
  throw new Error('player failed to initialize');
}

pauseView = createPauseView(player, viewport);
pauseView.setParagraphs(paragraphs);
pauseView.setChunks(chunks);
pauseView.setAnnotations(bookAnnotations);
pauseView.setOnAddAnnotation(async (newAnno) => {
  try {
    const id = `anno-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const fullAnno: Annotation = {
      ...newAnno,
      id,
      bookId: currentBookId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await saveAnnotation(fullAnno);
    await refreshAnnotations();
    if (syncEngine.isConfigured()) {
      void syncNotesWithRemote(currentBookId, bookAnnotations, syncEngine.getTransport()).catch((err) => {
        console.error('Failed to sync notes with remote:', err);
      });
    }
  } catch (err) {
    console.error('Failed to save annotation from pause view:', err);
    throw err;
  }
});
pauseView.setOnOpenNoteInSidebar?.((draft) => {
  sidebar?.open();
  sidebar?.showSubpanel('Notes & Highlights', notesPanel?.element);
  notesPanel?.openComposer({
    ...draft,
    color: 'yellow',
  });
});

notesPanel = createNotesPanel(doc, {
  annotations: bookAnnotations,
  onJump: (anno) => {
    setView('reader');
    const targetChunkIndex = findChunkIndexForToken(chunks, anno.startToken);
    player?.seek(targetChunkIndex);
    sidebar?.close();
  },
  onAddAnnotation: async (draft) => {
    try {
      const id = `anno-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const fullAnno: Annotation = {
        ...draft,
        id,
        bookId: currentBookId,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await saveAnnotation(fullAnno);
      await refreshAnnotations();
      if (syncEngine.isConfigured()) {
        void syncNotesWithRemote(currentBookId, bookAnnotations, syncEngine.getTransport()).catch((err) => {
          console.error('Failed to sync notes with remote:', err);
        });
      }
    } catch (err) {
      console.error('Failed to save annotation from composer:', err);
      throw err;
    }
  },
  onRequestAddNote: () => {
    const state = player?.getState();
    if (state && state.chunk) {
      const startToken = state.chunk.startIndex;
      const endToken = state.chunk.tokens[state.chunk.tokens.length - 1]?.index ?? startToken;
      const locator = state.chunk.tokens[0]?.locator ?? { kind: 'cfi' as const, cfi: '' };
      notesPanel?.openComposer({
        startToken,
        endToken,
        locator,
        selectedText: state.chunk.text,
        color: 'yellow',
      });
    }
  },
  onEdit: async (updatedAnno) => {
    await saveAnnotation(updatedAnno);
    await refreshAnnotations();
    if (syncEngine.isConfigured()) {
      void syncNotesWithRemote(currentBookId, bookAnnotations, syncEngine.getTransport()).catch(() => {});
    }
  },
  onDelete: async (anno) => {
    await deleteAnnotation(anno.id);
    await refreshAnnotations();
    if (syncEngine.isConfigured()) {
      void syncNotesWithRemote(currentBookId, bookAnnotations, syncEngine.getTransport()).catch(() => {});
    }
  },
  onExport: () => {
    const md = formatNotesAsMarkdown(currentBookTitle, bookAnnotations);
    const safeTitle =
      currentBookTitle
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-|-$/g, '') || 'notes';
    downloadMarkdownFile(`${safeTitle}-notes.md`, md);
  },
});

sidebar = createSidebar(doc, {
  onOpenLibrary: () => {
    void libraryDrawer.open();
  },
  onOpenContext: () => {
    setView('reader');
    if (player?.getState().playing) {
      player.pause();
    }
    pauseView?.open();
  },
  onOpenNotes: () => {
    sidebar?.showSubpanel('Notes & Highlights', notesPanel?.element);
  },
  onOpenDisplay: () => {
    sidebar?.showSubpanel('Display & Typography', typography.element);
  },
  onOpenDashboard: () => {
    setView('hub');
  },
  onSaveSyncFolder: (path: string) => {
    syncEngine.setTransport({ kind: 'local', path });
  },
  getCurrentBookTitle: () => currentBookTitle,
  typographyContent: typography.element,
  notesContent: notesPanel.element,
});

hubView = createHubView(doc, {
  fetchData: () => fetchDashboardData(syncEngine),
  onSelectBook: async (bookId: string) => {
    const book = await getBook(bookId);
    if (book) {
      await loadDocumentBook(book);
      setView('reader');
    }
  },
  onImportFile: async (file: File) => {
    await handleFileImport(file);
    setView('reader');
  },
  onClipUrl: async (url: string) => {
    const res = await fetchAndIngestUrl(url);
    if (res.ok) {
      await saveBook(res.book);
      await loadDocumentBook(res.book);
      setView('reader');
    } else {
      alert(`Failed to clip URL: ${res.error.reason}`);
    }
  },
  onSaveSyncFolder: (path: string) => {
    syncEngine.setTransport({ kind: 'local', path });
  },
  onSyncNow: async () => {
    await syncEngine.flush();
  },
  onOpenReader: () => {
    setView('reader');
  },
  getActiveBookTitle: () => currentBookTitle,
});

root.append(typography.element);
stage.append(pauseView.element);
root.append(libraryDrawer.element);
root.append(sidebar.element);
root.append(hubView.element);
root.classList.add('view-reader');
void hubView.render().catch(console.error);

export async function initializeSyncFromStorage(): Promise<void> {
  const syncFolder = await getAppSetting('sync_folder');
  if (syncFolder) {
    syncEngine.setTransport({ kind: 'local', path: syncFolder });
  }
}

export function getCurrentWpm(): number {
  return currentWpm;
}

export function getPlayer(): Player | undefined {
  return player;
}

export function getCurrentTokenIndex(): number {
  const state = player?.getState();
  if (state && state.chunk && state.chunk.tokens[0]) {
    return state.chunk.tokens[0].index;
  }
  return 0;
}

// Resume last read book from SQLite or handle Android share intent
void (async () => {
  try {
    const driver = getSqlDriver();
    await migrateLegacyDataToSqlite(driver);
    await initializeSyncFromStorage();
    const existingSample = await getBook(SAMPLE_BOOK.id);
    if (!existingSample) {
      await saveBook(SAMPLE_BOOK);
    }
    const books = await listBooks();
    const first = books[0];
    if (first) {
      const full = await getBook(first.id);
      if (full) {
        await loadDocumentBook(full);
      }
    } else {
      await loadDocumentBook(SAMPLE_BOOK);
    }
  } catch {
    try {
      const existingSample = await getBook(SAMPLE_BOOK.id);
      if (!existingSample) {
        await saveBook(SAMPLE_BOOK);
      }
    } catch {
      // ignore
    }
    await loadDocumentBook(SAMPLE_BOOK);
  }

  // Check Android share intent on launch
  const shared = await checkAndroidShareIntent();
  if (shared && shared.ok) {
    await saveBook(shared.book);
    await loadDocumentBook(shared.book);
  }
})();
