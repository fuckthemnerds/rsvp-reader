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
import { attachTouchControls } from './ui/touch';
import { createFflateEpubLoader, ingest } from './ingest/index';
import type { DocumentBook } from './ingest/types';
import { hashDocument } from './utils/md5';
import { getBook, getProgress, listBooks, saveBook, saveProgress, type StoredBookRecord } from './storage/db';
import { createSyncEngine, type SyncState } from './sync/index';
import { checkAndroidShareIntent, fetchAndIngestUrl } from './scraper/index';
import { recordReadingSession } from './storage/analytics';

const root = document.querySelector<HTMLDivElement>('#app');
if (root === null) {
  throw new Error('mount point #app is missing from index.html');
}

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

let sessionStartTime = 0;
let sessionStartWordIndex = 0;

const stage = doc.createElement('div');
stage.className = 'stage';
root.append(stage);

const bookTitleLabel = doc.createElement('div');
bookTitleLabel.className = 'book-title';
bookTitleLabel.textContent = currentBookTitle;

const wpmLabel = doc.createElement('button');
wpmLabel.className = 'wpm-readout';
wpmLabel.type = 'button';
const progressLabel = doc.createElement('div');
progressLabel.className = 'progress';
const playButton = doc.createElement('button');
playButton.className = 'play-toggle';
playButton.type = 'button';

const controls = doc.createElement('div');
controls.className = 'controls';
controls.append(bookTitleLabel, wpmLabel, progressLabel, playButton);
root.append(controls);

const topBar = doc.createElement('div');
topBar.className = 'top-bar';

const libraryBtn = doc.createElement('button');
libraryBtn.type = 'button';
libraryBtn.className = 'rsvp-top-btn';
libraryBtn.textContent = 'Library';

const urlInput = doc.createElement('input');
urlInput.type = 'url';
urlInput.className = 'rsvp-url-input';
urlInput.placeholder = 'Paste URL to scrape & read…';

const urlBtn = doc.createElement('button');
urlBtn.type = 'button';
urlBtn.className = 'rsvp-top-btn';
urlBtn.textContent = 'Clip';

const pageOnPauseLabel = doc.createElement('label');
const pageOnPauseSwitch = doc.createElement('input');
pageOnPauseSwitch.type = 'checkbox';
pageOnPauseLabel.append('Full Page on Pause ', pageOnPauseSwitch);

const typographyButton = doc.createElement('button');
typographyButton.type = 'button';
typographyButton.className = 'rsvp-top-btn';
typographyButton.textContent = 'Typography';

const pagePeekButton = doc.createElement('button');
pagePeekButton.type = 'button';
pagePeekButton.className = 'rsvp-top-btn';
pagePeekButton.textContent = 'Page';

topBar.append(libraryBtn, urlInput, urlBtn, pageOnPauseLabel, typographyButton, pagePeekButton);
root.prepend(topBar);

viewport.element.classList.add('viewport-host');
stage.append(viewport.element);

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

function render(state: PlayerState): void {
  if (state.chunk !== undefined) viewport.render(state.chunk, state.highlightMode);
  const count = typography.getContextLineCount();
  const index = state.chunkIndex;
  const previousChunks =
    index > 0 ? chunks.slice(Math.max(0, index - count), index) : [];
  const nextChunks =
    index >= 0 ? chunks.slice(index + 1, index + 1 + count) : [];
  typography.setContextChunks(previousChunks, nextChunks);
  wpmLabel.textContent = `${state.wpm} WPM`;
  progressLabel.textContent =
    state.chunkIndex < 0 ? '0 / 0' : `${state.chunkIndex + 1} / ${chunks.length}`;
  playButton.textContent = state.playing ? 'Pause' : 'Play';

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
  player.subscribe(render);
  render(player.getState());
}

export async function loadDocumentBook(book: StoredBookRecord | DocumentBook, resumeChunkIndex?: number): Promise<void> {
  currentBookId = book.id;
  currentBookTitle = book.title;
  bookTitleLabel.textContent = book.title;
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
    const loader = file.name.toLowerCase().endsWith('.epub') ? createFflateEpubLoader(bytes) : undefined;

    const res = await ingest({
      bytes,
      md5Hex,
      mime: file.type || 'application/octet-stream',
      filename: file.name,
      epubLoader: loader,
    });

    if (!res.ok) {
      alert(`Ingestion failed: ${res.error.kind} ${('reason' in res.error ? res.error.reason : '')}`);
      return;
    }

    await saveBook(res.book);
    await loadDocumentBook(res.book);
  } catch (err) {
    alert(`Import error: ${String(err)}`);
  }
}

const libraryDrawer = createLibraryDrawer(doc, {
  onSelectBook: (book) => {
    void loadDocumentBook(book);
  },
  onImportFile: handleFileImport,
});

libraryBtn.addEventListener('click', () => {
  void libraryDrawer.toggle();
});

urlBtn.addEventListener('click', async () => {
  const url = urlInput.value.trim();
  if (!url) return;
  urlBtn.textContent = 'Fetching…';
  const res = await fetchAndIngestUrl(url);
  urlBtn.textContent = 'Clip';
  if (res.ok) {
    urlInput.value = '';
    await saveBook(res.book);
    await loadDocumentBook(res.book);
  } else {
    alert(`Failed to clip URL: ${res.error.reason}`);
  }
});

urlInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') urlBtn.click();
});

pageOnPauseSwitch.addEventListener('change', () => {
  pauseView?.setAutoMode(pageOnPauseSwitch.checked);
});

typographyButton.addEventListener('click', () => {
  typography.toggle();
});

pagePeekButton.addEventListener('click', () => {
  pauseView?.toggle();
});

function cycleHighlightMode(): void {
  const index = HIGHLIGHT_MODES.indexOf(highlightMode);
  const next = HIGHLIGHT_MODES[(index + 1) % HIGHLIGHT_MODES.length];
  if (next === undefined) return;
  highlightMode = next;
  player?.setHighlightMode(next);
}

function togglePlay(): void {
  player?.toggle();
}

wpmLabel.addEventListener('click', () => {
  const current = player?.getState().wpm ?? DEFAULT_WPM;
  const raw = window.prompt(`Words per minute (50-1500, was ${current})`, String(current));
  if (raw === null) return;
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) return;
  currentWpm = parsed;
  player?.setWpm(parsed);
});

playButton.addEventListener('click', togglePlay);

// Attach mobile/touch gestures
attachTouchControls(viewport.element, {
  onTogglePlay: togglePlay,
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

window.addEventListener('keydown', (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;

  switch (event.key) {
    case ' ':
      event.preventDefault();
      togglePlay();
      break;
    case 'ArrowUp':
      event.preventDefault();
      if (player !== undefined) {
        const next = stepWpm(player.getState().wpm, 1);
        currentWpm = next;
        player.setWpm(next);
      }
      break;
    case 'ArrowDown':
      event.preventDefault();
      if (player !== undefined) {
        const next = stepWpm(player.getState().wpm, -1);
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
    case 'h':
    case 'H':
      cycleHighlightMode();
      break;
    case 'r':
    case 'R':
      player?.restartParagraph();
      break;
    case 'f':
    case 'F':
      if (doc.fullscreenElement === null) {
        void doc.documentElement.requestFullscreen();
      } else {
        void doc.exitFullscreen();
      }
      break;
    case 'v':
    case 'V':
      pauseView?.toggle();
      break;
    default:
      break;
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
pauseView.setAutoMode(pageOnPauseSwitch.checked);

root.append(typography.element);
root.append(pauseView.element);
root.append(libraryDrawer.element);

// Check if there are saved books in library to resume on launch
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
