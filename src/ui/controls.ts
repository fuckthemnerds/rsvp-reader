/**
 * RSVP Controls Component (Carbon v11).
 *
 * Provides:
 * 1. Chunk size control group with direct numeric input (1-7) & cycling pill.
 * 2. Highlight mode dropdown popover with all 5 modes, descriptions & active checkmarks.
 */

import type { HighlightMode } from '../engine/types';
import { iconCheckmark, iconSubtract, iconAdd } from './icons';

export interface HighlightModeDef {
  readonly id: HighlightMode;
  readonly title: string;
  readonly desc: string;
}

export const HIGHLIGHT_MODE_DEFS: readonly HighlightModeDef[] = [
  {
    id: 'orp',
    title: 'Basic ORP',
    desc: 'Pivot on first content word (Default)',
  },
  {
    id: 'phrase-center',
    title: 'Phrase-Center ORP',
    desc: 'Pivot on chunk visual center',
  },
  {
    id: 'bionic',
    title: 'Bionic Prefix',
    desc: 'Bold leading 35% letters',
  },
  {
    id: 'hybrid',
    title: 'Hybrid ORP+Bionic',
    desc: 'ORP pivot with bionic bolding',
  },
  {
    id: 'uniform',
    title: 'Uniform Clean',
    desc: 'Unembellished uniform text',
  },
];

export function clampChunkSize(val: number): number {
  if (!Number.isFinite(val)) return 3;
  return Math.max(1, Math.min(7, Math.trunc(val)));
}

export interface ChunkControlOptions {
  readonly initialWordsPerChunk?: number | undefined;
  readonly onChange: (wordsPerChunk: number) => void;
}

export interface ChunkControlHandle {
  readonly element: HTMLElement;
  readonly minusBtn: HTMLButtonElement;
  readonly readout: HTMLButtonElement;
  readonly plusBtn: HTMLButtonElement;
  readonly input: HTMLInputElement;
  readonly pill: HTMLButtonElement;
  getInlineInput(): HTMLInputElement | null;
  getWordsPerChunk(): number;
  setWordsPerChunk(n: number, triggerChange?: boolean): void;
  destroy(): void;
}

export function createChunkControl(
  doc: Document,
  options: ChunkControlOptions,
): ChunkControlHandle {
  let wordsPerChunk = clampChunkSize(options.initialWordsPerChunk ?? 3);
  let isEditing = false;
  let currentInlineInput: HTMLInputElement | null = null;

  const container = doc.createElement('div');
  container.className = 'chunk-control-group';

  const minusBtn = doc.createElement('button');
  minusBtn.type = 'button';
  minusBtn.className = 'chunk-step-btn chunk-step-btn--minus';
  minusBtn.title = 'Decrease chunk size by 1 (or [)';
  minusBtn.setAttribute('aria-label', 'Decrease chunk size');
  minusBtn.append(iconSubtract());

  const readout = doc.createElement('button');
  readout.type = 'button';
  readout.className = 'chunk-readout';
  readout.textContent = `${wordsPerChunk}w`;
  readout.title = 'Chunk size: click to type 1-7 words (or [ / ])';
  readout.setAttribute('aria-label', `Chunk size: ${wordsPerChunk} words`);

  const plusBtn = doc.createElement('button');
  plusBtn.type = 'button';
  plusBtn.className = 'chunk-step-btn chunk-step-btn--plus';
  plusBtn.title = 'Increase chunk size by 1 (or ])';
  plusBtn.setAttribute('aria-label', 'Increase chunk size');
  plusBtn.append(iconAdd());

  const legacyInput = doc.createElement('input');
  legacyInput.type = 'number';
  legacyInput.min = '1';
  legacyInput.max = '7';
  legacyInput.value = String(wordsPerChunk);

  function applyValue(newVal: number, trigger: boolean): void {
    const clamped = clampChunkSize(newVal);
    const changed = clamped !== wordsPerChunk;
    wordsPerChunk = clamped;
    readout.textContent = `${wordsPerChunk}w`;
    readout.setAttribute('aria-label', `Chunk size: ${wordsPerChunk} words`);
    legacyInput.value = String(wordsPerChunk);
    if (currentInlineInput) {
      currentInlineInput.value = String(wordsPerChunk);
    }
    if (changed && trigger) {
      options.onChange(wordsPerChunk);
    }
  }

  function startInlineEdit(): void {
    if (isEditing) return;
    isEditing = true;

    const inlineInput = doc.createElement('input');
    inlineInput.type = 'number';
    inlineInput.min = '1';
    inlineInput.max = '7';
    inlineInput.value = String(wordsPerChunk);
    inlineInput.className = 'chunk-inline-input';
    inlineInput.setAttribute('aria-label', 'Chunk size in words (1-7)');
    currentInlineInput = inlineInput;

    let committed = false;

    const finish = (save: boolean) => {
      if (committed) return;
      committed = true;
      if (save) {
        const parsed = Number.parseInt(inlineInput.value, 10);
        if (!Number.isNaN(parsed)) {
          applyValue(parsed, true);
        }
      }
      if (inlineInput.parentNode) {
        inlineInput.replaceWith(readout);
      }
      currentInlineInput = null;
      isEditing = false;
    };

    inlineInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      }
    });

    inlineInput.addEventListener('blur', () => {
      finish(true);
    });

    readout.replaceWith(inlineInput);
    inlineInput.focus();
    if (typeof inlineInput.select === 'function') {
      inlineInput.select();
    }
  }

  minusBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    applyValue(wordsPerChunk - 1, true);
  });

  plusBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    applyValue(wordsPerChunk + 1, true);
  });

  readout.addEventListener('click', (e) => {
    e.stopPropagation();
    startInlineEdit();
  });

  container.append(minusBtn, readout, plusBtn);

  return {
    element: container,
    minusBtn,
    readout,
    plusBtn,
    input: legacyInput,
    pill: readout,
    getInlineInput: () => currentInlineInput,
    getWordsPerChunk: () => wordsPerChunk,
    setWordsPerChunk: (n: number, triggerChange = false) => {
      applyValue(n, triggerChange);
    },
    destroy: () => {
      if (currentInlineInput?.parentNode) {
        currentInlineInput.replaceWith(readout);
      }
      container.remove();
    },
  };
}

export interface HighlightMenuOptions {
  readonly initialMode?: HighlightMode | undefined;
  readonly onSelectMode: (mode: HighlightMode) => void;
}

export interface HighlightMenuHandle {
  readonly element: HTMLElement;
  readonly pill: HTMLButtonElement;
  readonly menu: HTMLElement;
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  getMode(): HighlightMode;
  setMode(mode: HighlightMode): void;
  destroy(): void;
}

export function createHighlightControl(
  doc: Document,
  options: HighlightMenuOptions,
): HighlightMenuHandle {
  let currentMode: HighlightMode = options.initialMode ?? 'orp';
  let isOpen = false;

  const container = doc.createElement('div');
  container.className = 'rsvp-highlight-container';

  const pill = doc.createElement('button');
  pill.type = 'button';
  pill.className = 'rsvp-pill-badge rsvp-mode-pill';
  pill.textContent = currentMode.toUpperCase();
  pill.title = 'Highlight mode: click to choose mode (or H)';
  pill.setAttribute('aria-haspopup', 'true');
  pill.setAttribute('aria-expanded', 'false');

  const menu = doc.createElement('div');
  menu.className = 'rsvp-highlight-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Highlight Modes');
  menu.style.display = 'none';

  function renderMenu(): void {
    menu.innerHTML = '';
    for (const opt of HIGHLIGHT_MODE_DEFS) {
      const item = doc.createElement('button');
      item.type = 'button';
      item.className = 'rsvp-highlight-item';
      item.setAttribute('role', 'menuitem');
      item.setAttribute('data-mode', opt.id);
      if (opt.id === currentMode) {
        item.classList.add('is-active');
      }

      const textCol = doc.createElement('div');
      textCol.className = 'rsvp-highlight-item-text';

      const titleEl = doc.createElement('div');
      titleEl.className = 'rsvp-highlight-item-title';
      titleEl.textContent = opt.title;

      const descEl = doc.createElement('div');
      descEl.className = 'rsvp-highlight-item-desc';
      descEl.textContent = opt.desc;

      textCol.append(titleEl, descEl);

      const checkCol = doc.createElement('div');
      checkCol.className = 'rsvp-highlight-item-check';
      if (opt.id === currentMode) {
        checkCol.append(iconCheckmark());
      }

      item.append(textCol, checkCol);

      item.addEventListener('click', (e) => {
        e.stopPropagation();
        setMode(opt.id);
        options.onSelectMode(opt.id);
        close();
      });

      menu.append(item);
    }
  }

  function open(): void {
    isOpen = true;
    menu.style.display = 'flex';
    pill.setAttribute('aria-expanded', 'true');
    renderMenu();
  }

  function close(): void {
    isOpen = false;
    menu.style.display = 'none';
    pill.setAttribute('aria-expanded', 'false');
  }

  function toggle(): void {
    if (isOpen) {
      close();
    } else {
      open();
    }
  }

  function setMode(mode: HighlightMode): void {
    currentMode = mode;
    pill.textContent = mode.toUpperCase();
    if (isOpen) {
      renderMenu();
    }
  }

  pill.addEventListener('click', (e) => {
    e.stopPropagation();
    toggle();
  });

  const onDocClick = (e: MouseEvent) => {
    if (isOpen && !container.contains(e.target as Node)) {
      close();
    }
  };

  const onDocKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && isOpen) {
      e.stopPropagation();
      close();
    }
  };

  doc.addEventListener('click', onDocClick);
  doc.addEventListener('keydown', onDocKeydown);

  container.append(pill, menu);

  return {
    element: container,
    pill,
    menu,
    open,
    close,
    toggle,
    isOpen: () => isOpen,
    getMode: () => currentMode,
    setMode,
    destroy: () => {
      doc.removeEventListener('click', onDocClick);
      doc.removeEventListener('keydown', onDocKeydown);
      container.remove();
    },
  };
}

export interface BadgeControlsOptions {
  readonly initialChunkSize?: number | undefined;
  readonly initialHighlightMode?: HighlightMode | undefined;
  readonly onChunkSizeChange: (chunkSize: number) => void;
  readonly onHighlightModeChange: (mode: HighlightMode) => void;
}

export interface BadgeControlsHandle {
  readonly element: HTMLElement;
  readonly chunkControl: ChunkControlHandle;
  readonly highlightControl: HighlightMenuHandle;
  destroy(): void;
}

export function createBadgeControls(
  doc: Document,
  options: BadgeControlsOptions,
): BadgeControlsHandle {
  const container = doc.createElement('div');
  container.className = 'badge-group';

  const chunkControl = createChunkControl(doc, {
    initialWordsPerChunk: options.initialChunkSize,
    onChange: options.onChunkSizeChange,
  });

  const highlightControl = createHighlightControl(doc, {
    initialMode: options.initialHighlightMode,
    onSelectMode: options.onHighlightModeChange,
  });

  container.append(chunkControl.element, highlightControl.element);

  return {
    element: container,
    chunkControl,
    highlightControl,
    destroy: () => {
      chunkControl.destroy();
      highlightControl.destroy();
      container.remove();
    },
  };
}
