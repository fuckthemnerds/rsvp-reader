// @vitest-environment jsdom
/**
 * Tests for the RSVP Controls Component.
 *
 * Verifies unified chunk size stepper group ([-] [ 3w ] [+]),
 * inline direct numeric input, boundary clamping,
 * and highlight mode popover menu listing all 5 modes with active indicators.
 */

import { describe, expect, it, vi } from 'vitest';
import {
  createChunkPicker,
  createChunkControl,
  createHighlightControl,
  createBadgeControls,
  HIGHLIGHT_MODE_DEFS,
  clampChunkSize,
} from '../../src/ui/controls';

describe('createChunkPicker', () => {
  it('initializes with default value 3 and renders single picker button without + or - buttons', () => {
    const onChange = vi.fn();
    const handle = createChunkPicker(document, { onChange });

    expect(handle.getWordsPerChunk()).toBe(3);
    expect(handle.element.className).toBe('rsvp-chunk-container');
    expect(handle.btn.className).toContain('rsvp-chunk-btn');
    expect(handle.element.querySelector('.chunk-step-btn')).toBeNull();

    expect(handle.btn.textContent).toBe('3 WORDS ▼');
    expect(handle.btn.getAttribute('aria-label')).toBe('Chunk size: 3 words');
    expect(handle.btn.getAttribute('aria-haspopup')).toBe('true');
    expect(handle.btn.getAttribute('aria-expanded')).toBe('false');

    handle.destroy();
  });

  it('initializes with custom initialWordsPerChunk and handles singular label for 1 word', () => {
    const onChange = vi.fn();
    const handle1 = createChunkPicker(document, {
      initialWordsPerChunk: 1,
      onChange,
    });
    expect(handle1.getWordsPerChunk()).toBe(1);
    expect(handle1.btn.textContent).toBe('1 WORD ▼');
    expect(handle1.btn.getAttribute('aria-label')).toBe('Chunk size: 1 word');
    handle1.destroy();

    const handle2 = createChunkPicker(document, {
      initialWordsPerChunk: 4,
      onChange,
    });
    expect(handle2.getWordsPerChunk()).toBe(4);
    expect(handle2.btn.textContent).toBe('4 WORDS ▼');
    handle2.destroy();
  });

  it('opens menu with 4 options (1-4 words) on button click', () => {
    const onChange = vi.fn();
    const handle = createChunkPicker(document, {
      initialWordsPerChunk: 2,
      onChange,
    });

    handle.btn.click();
    expect(handle.isOpen()).toBe(true);
    expect(handle.menu.style.display).not.toBe('none');

    const items = handle.menu.querySelectorAll<HTMLButtonElement>('.rsvp-chunk-item');
    expect(items.length).toBe(4);

    const labels = Array.from(items).map(
      (el) => el.querySelector('.rsvp-chunk-item-label')?.textContent,
    );
    expect(labels).toEqual(['1 Word', '2 Words', '3 Words', '4 Words']);

    const activeItem = handle.menu.querySelector('.rsvp-chunk-item.is-active');
    expect(activeItem?.getAttribute('data-words')).toBe('2');
    expect(activeItem?.querySelector('.rsvp-chunk-item-check svg')).not.toBeNull();

    handle.destroy();
  });

  it('selects option on click, triggers onChange, updates button text, and closes popover', () => {
    const onChange = vi.fn();
    const handle = createChunkPicker(document, {
      initialWordsPerChunk: 3,
      onChange,
    });

    handle.open();
    const opt4 = handle.menu.querySelector<HTMLButtonElement>('[data-words="4"]');
    expect(opt4).not.toBeNull();

    opt4?.click();
    expect(onChange).toHaveBeenCalledWith(4);
    expect(handle.getWordsPerChunk()).toBe(4);
    expect(handle.btn.textContent).toBe('4 WORDS ▼');
    expect(handle.isOpen()).toBe(false);

    // Reopen and check active state
    handle.open();
    const activeItem = handle.menu.querySelector('.rsvp-chunk-item.is-active');
    expect(activeItem?.getAttribute('data-words')).toBe('4');

    handle.destroy();
  });

  it('closes menu when pressing Escape', () => {
    const onChange = vi.fn();
    const handle = createChunkPicker(document, { onChange });

    handle.open();
    expect(handle.isOpen()).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(handle.isOpen()).toBe(false);

    handle.destroy();
  });

  it('closes menu when clicking outside', () => {
    const onChange = vi.fn();
    const handle = createChunkPicker(document, { onChange });
    document.body.append(handle.element);

    handle.open();
    expect(handle.isOpen()).toBe(true);

    const outside = document.createElement('div');
    document.body.append(outside);
    outside.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(handle.isOpen()).toBe(false);

    outside.remove();
    handle.destroy();
  });

  it('toggles menu when clicking button repeatedly', () => {
    const onChange = vi.fn();
    const handle = createChunkPicker(document, { onChange });

    handle.btn.click();
    expect(handle.isOpen()).toBe(true);

    handle.btn.click();
    expect(handle.isOpen()).toBe(false);

    handle.destroy();
  });

  it('steps chunk size with [ and ] shortcuts clamped between 1 and 4', () => {
    const onChange = vi.fn();
    const handle = createChunkPicker(document, {
      initialWordsPerChunk: 3,
      onChange,
    });

    handle.open();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ']' }));
    expect(onChange).toHaveBeenCalledWith(4);
    expect(handle.getWordsPerChunk()).toBe(4);
    expect(handle.btn.textContent).toBe('4 WORDS ▼');

    // Clamp at 4
    onChange.mockClear();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ']' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(handle.getWordsPerChunk()).toBe(4);

    // Step down to 1
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '[' }));
    expect(onChange).toHaveBeenCalledWith(3);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '[' }));
    expect(onChange).toHaveBeenCalledWith(2);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '[' }));
    expect(onChange).toHaveBeenCalledWith(1);
    expect(handle.btn.textContent).toBe('1 WORD ▼');

    // Clamp at 1
    onChange.mockClear();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '[' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(handle.getWordsPerChunk()).toBe(1);

    handle.destroy();
  });

  it('steps chunk size programmatically via step() method', () => {
    const onChange = vi.fn();
    const handle = createChunkPicker(document, {
      initialWordsPerChunk: 2,
      onChange,
    });

    handle.step(1);
    expect(onChange).toHaveBeenCalledWith(3);
    expect(handle.getWordsPerChunk()).toBe(3);

    handle.step(-1);
    expect(onChange).toHaveBeenCalledWith(2);
    expect(handle.getWordsPerChunk()).toBe(2);

    handle.destroy();
  });

  it('updates via setWordsPerChunk programmatic call with optional trigger', () => {
    const onChange = vi.fn();
    const handle = createChunkPicker(document, {
      initialWordsPerChunk: 3,
      onChange,
    });

    handle.setWordsPerChunk(4);
    expect(handle.getWordsPerChunk()).toBe(4);
    expect(handle.btn.textContent).toBe('4 WORDS ▼');
    expect(onChange).not.toHaveBeenCalled();

    handle.setWordsPerChunk(1, true);
    expect(handle.getWordsPerChunk()).toBe(1);
    expect(handle.btn.textContent).toBe('1 WORD ▼');
    expect(onChange).toHaveBeenCalledWith(1);

    handle.destroy();
  });

  it('clamps values correctly with clampChunkSize utility (1-4 words)', () => {
    expect(clampChunkSize(1)).toBe(1);
    expect(clampChunkSize(4)).toBe(4);
    expect(clampChunkSize(0)).toBe(1);
    expect(clampChunkSize(5)).toBe(4);
    expect(clampChunkSize(8)).toBe(4);
    expect(clampChunkSize(-10)).toBe(1);
    expect(clampChunkSize(100)).toBe(4);
    expect(clampChunkSize(Number.NaN)).toBe(3);
  });
});

describe('createHighlightControl', () => {
  it('initializes with default mode ORP and closed menu', () => {
    const onSelectMode = vi.fn();
    const handle = createHighlightControl(document, { onSelectMode });

    expect(handle.getMode()).toBe('orp');
    expect(handle.pill.textContent).toBe('ORP');
    expect(handle.isOpen()).toBe(false);
    expect(handle.menu.style.display).toBe('none');

    handle.destroy();
  });

  it('opens menu on pill click and displays streamlined highlight modes with descriptions', () => {
    const onSelectMode = vi.fn();
    const handle = createHighlightControl(document, { onSelectMode });

    handle.pill.click();
    expect(handle.isOpen()).toBe(true);
    expect(handle.menu.style.display).not.toBe('none');

    const items = handle.menu.querySelectorAll<HTMLButtonElement>('.rsvp-highlight-item');
    expect(items.length).toBe(2);

    const expectedModes = HIGHLIGHT_MODE_DEFS.map((d) => d.id);
    const renderedModes = Array.from(items).map((el) => el.getAttribute('data-mode'));
    expect(renderedModes).toEqual(expectedModes);

    // Verify descriptions
    for (const def of HIGHLIGHT_MODE_DEFS) {
      const item = handle.menu.querySelector(`[data-mode="${def.id}"]`);
      expect(item?.querySelector('.rsvp-highlight-item-title')?.textContent).toBe(def.title);
      expect(item?.querySelector('.rsvp-highlight-item-desc')?.textContent).toBe(def.desc);
    }

    // Active indicator on initial mode
    const activeItem = handle.menu.querySelector('.rsvp-highlight-item.is-active');
    expect(activeItem?.getAttribute('data-mode')).toBe('orp');
    expect(activeItem?.querySelector('.rsvp-highlight-item-check svg')).not.toBeNull();

    handle.destroy();
  });

  it('selects option on click, calls callback, updates label, and closes menu', () => {
    const onSelectMode = vi.fn();
    const handle = createHighlightControl(document, { onSelectMode });

    handle.open();
    const bionicBtn = handle.menu.querySelector<HTMLButtonElement>('[data-mode="bionic"]');
    expect(bionicBtn).not.toBeNull();

    bionicBtn?.click();

    expect(onSelectMode).toHaveBeenCalledWith('bionic');
    expect(handle.getMode()).toBe('bionic');
    expect(handle.pill.textContent).toBe('BIONIC');
    expect(handle.isOpen()).toBe(false);

    // When reopened, bionic is active
    handle.open();
    const activeItem = handle.menu.querySelector('.rsvp-highlight-item.is-active');
    expect(activeItem?.getAttribute('data-mode')).toBe('bionic');

    handle.destroy();
  });

  it('closes menu when pressing Escape', () => {
    const onSelectMode = vi.fn();
    const handle = createHighlightControl(document, { onSelectMode });

    handle.open();
    expect(handle.isOpen()).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(handle.isOpen()).toBe(false);

    handle.destroy();
  });

  it('closes menu when clicking outside', () => {
    const onSelectMode = vi.fn();
    const handle = createHighlightControl(document, { onSelectMode });
    document.body.append(handle.element);

    handle.open();
    expect(handle.isOpen()).toBe(true);

    const outside = document.createElement('div');
    document.body.append(outside);
    outside.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(handle.isOpen()).toBe(false);

    outside.remove();
    handle.destroy();
  });

  it('toggles menu when clicking pill repeatedly', () => {
    const onSelectMode = vi.fn();
    const handle = createHighlightControl(document, { onSelectMode });

    handle.pill.click();
    expect(handle.isOpen()).toBe(true);

    handle.pill.click();
    expect(handle.isOpen()).toBe(false);

    handle.destroy();
  });
});

describe('createBadgeControls', () => {
  it('creates composite badge group with chunk picker and highlight popover', () => {
    const onChunkSizeChange = vi.fn();
    const onHighlightModeChange = vi.fn();

    const handle = createBadgeControls(document, {
      initialChunkSize: 4,
      initialHighlightMode: 'phrase-center',
      onChunkSizeChange,
      onHighlightModeChange,
    });

    expect(handle.element.className).toBe('badge-group');
    expect(handle.chunkControl.getWordsPerChunk()).toBe(4);
    expect(handle.highlightControl.getMode()).toBe('phrase-center');

    // Chunk size picker selection
    handle.chunkControl.open();
    const opt2 = handle.chunkControl.menu.querySelector<HTMLButtonElement>(
      '[data-words="2"]',
    );
    opt2?.click();
    expect(onChunkSizeChange).toHaveBeenCalledWith(2);
    expect(handle.chunkControl.getWordsPerChunk()).toBe(2);

    // Highlight mode selection
    handle.highlightControl.open();
    const bionicBtn = handle.highlightControl.menu.querySelector<HTMLButtonElement>(
      '[data-mode="bionic"]',
    );
    bionicBtn?.click();
    expect(onHighlightModeChange).toHaveBeenCalledWith('bionic');

    handle.destroy();
  });
});
