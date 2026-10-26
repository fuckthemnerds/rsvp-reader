import './styles/app.css';
import { buildChunks } from './engine/chunk';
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
import { createSidebar } from './ui/sidebar';
import { createHubView } from './ui/hub-view';
import { attachTouchControls } from './ui/touch';
import {
  iconMenu,
  iconFullscreen,
  iconFullscreenExit,
  iconSubtract,
  iconAdd,
  iconDashboard,
} from './ui/icons';
import { ingestInWorker } from './ingest/index';
import type { DocumentBook } from './ingest/types';
import { hashDocument } from './utils/md5';
import {
  getBook,
  getProgress,
  saveBook,
  saveProgress,
  type StoredBookRecord,
  listBooks,
} from './storage/db';
import { createSyncEngine, type SyncState } from './sync/index';
import { checkAndroidShareIntent, fetchAndIngestUrl } from './scraper/index';
import { recordReadingSession } from './storage/analytics';
import { fetchDashboardData } from './storage/dashboard';

const rawRoot = document.querySelector<HTMLDivElement>('#app');
if (rawRoot === null) {
  throw new Error('mount point #app is missing from index.html');
}
const root: HTMLDivElement = rawRoot;

const doc = document;

const SAMPLE_PARAGRAPHS: readonly string[] = [
  'The quick brown fox jumps over the lazy dog near the river bank.',
  'RSVP reading holds one word at a fixed point so the eyes never move across the line.',
  'The brain can absorb words far faster than the eyes can travel across a page.',
  'Pacing punctuation gives the mind a micro pause at every clause and sentence boundary.',
  'Speed reading works when the text arrives at the retina in a steady rhythmic stream.',
];

let currentBookId = 'sample-book';
let currentBookTitle = 'Sample Text';
let paragraphs: readonly { text: string; locator: SourceLocator }[] = SAMPLE_PARAGRAPHS.map(
  (text, index) => ({
    text,
    locator: { kind: 'cfi', cfi: `epubcfi(/6/${(index + 1) * 4})` },
  }),
);

const viewport = createViewport(doc);
const typography = createTypographyStudio(viewport);
const syncEngine = createSyncEngine();

let wordsPerChunk = 3;
let highlightMode: HighlightMode = 'orp';
let currentWpm = DEFAULT_WPM;
let chunks: readonly Chunk[] = [];
let player: Player | undefined;
let pauseView: ReturnType<typeof createPauseView> | undefined;
let sidebar: ReturnType<typeof createSidebar> | undefined;

let activeView: 'hub' | 'reader' = 'reader';
let hubView: ReturnType<typeof createHubView> | undefined;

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

// Return to Hub View Button
const hubBtn = doc.createElement('button');
hubBtn.type = 'button';
hubBtn.className = 'rsvp-top-btn rsvp-top-hub-btn';
hubBtn.title = 'Reading Hub & Dashboard (H)';
hubBtn.setAttribute('aria-label', 'Reading Hub & Dashboard');
hubBtn.append(iconDashboard(), doc.createTextNode(' Hub'));
hubBtn.addEventListener('click', () => {
  setView(activeView === 'hub' ? 'reader' : 'hub');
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

topBarLeft.append(menuBtn, hubBtn, brand, divider, headerBookTitle);

const topBarRight = doc.createElement('div');
topBarRight.className = 'top-bar-right';

// Fullscreen Button
const fullscreenButton = doc.createElement('button');
fullscreenButton.type = 'button';
fullscreenButton.className = 'rsvp-top-btn';
fullscreenButton.title = 'Toggle Fullscreen';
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

// Badge controls (Chunk size & Highlight mode)
const badgeGroup = doc.createElement('div');
badgeGroup.className = 'badge-group';

const chunkPill = doc.createElement('button');
chunkPill.type = 'button';
chunkPill.className = 'rsvp-pill-badge';
chunkPill.textContent = `${wordsPerChunk}w`;
chunkPill.title = 'Chunk size: click to cycle 1-7 words (or [ / ])';
chunkPill.addEventListener('click', () => {
  wordsPerChunk = wordsPerChunk >= 7 ? 1 : wordsPerChunk + 1;
  chunkPill.textContent = `${wordsPerChunk}w`;
  rebuild(player?.getState().chunkIndex ?? 0);
});

const modePill = doc.createElement('button');
modePill.type = 'button';
modePill.className = 'rsvp-pill-badge';
modePill.textContent = highlightMode.toUpperCase();
modePill.title = 'Highlight mode: click to cycle (or H)';
modePill.addEventListener('click', () => {
  cycleHighlightMode();
  modePill.textContent = highlightMode.toUpperCase();
});

badgeGroup.append(chunkPill, modePill);
controlsLeft.append(wpmControlGroup, badgeGroup);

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
  sessionStartWordIndex = state.chunkIndex >= 0 ? state.chunkIndex : 0;
}

function handleSessionEnd(state: PlayerState): void {
  if (sessionStartTime > 0) {
    const elapsedSeconds = (Date.now() - sessionStartTime) / 1000;
    const wordsRead = Math.max(0, (state.chunkIndex - sessionStartWordIndex) * wordsPerChunk);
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

  if (state.chunk !== undefined) viewport.render(state.chunk, state.highlightMode);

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

  chunkPill.textContent = `${wordsPerChunk}w`;
  modePill.textContent = state.highlightMode.toUpperCase();

  // Progress and sync updates on state change
  if (index >= 0 && state.chunk) {
    const token = state.chunk.tokens[0];
    const locator: SourceLocator = token ? token.locator : { kind: 'cfi' as const, cfi: '' };

    if (!state.playing) {
      handleSessionEnd(state);
      void saveProgress({
        bookId: currentBookId,
        chunkIndex: index,
        tokenIndex: token?.index ?? 0,
        locator,
        wpm: state.wpm,
        lastReadAt: Date.now(),
      });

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
    } else if (sessionStartTime === 0) {
      handleSessionStart(state);
    }
  }
}

function rebuild(initialChunkIndex: number = 0): void {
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
  if (initialChunkIndex > 0) {
    player.seek(initialChunkIndex);
  }
  pauseView?.setPlayer(player);
  pauseView?.setParagraphs(paragraphs);
  pauseView?.setChunks(chunks);
  render(player.getState());
}

export async function loadDocumentBook(
  book: StoredBookRecord | DocumentBook,
  resumeChunkIndex?: number,
): Promise<void> {
  currentBookId = book.id;
  currentBookTitle = book.title;
  headerBookTitle.textContent = book.title;
  headerBookTitle.title = book.title;
  doc.title = `${book.title} — RSVP Reader`;
  paragraphs = book.paragraphs;

  let targetChunkIndex = resumeChunkIndex ?? 0;
  if (resumeChunkIndex === undefined) {
    const saved = await getProgress(book.id);
    if (saved) {
      targetChunkIndex = saved.chunkIndex;
      currentWpm = saved.wpm;
    }
  }

  rebuild(targetChunkIndex);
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
  },
  onImportFile: handleFileImport,
  onClipUrl: async (url) => {
    const res = await fetchAndIngestUrl(url);
    if (res.ok) {
      await saveBook(res.book);
      await loadDocumentBook(res.book);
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
    if (player?.getState().playing) {
      player.pause();
    } else {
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
      player?.prev();
      break;
    case 's':
    case 'S':
    case 'j':
    case 'J':
    case 'ArrowDown':
      event.preventDefault();
      player?.next();
      break;
    case 'a':
    case 'A':
    case 'ArrowLeft':
      event.preventDefault();
      if (player !== undefined) {
        const next = stepWpm(player.getState().wpm, -1);
        currentWpm = next;
        player.setWpm(next);
      }
      break;
    case 'h':
    case 'H':
      event.preventDefault();
      if (activeView === 'hub') {
        setView('reader');
      } else if (!player?.getState().playing) {
        setView('hub');
      } else if (player !== undefined) {
        const next = stepWpm(player.getState().wpm, -1);
        currentWpm = next;
        player.setWpm(next);
      }
      break;
    case 'd':
    case 'D':
    case 'l':
    case 'L':
    case 'ArrowRight':
      event.preventDefault();
      if (player !== undefined) {
        const next = stepWpm(player.getState().wpm, 1);
        currentWpm = next;
        player.setWpm(next);
      }
      break;
    case '[':
      wordsPerChunk = Math.max(1, wordsPerChunk - 1);
      rebuild(player?.getState().chunkIndex ?? 0);
      break;
    case ']':
      wordsPerChunk = Math.min(7, wordsPerChunk + 1);
      rebuild(player?.getState().chunkIndex ?? 0);
      break;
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
    case 'Escape':
      if (sidebar?.isOpen()) {
        sidebar.close();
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

sidebar = createSidebar(doc, {
  onOpenLibrary: () => {
    void libraryDrawer.open();
  },
  onOpenContext: () => {
    pauseView?.open();
  },
  onOpenDisplay: () => {
    typography.open();
  },
  onOpenDashboard: () => {
    setView('hub');
  },
  getCurrentBookTitle: () => currentBookTitle,
});

hubView = createHubView(doc, {
  fetchData: () => fetchDashboardData(syncEngine),
  onSelectBook: async (bookId: string) => {
    const book = await getBook(bookId);
    if (book) {
      await loadDocumentBook(book);
    }
  },
  onImportFile: handleFileImport,
  onClipUrl: async (url: string) => {
    const res = await fetchAndIngestUrl(url);
    if (res.ok) {
      await saveBook(res.book);
      await loadDocumentBook(res.book);
    } else {
      alert(`Failed to clip URL: ${res.error.reason}`);
    }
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
root.append(pauseView.element);
root.append(libraryDrawer.element);
root.append(sidebar.element);
root.append(hubView.element);
root.classList.add('view-reader');

// Resume last read book from IndexedDB or handle Android share intent
void (async () => {
  try {
    const books = await listBooks();
    const first = books[0];
    if (first) {
      const full = await getBook(first.id);
      if (full) {
        await loadDocumentBook(full);
      }
    }
  } catch {
    // fallback to sample paragraphs
  }

  // Check Android share intent on launch
  const shared = await checkAndroidShareIntent();
  if (shared && shared.ok) {
    await saveBook(shared.book);
    await loadDocumentBook(shared.book);
  }
})();
