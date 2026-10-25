import type { Player, PlayerState } from '../engine/player';
import type { Chunk } from '../engine/types';
import type { ViewportHandle } from './viewport';
import { iconClose } from './icons';

export interface PauseViewHandle {
  readonly element: HTMLElement;
  toggle(): boolean;
  open(): void;
  close(): void;
  isOpen(): boolean;
  setAutoMode(enabled: boolean): void;
  setAuto(enabled: boolean): void;
  isAutoMode(): boolean;
  peek(): void;
  togglePeek(): boolean;
  setParagraphs(paragraphs: readonly { readonly text: string; readonly locator: unknown }[]): void;
  setChunks(chunks: readonly Chunk[]): void;
  setSource(paragraphs: readonly { readonly text: string; readonly locator: unknown }[]): void;
  setChapters(paragraphs: readonly { readonly text: string; readonly locator: unknown }[]): void;
  setPlayer(player: Player): void;
  destroy(): void;
}

function sameLocator(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return a === b;
  }
}

function seekPlayer(player: Player, index: number): void {
  const candidate = player as Player & { seekToChunk?: (value: number) => void };
  if (typeof candidate.seekToChunk === 'function') {
    candidate.seekToChunk(index);
    return;
  }
  player.seek(index);
}

function normalizeParagraphs(
  value: readonly { readonly text: string; readonly locator: unknown }[],
): { text: string; locator: unknown }[] {
  return value.map((paragraph) => ({ text: paragraph.text, locator: paragraph.locator }));
}

export function createPauseView(player: Player, viewport: ViewportHandle): PauseViewHandle {
  const doc = viewport.element.ownerDocument ?? document;

  let currentPlayer: Player = player;
  let autoMode = false;
  let open = false;
  let paragraphs: { text: string; locator: unknown }[] = [];
  let chunks: Chunk[] = [];
  let unsubscribe: (() => void) | null = null;

  const element = doc.createElement('div');
  element.className = 'rsvp-pause-view';
  element.setAttribute('aria-label', 'Full page context view');

  const panel = doc.createElement('div');
  panel.className = 'rsvp-pause-panel';

  const header = doc.createElement('div');
  header.className = 'rsvp-pause-header';

  const titleGroup = doc.createElement('div');
  titleGroup.className = 'rsvp-pause-title-group';

  const heading = doc.createElement('h2');
  heading.textContent = 'Chapter Context';

  const autoToggleLabel = doc.createElement('label');
  autoToggleLabel.className = 'rsvp-pause-auto-toggle';
  const autoCheckbox = doc.createElement('input');
  autoCheckbox.type = 'checkbox';
  autoCheckbox.checked = autoMode;
  autoCheckbox.addEventListener('change', () => {
    setAutoMode(autoCheckbox.checked);
  });
  autoToggleLabel.append(autoCheckbox, doc.createTextNode(' Show on Pause'));

  titleGroup.append(heading, autoToggleLabel);

  const closeButton = doc.createElement('button');
  closeButton.className = 'rsvp-pause-close';
  closeButton.type = 'button';
  closeButton.title = 'Close context view (Esc or V)';
  closeButton.setAttribute('aria-label', 'Close context view');
  closeButton.append(iconClose());
  closeButton.addEventListener('click', () => closeView());

  header.append(titleGroup, closeButton);

  const content = doc.createElement('div');
  content.className = 'rsvp-pause-content';
  panel.append(header, content);
  element.append(panel);

  function chunksForParagraph(paragraph: { text: string; locator: unknown }): Chunk[] {
    return chunks.filter((chunk) =>
      chunk.tokens.some((token: Chunk['tokens'][number]) =>
        sameLocator(token.locator, paragraph.locator),
      ),
    );
  }

  function render(state: PlayerState): void {
    content.textContent = '';
    for (const paragraph of paragraphs) {
      const paragraphElement = doc.createElement('p');
      paragraphElement.className = 'rsvp-pause-paragraph';
      const paragraphChunks = chunksForParagraph(paragraph);
      if (paragraphChunks.length === 0) {
        paragraphElement.textContent = paragraph.text;
        content.append(paragraphElement);
        continue;
      }
      for (const chunk of paragraphChunks) {
        const words = chunk.text.split(/\s+/u).filter((word: string) => word.length > 0);
        for (const word of words) {
          const span = doc.createElement('span');
          span.className = 'rsvp-pause-word';
          const chunkIndex = chunks.indexOf(chunk);
          if (chunkIndex === state.chunkIndex) span.classList.add('is-active');
          span.textContent = word;
          span.addEventListener('click', () => {
            seekPlayer(currentPlayer, chunkIndex >= 0 ? chunkIndex : 0);
          });
          paragraphElement.append(span, doc.createTextNode(' '));
        }
      }
      content.append(paragraphElement);
    }
  }

  function openView(): void {
    open = true;
    element.classList.add('is-open');
    const state = currentPlayer.getState();
    render(state);
  }

  function closeView(): void {
    open = false;
    element.classList.remove('is-open');
  }

  function toggleView(): boolean {
    if (open) closeView();
    else openView();
    return open;
  }

  function handleState(state: PlayerState): void {
    if (autoMode && !state.playing) openView();
    if (state.playing) closeView();
    if (open) render(state);
  }

  function subscribe(playerInstance: Player): void {
    if (unsubscribe !== null) {
      unsubscribe();
      unsubscribe = null;
    }
    unsubscribe = playerInstance.subscribe(handleState);
  }

  function setPlayer(playerInstance: Player): void {
    currentPlayer = playerInstance;
    subscribe(playerInstance);
    if (open) render(playerInstance.getState());
  }

  function setAutoMode(enabled: boolean): void {
    autoMode = enabled;
    autoCheckbox.checked = enabled;
    if (!enabled) return;
    const state = currentPlayer.getState();
    if (!state.playing) openView();
  }

  subscribe(currentPlayer);

  const setParagraphsImpl = (
    value: readonly { readonly text: string; readonly locator: unknown }[],
  ) => {
    paragraphs = normalizeParagraphs(value);
    if (open) render(currentPlayer.getState());
  };
  const setChunksImpl = (value: readonly Chunk[]) => {
    chunks = [...value];
    if (open) render(currentPlayer.getState());
  };

  return {
    element,
    toggle: toggleView,
    open: openView,
    close: closeView,
    isOpen: () => open,
    setAutoMode,
    setAuto: setAutoMode,
    isAutoMode: () => autoMode,
    peek: openView,
    togglePeek: toggleView,
    setParagraphs: setParagraphsImpl,
    setChunks: setChunksImpl,
    setSource: setParagraphsImpl,
    setChapters: setParagraphsImpl,
    setPlayer,
    destroy: () => {
      if (unsubscribe !== null) unsubscribe();
      element.remove();
    },
  };
}
