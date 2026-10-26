import type { Player, PlayerState } from '../engine/player';
import type { Chunk } from '../engine/types';
import type { ViewportHandle } from './viewport';
import { iconClose } from './icons';

export interface StructuredParagraphInput {
  readonly text: string;
  readonly locator: unknown;
  readonly isHeading?: boolean;
  readonly headingLevel?: 1 | 2 | 3;
}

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
  setParagraphs(paragraphs: readonly StructuredParagraphInput[]): void;
  setChunks(chunks: readonly Chunk[]): void;
  setSource(paragraphs: readonly StructuredParagraphInput[]): void;
  setChapters(paragraphs: readonly StructuredParagraphInput[]): void;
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
  value: readonly StructuredParagraphInput[],
): { text: string; locator: unknown; isHeading?: boolean; headingLevel?: 1 | 2 | 3 }[] {
  return value.map((paragraph) => {
    const item: {
      text: string;
      locator: unknown;
      isHeading?: boolean;
      headingLevel?: 1 | 2 | 3;
    } = {
      text: paragraph.text,
      locator: paragraph.locator,
    };
    if (paragraph.isHeading !== undefined) {
      item.isHeading = paragraph.isHeading;
    }
    if (paragraph.headingLevel !== undefined) {
      item.headingLevel = paragraph.headingLevel;
    }
    return item;
  });
}

function parseHeading(paragraph: {
  text: string;
  isHeading?: boolean;
  headingLevel?: 1 | 2 | 3;
}): {
  isHeading: boolean;
  level: 1 | 2 | 3;
  cleanText: string;
} {
  if (paragraph.isHeading) {
    return {
      isHeading: true,
      level: paragraph.headingLevel ?? 1,
      cleanText: paragraph.text,
    };
  }
  const match = paragraph.text.match(/^(#{1,3})\s+(.*)$/);
  if (match && match[1] && match[2]) {
    const level = match[1].length as 1 | 2 | 3;
    return {
      isHeading: true,
      level,
      cleanText: match[2],
    };
  }
  return {
    isHeading: false,
    level: 1,
    cleanText: paragraph.text,
  };
}

export function createPauseView(player: Player, viewport: ViewportHandle): PauseViewHandle {
  const doc = viewport.element.ownerDocument ?? document;

  let currentPlayer: Player = player;
  let autoMode = false;
  let open = false;
  let paragraphs: {
    text: string;
    locator: unknown;
    isHeading?: boolean;
    headingLevel?: 1 | 2 | 3;
  }[] = [];
  let chunks: Chunk[] = [];
  let unsubscribe: (() => void) | null = null;

  const element = doc.createElement('div');
  element.className = 'rsvp-reader-context rsvp-pause-view';
  element.setAttribute('aria-label', 'Chapter context view');

  const header = doc.createElement('div');
  header.className = 'rsvp-context-header rsvp-pause-header';

  const titleGroup = doc.createElement('div');
  titleGroup.className = 'rsvp-context-title-group rsvp-pause-title-group';

  const heading = doc.createElement('h2');
  heading.textContent = 'Chapter Context';

  const switchBtn = doc.createElement('button');
  switchBtn.type = 'button';
  switchBtn.setAttribute('role', 'switch');
  switchBtn.className = 'rsvp-toggle-switch rsvp-context-auto-toggle rsvp-pause-auto-toggle';
  switchBtn.setAttribute('aria-checked', String(autoMode));

  const switchTrack = doc.createElement('span');
  switchTrack.className = `rsvp-toggle-track ${autoMode ? 'is-checked' : ''}`;

  const switchThumb = doc.createElement('span');
  switchThumb.className = 'rsvp-toggle-thumb';
  switchTrack.append(switchThumb);

  const switchLabel = doc.createElement('span');
  switchLabel.className = 'rsvp-toggle-label';
  switchLabel.textContent = 'Show on Pause';

  switchBtn.append(switchTrack, switchLabel);

  function updateSwitchUI(checked: boolean): void {
    switchBtn.setAttribute('aria-checked', String(checked));
    if (checked) {
      switchTrack.classList.add('is-checked');
      switchBtn.classList.add('is-checked');
    } else {
      switchTrack.classList.remove('is-checked');
      switchBtn.classList.remove('is-checked');
    }
  }

  switchBtn.addEventListener('click', () => {
    setAutoMode(!autoMode);
  });

  switchBtn.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      setAutoMode(!autoMode);
    }
  });

  titleGroup.append(heading, switchBtn);

  const closeButton = doc.createElement('button');
  closeButton.className = 'rsvp-context-close rsvp-pause-close';
  closeButton.type = 'button';
  closeButton.title = 'Close context view (Esc or V)';
  closeButton.setAttribute('aria-label', 'Close context view');
  closeButton.append(iconClose());
  closeButton.addEventListener('click', () => closeView());

  header.append(titleGroup, closeButton);

  const content = doc.createElement('div');
  content.className = 'rsvp-context-scroll rsvp-pause-content';
  element.append(header, content);

  function chunksForParagraph(paragraph: { text: string; locator: unknown }): Chunk[] {
    return chunks.filter((chunk) =>
      chunk.tokens.some((token: Chunk['tokens'][number]) =>
        sameLocator(token.locator, paragraph.locator),
      ),
    );
  }

  function render(state: PlayerState): void {
    content.textContent = '';
    let activeElementToScroll: HTMLElement | null = null;

    for (const paragraph of paragraphs) {
      const headingInfo = parseHeading(paragraph);
      let paragraphElement: HTMLElement;
      if (headingInfo.isHeading) {
        paragraphElement = doc.createElement(headingInfo.level === 1 ? 'h2' : 'h3');
        paragraphElement.className = `rsvp-context-heading rsvp-context-h${headingInfo.level}`;
      } else {
        paragraphElement = doc.createElement('p');
        paragraphElement.className = 'rsvp-context-paragraph rsvp-pause-paragraph';
      }

      const paragraphChunks = chunksForParagraph(paragraph);
      if (paragraphChunks.length === 0) {
        paragraphElement.textContent = headingInfo.cleanText;
        content.append(paragraphElement);
        continue;
      }

      for (const chunk of paragraphChunks) {
        const chunkIndex = chunks.indexOf(chunk);
        const isActive = chunkIndex === state.chunkIndex;

        const tokensInParagraph = chunk.tokens.filter((token) =>
          sameLocator(token.locator, paragraph.locator),
        );
        if (tokensInParagraph.length === 0) continue;

        const chunkSpan = doc.createElement('span');
        chunkSpan.className = `rsvp-context-chunk ${isActive ? 'is-active is-active-chunk' : ''}`;
        chunkSpan.dataset.chunkIndex = String(chunkIndex);

        for (const token of tokensInParagraph) {
          const wordSpan = doc.createElement('span');
          wordSpan.className = `rsvp-context-word rsvp-pause-word ${isActive ? 'is-active' : ''}`;
          wordSpan.textContent = token.text;
          wordSpan.addEventListener('click', (e) => {
            e.stopPropagation();
            seekPlayer(currentPlayer, chunkIndex >= 0 ? chunkIndex : 0);
            closeView();
            currentPlayer.play();
          });
          chunkSpan.append(wordSpan, doc.createTextNode(' '));
        }

        chunkSpan.addEventListener('click', () => {
          seekPlayer(currentPlayer, chunkIndex >= 0 ? chunkIndex : 0);
          closeView();
          currentPlayer.play();
        });

        if (isActive) {
          activeElementToScroll = chunkSpan;
        }

        paragraphElement.append(chunkSpan);
      }

      content.append(paragraphElement);
    }

    if (activeElementToScroll) {
      try {
        if (typeof activeElementToScroll.scrollIntoView === 'function') {
          activeElementToScroll.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      } catch {
        // Fallback for environments lacking full scrollIntoView
      }
    }
  }

  function openView(): void {
    if (currentPlayer.getState().playing) {
      currentPlayer.pause();
    }
    open = true;
    element.classList.add('is-open');
    viewport.element.classList.add('rsvp-context-hidden');
    const state = currentPlayer.getState();
    render(state);
  }

  function closeView(): void {
    open = false;
    element.classList.remove('is-open');
    viewport.element.classList.remove('rsvp-context-hidden');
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
    updateSwitchUI(enabled);
    if (!enabled) return;
    const state = currentPlayer.getState();
    if (!state.playing) openView();
  }

  subscribe(currentPlayer);

  const setParagraphsImpl = (value: readonly StructuredParagraphInput[]) => {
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
      viewport.element.classList.remove('rsvp-context-hidden');
      element.remove();
    },
  };
}
