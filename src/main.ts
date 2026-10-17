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

const paragraphs: readonly { text: string; locator: SourceLocator }[] = SAMPLE_PARAGRAPHS.map(
  (text, index) => ({
    text,
    locator: { kind: 'cfi', cfi: `epubcfi(/6/${(index + 1) * 4})` },
  }),
);

const viewport = createViewport(doc);
const typography = createTypographyStudio(viewport);
let wordsPerChunk = 3;
let highlightMode: HighlightMode = 'orp';
let chunks: readonly Chunk[] = [];
let player: Player | undefined;
let pauseView: ReturnType<typeof createPauseView> | undefined;
const stage = doc.createElement('div');
stage.className = 'stage';
root.append(stage);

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
controls.append(wpmLabel, progressLabel, playButton);
root.append(controls);

const topBar = doc.createElement('div');
topBar.className = 'top-bar';
const pageOnPauseLabel = doc.createElement('label');
const pageOnPauseSwitch = doc.createElement('input');
pageOnPauseSwitch.type = 'checkbox';
pageOnPauseLabel.append('Show Full Page on Pause ', pageOnPauseSwitch);
const typographyButton = doc.createElement('button');
typographyButton.type = 'button';
typographyButton.textContent = 'Typography';
const pagePeekButton = doc.createElement('button');
pagePeekButton.type = 'button';
pagePeekButton.textContent = 'Page';
topBar.append(pageOnPauseLabel, typographyButton, pagePeekButton);
root.prepend(topBar);

pageOnPauseSwitch.addEventListener('change', () => {
  pauseView?.setAutoMode(pageOnPauseSwitch.checked);
});
typographyButton.addEventListener('click', () => {
  typography.toggle();
});
pagePeekButton.addEventListener('click', () => {
  pauseView?.toggle();
});
viewport.element.classList.add('viewport-host');
stage.append(viewport.element);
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
}
function rebuild(): void {
  player?.destroy();
  const tokens = tokenizeParagraphs(paragraphs);
  chunks = buildChunks(tokens, wordsPerChunk);
  player = createPlayer({
    chunks,
    clock: createRealClock(),
    wpm: DEFAULT_WPM,
    highlightMode,
    onFrame: render,
  });
  pauseView?.setPlayer(player);
  pauseView?.setParagraphs(paragraphs);
  pauseView?.setChunks(chunks);
  player.subscribe(render);
  render(player.getState());
}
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
  player?.setWpm(parsed);
});

playButton.addEventListener('click', togglePlay);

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
      if (player !== undefined) player.setWpm(stepWpm(player.getState().wpm, 1));
      break;
    case 'ArrowDown':
      event.preventDefault();
      if (player !== undefined) player.setWpm(stepWpm(player.getState().wpm, -1));
      break;
    case '[':
      wordsPerChunk = Math.max(1, wordsPerChunk - 1);
      rebuild();
      break;
    case ']':
      wordsPerChunk = Math.min(7, wordsPerChunk + 1);
      rebuild();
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
      break;  }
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
