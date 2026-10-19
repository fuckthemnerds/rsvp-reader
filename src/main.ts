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

const stage = doc.createElement('main');
stage.className = 'stage';
root.append(stage);

function toggleFullscreen(): void {
  if (!doc.fullscreenElement) {
    doc.documentElement.requestFullscreen().catch(() => {});
  } else {
    doc.exitFullscreen().catch(() => {});
  }
}

// Controls HUD
const controlsWrapper = doc.createElement('div');
controlsWrapper.className = 'controls-wrapper';

const controls = doc.createElement('div');
controls.className = 'controls';

const bookTitleLabel = doc.createElement('div');
bookTitleLabel.className = 'book-title';
bookTitleLabel.textContent = currentBookTitle;
bookTitleLabel.title = currentBookTitle;

// Speed Controls Group
const wpmControlGroup = doc.createElement('div');
wpmControlGroup.className = 'wpm-control-group';

const wpmMinusBtn = doc.createElement('button');
wpmMinusBtn.type = 'button';
wpmMinusBtn.className = 'wpm-step-btn';
wpmMinusBtn.textContent = '−';
wpmMinusBtn.title = 'Decrease speed by 10 WPM (Down Arrow)';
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
wpmLabel.title = 'Click to type exact WPM';

const wpmPlusBtn = doc.createElement('button');
wpmPlusBtn.type = 'button';
wpmPlusBtn.className = 'wpm-step-btn';
wpmPlusBtn.textContent = '+';
wpmPlusBtn.title = 'Increase speed by 10 WPM (Up Arrow)';
wpmPlusBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (player !== undefined) {
    const next = stepWpm(player.getState().wpm, 1);
    currentWpm = next;
    player.setWpm(next);
  }
});

wpmControlGroup.append(wpmMinusBtn, wpmLabel, wpmPlusBtn);

// Badge controls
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

const playButton = doc.createElement('button');
playButton.className = 'play-toggle';
playButton.type = 'button';

controls.append(bookTitleLabel, wpmControlGroup, badgeGroup, progressSection, playButton);

// Keyboard hints legend
const keyboardHints = doc.createElement('div');
keyboardHints.className = 'keyboard-hints';
keyboardHints.innerHTML = '<span><kbd>Space</kbd> Play</span><span><kbd>↑</kbd><kbd>↓</kbd> ±10 WPM</span><span><kbd>[</kbd><kbd>]</kbd> Chunk</span><span><kbd>H</kbd> Mode</span><span><kbd>V</kbd> Page</span><span><kbd>F</kbd> Focus</span>';

controlsWrapper.append(controls, keyboardHints);
root.append(controlsWrapper);

// Top Navigation Bar
const topBar = doc.createElement('header');
topBar.className = 'top-bar';

const topBarLeft = doc.createElement('div');
topBarLeft.className = 'top-bar-left';

const brand = doc.createElement('div');
brand.className = 'app-brand';
brand.innerHTML = 'RSVP <span class="app-brand-badge">SPEED</span>';

const libraryBtn = doc.createElement('button');
libraryBtn.type = 'button';
libraryBtn.className = 'rsvp-top-btn';
libraryBtn.textContent = '📚 Library';

const clipGroup = doc.createElement('div');
clipGroup.className = 'rsvp-clip-group';

const urlInput = doc.createElement('input');
urlInput.type = 'url';
urlInput.className = 'rsvp-url-input';
urlInput.placeholder = 'Paste URL to scrape & read…';

const urlBtn = doc.createElement('button');
urlBtn.type = 'button';
urlBtn.className = 'rsvp-clip-btn';
urlBtn.textContent = 'Clip';

clipGroup.append(urlInput, urlBtn);
topBarLeft.append(brand, libraryBtn, clipGroup);

const topBarRight = doc.createElement('div');
topBarRight.className = 'top-bar-right';

const pageOnPauseLabel = doc.createElement('label');
pageOnPauseLabel.className = 'rsvp-toggle-label';
const pageOnPauseSwitchWrap = doc.createElement('span');
pageOnPauseSwitchWrap.className = 'rsvp-toggle-switch';
const pageOnPauseSwitch = doc.createElement('input');
pageOnPauseSwitch.type = 'checkbox';
const pageOnPauseSlider = doc.createElement('span');
pageOnPauseSlider.className = 'rsvp-toggle-slider';
pageOnPauseSwitchWrap.append(pageOnPauseSwitch, pageOnPauseSlider);
pageOnPauseLabel.append('Page on Pause', pageOnPauseSwitchWrap);

const pagePeekButton = doc.createElement('button');
pagePeekButton.type = 'button';
pagePeekButton.className = 'rsvp-top-btn';
pagePeekButton.textContent = '📖 Context (V)';

const typographyButton = doc.createElement('button');
typographyButton.type = 'button';
typographyButton.className = 'rsvp-top-btn';
typographyButton.textContent = 'Aa Typography';

const fullscreenButton = doc.createElement('button');
fullscreenButton.type = 'button';
fullscreenButton.className = 'rsvp-top-btn';
fullscreenButton.textContent = '⛶';
fullscreenButton.title = 'Toggle Fullscreen (F)';
fullscreenButton.addEventListener('click', toggleFullscreen);

topBarRight.append(pageOnPauseLabel, pagePeekButton, typographyButton, fullscreenButton);
topBar.append(topBarLeft, topBarRight);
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
  doc.body.classList.toggle('is-reading', state.playing);
  if (state.chunk !== undefined) viewport.render(state.chunk, state.highlightMode);
  const count = typography.getContextLineCount();
  const index = state.chunkIndex;
  const previousChunks =
    index > 0 ? chunks.slice(Math.max(0, index - count), index) : [];
  const nextChunks =
    index >= 0 ? chunks.slice(index + 1, index + 1 + count) : [];
  typography.setContextChunks(previousChunks, nextChunks);
  wpmLabel.textContent = `${state.wpm} WPM`;
  const pct = chunks.length > 0 && index >= 0 ? Math.round(((index + 1) / chunks.length) * 100) : 0;
  progressFill.style.width = `${pct}%`;
  progressLabel.textContent =
    state.chunkIndex < 0 ? '0 / 0' : `${state.chunkIndex + 1} / ${chunks.length} (${pct}%)`;
  playButton.textContent = state.playing ? 'Pause' : 'Play';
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
