// @vitest-environment jsdom
/**
 * Tests for the RSVP Controls Component.
 *
 * Verifies chunk size direct numeric input (1-7), clamping behavior,
 * and highlight mode popover menu listing all 5 modes with active indicators.
 */

import { describe, expect, it, vi } from 'vitest';
import {
  createChunkControl,
  createHighlightControl,
  createBadgeControls,
  HIGHLIGHT_MODE_DEFS,
  clampChunkSize,
} from '../../src/ui/controls';

describe('createChunkControl', () => {
  it('initializes with default value 3 and renders input and pill', () => {
    const onChange = vi.fn();
    const handle = createChunkControl(document, { onChange });

    expect(handle.getWordsPerChunk()).toBe(3);
    expect(handle.input.value).toBe('3');
    expect(handle.input.type).toBe('number');
    expect(handle.input.min).toBe('1');
    expect(handle.input.max).toBe('7');
    expect(handle.pill.textContent).toBe('3w');

    handle.destroy();
  });

  it('initializes with custom initialWordsPerChunk', () => {
    const onChange = vi.fn();
    const handle = createChunkControl(document, {
      initialWordsPerChunk: 5,
      onChange,
    });

    expect(handle.getWordsPerChunk()).toBe(5);
    expect(handle.input.value).toBe('5');
    expect(handle.pill.textContent).toBe('5w');

    handle.destroy();
  });

  it('updates chunk size and triggers onChange when user inputs valid number 1-7', () => {
    const onChange = vi.fn();
    const handle = createChunkControl(document, { onChange });

    handle.input.value = '4';
    handle.input.dispatchEvent(new Event('input'));

    expect(onChange).toHaveBeenCalledWith(4);
    expect(handle.getWordsPerChunk()).toBe(4);
    expect(handle.pill.textContent).toBe('4w');

    handle.input.value = '7';
    handle.input.dispatchEvent(new Event('change'));

    expect(onChange).toHaveBeenCalledWith(7);
    expect(handle.getWordsPerChunk()).toBe(7);
    expect(handle.pill.textContent).toBe('7w');

    handle.destroy();
  });

  it('clamps invalid or out-of-bounds numbers to range 1-7', () => {
    const onChange = vi.fn();
    const handle = createChunkControl(document, { onChange });

    // Below min
    handle.input.value = '0';
    handle.input.dispatchEvent(new Event('change'));
    expect(handle.getWordsPerChunk()).toBe(1);
    expect(handle.input.value).toBe('1');
    expect(handle.pill.textContent).toBe('1w');

    // Negative
    handle.input.value = '-5';
    handle.input.dispatchEvent(new Event('change'));
    expect(handle.getWordsPerChunk()).toBe(1);
    expect(handle.input.value).toBe('1');

    // Above max
    handle.input.value = '9';
    handle.input.dispatchEvent(new Event('change'));
    expect(handle.getWordsPerChunk()).toBe(7);
    expect(handle.input.value).toBe('7');
    expect(handle.pill.textContent).toBe('7w');

    // Non-numeric
    handle.input.value = 'abc';
    handle.input.dispatchEvent(new Event('blur'));
    expect(handle.getWordsPerChunk()).toBe(7);
    expect(handle.input.value).toBe('7');

    handle.destroy();
  });

  it('cycles chunk size 1-7 on pill click', () => {
    const onChange = vi.fn();
    const handle = createChunkControl(document, {
      initialWordsPerChunk: 6,
      onChange,
    });

    handle.pill.click();
    expect(onChange).toHaveBeenCalledWith(7);
    expect(handle.getWordsPerChunk()).toBe(7);
    expect(handle.input.value).toBe('7');

    // Wraps back to 1
    handle.pill.click();
    expect(onChange).toHaveBeenCalledWith(1);
    expect(handle.getWordsPerChunk()).toBe(1);
    expect(handle.input.value).toBe('1');

    handle.destroy();
  });

  it('handles Enter key on input by blurring', () => {
    const onChange = vi.fn();
    const handle = createChunkControl(document, { onChange });

    handle.input.value = '2';
    const blurSpy = vi.spyOn(handle.input, 'blur');

    handle.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(blurSpy).toHaveBeenCalled();
    expect(handle.getWordsPerChunk()).toBe(2);

    handle.destroy();
  });

  it('clamps values correctly with clampChunkSize utility', () => {
    expect(clampChunkSize(1)).toBe(1);
    expect(clampChunkSize(7)).toBe(7);
    expect(clampChunkSize(0)).toBe(1);
    expect(clampChunkSize(8)).toBe(7);
    expect(clampChunkSize(-10)).toBe(1);
    expect(clampChunkSize(100)).toBe(7);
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

  it('opens menu on pill click and displays all 5 highlight modes with descriptions', () => {
    const onSelectMode = vi.fn();
    const handle = createHighlightControl(document, { onSelectMode });

    handle.pill.click();
    expect(handle.isOpen()).toBe(true);
    expect(handle.menu.style.display).not.toBe('none');

    const items = handle.menu.querySelectorAll<HTMLButtonElement>('.rsvp-highlight-item');
    expect(items.length).toBe(5);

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
  it('creates composite badge group with chunk numeric input and highlight popover', () => {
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

    handle.chunkControl.input.value = '2';
    handle.chunkControl.input.dispatchEvent(new Event('input'));
    expect(onChunkSizeChange).toHaveBeenCalledWith(2);

    handle.highlightControl.open();
    const uniformBtn = handle.highlightControl.menu.querySelector<HTMLButtonElement>(
      '[data-mode="uniform"]',
    );
    uniformBtn?.click();
    expect(onHighlightModeChange).toHaveBeenCalledWith('uniform');

    handle.destroy();
  });
});
