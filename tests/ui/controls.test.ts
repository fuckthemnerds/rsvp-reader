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
  createChunkControl,
  createHighlightControl,
  createBadgeControls,
  HIGHLIGHT_MODE_DEFS,
  clampChunkSize,
} from '../../src/ui/controls';

describe('createChunkControl', () => {
  it('initializes with default value 3 and renders unified stepper group with minus, readout, and plus buttons', () => {
    const onChange = vi.fn();
    const handle = createChunkControl(document, { onChange });

    expect(handle.getWordsPerChunk()).toBe(3);
    expect(handle.element.className).toBe('chunk-control-group');
    expect(handle.minusBtn.className).toContain('chunk-step-btn--minus');
    expect(handle.readout.className).toContain('chunk-readout');
    expect(handle.plusBtn.className).toContain('chunk-step-btn--plus');

    expect(handle.readout.textContent).toBe('3w');
    expect(handle.readout.getAttribute('aria-label')).toBe('Chunk size: 3 words');
    expect(handle.minusBtn.getAttribute('aria-label')).toBe('Decrease chunk size');
    expect(handle.plusBtn.getAttribute('aria-label')).toBe('Increase chunk size');

    handle.destroy();
  });

  it('initializes with custom initialWordsPerChunk', () => {
    const onChange = vi.fn();
    const handle = createChunkControl(document, {
      initialWordsPerChunk: 5,
      onChange,
    });

    expect(handle.getWordsPerChunk()).toBe(5);
    expect(handle.readout.textContent).toBe('5w');

    handle.destroy();
  });

  it('steps chunk size with plus and minus buttons and triggers onChange', () => {
    const onChange = vi.fn();
    const handle = createChunkControl(document, {
      initialWordsPerChunk: 3,
      onChange,
    });

    handle.plusBtn.click();
    expect(onChange).toHaveBeenCalledWith(4);
    expect(handle.getWordsPerChunk()).toBe(4);
    expect(handle.readout.textContent).toBe('4w');

    handle.minusBtn.click();
    expect(onChange).toHaveBeenCalledWith(3);
    expect(handle.getWordsPerChunk()).toBe(3);
    expect(handle.readout.textContent).toBe('3w');

    handle.destroy();
  });

  it('clamps stepping at boundaries (min 1, max 7)', () => {
    const onChange = vi.fn();
    const handle = createChunkControl(document, {
      initialWordsPerChunk: 6,
      onChange,
    });

    // Step up to 7
    handle.plusBtn.click();
    expect(onChange).toHaveBeenCalledWith(7);
    expect(handle.getWordsPerChunk()).toBe(7);

    // Step up past 7 - clamped, no new onChange call
    onChange.mockClear();
    handle.plusBtn.click();
    expect(onChange).not.toHaveBeenCalled();
    expect(handle.getWordsPerChunk()).toBe(7);
    expect(handle.readout.textContent).toBe('7w');

    // Step down all the way to 1
    handle.setWordsPerChunk(1);
    onChange.mockClear();

    handle.minusBtn.click();
    expect(onChange).not.toHaveBeenCalled();
    expect(handle.getWordsPerChunk()).toBe(1);
    expect(handle.readout.textContent).toBe('1w');

    handle.destroy();
  });

  it('allows inline numeric editing on readout click and commits on Enter', () => {
    const onChange = vi.fn();
    const handle = createChunkControl(document, {
      initialWordsPerChunk: 3,
      onChange,
    });

    handle.readout.click();
    const input = handle.getInlineInput();
    expect(input).not.toBeNull();
    expect(input?.className).toBe('chunk-inline-input');
    expect(input?.value).toBe('3');

    input!.value = '5';
    input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

    expect(handle.getInlineInput()).toBeNull();
    expect(handle.getWordsPerChunk()).toBe(5);
    expect(handle.readout.textContent).toBe('5w');
    expect(onChange).toHaveBeenCalledWith(5);

    handle.destroy();
  });

  it('commits inline numeric edit on blur', () => {
    const onChange = vi.fn();
    const handle = createChunkControl(document, {
      initialWordsPerChunk: 3,
      onChange,
    });

    handle.readout.click();
    const input = handle.getInlineInput();
    expect(input).not.toBeNull();

    input!.value = '2';
    input!.dispatchEvent(new Event('blur'));

    expect(handle.getInlineInput()).toBeNull();
    expect(handle.getWordsPerChunk()).toBe(2);
    expect(handle.readout.textContent).toBe('2w');
    expect(onChange).toHaveBeenCalledWith(2);

    handle.destroy();
  });

  it('cancels inline numeric edit on Escape without changing value or triggering onChange', () => {
    const onChange = vi.fn();
    const handle = createChunkControl(document, {
      initialWordsPerChunk: 4,
      onChange,
    });

    handle.readout.click();
    const input = handle.getInlineInput();
    expect(input).not.toBeNull();

    input!.value = '6';
    input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(handle.getInlineInput()).toBeNull();
    expect(handle.getWordsPerChunk()).toBe(4);
    expect(handle.readout.textContent).toBe('4w');
    expect(onChange).not.toHaveBeenCalled();

    handle.destroy();
  });

  it('clamps invalid or out-of-range inline numeric inputs on commit', () => {
    const onChange = vi.fn();
    const handle = createChunkControl(document, {
      initialWordsPerChunk: 3,
      onChange,
    });

    // Below min
    handle.readout.click();
    let input = handle.getInlineInput();
    input!.value = '0';
    input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(handle.getWordsPerChunk()).toBe(1);
    expect(handle.readout.textContent).toBe('1w');

    // Above max
    handle.readout.click();
    input = handle.getInlineInput();
    input!.value = '99';
    input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(handle.getWordsPerChunk()).toBe(7);
    expect(handle.readout.textContent).toBe('7w');

    // Non-numeric keeps current value
    handle.readout.click();
    input = handle.getInlineInput();
    input!.value = 'abc';
    input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(handle.getWordsPerChunk()).toBe(7);
    expect(handle.readout.textContent).toBe('7w');

    handle.destroy();
  });

  it('updates via setWordsPerChunk programmatic call with optional trigger', () => {
    const onChange = vi.fn();
    const handle = createChunkControl(document, {
      initialWordsPerChunk: 3,
      onChange,
    });

    handle.setWordsPerChunk(5);
    expect(handle.getWordsPerChunk()).toBe(5);
    expect(handle.readout.textContent).toBe('5w');
    expect(onChange).not.toHaveBeenCalled();

    handle.setWordsPerChunk(2, true);
    expect(handle.getWordsPerChunk()).toBe(2);
    expect(handle.readout.textContent).toBe('2w');
    expect(onChange).toHaveBeenCalledWith(2);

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
  it('creates composite badge group with unified chunk stepper and highlight popover', () => {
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

    // Stepper minus button steps down to 3
    handle.chunkControl.minusBtn.click();
    expect(onChunkSizeChange).toHaveBeenCalledWith(3);
    expect(handle.chunkControl.getWordsPerChunk()).toBe(3);

    // Readout inline edit steps to 5
    handle.chunkControl.readout.click();
    const inlineInput = handle.chunkControl.getInlineInput();
    expect(inlineInput).not.toBeNull();
    inlineInput!.value = '5';
    inlineInput!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(onChunkSizeChange).toHaveBeenCalledWith(5);
    expect(handle.chunkControl.getWordsPerChunk()).toBe(5);

    // Highlight mode selection
    handle.highlightControl.open();
    const uniformBtn = handle.highlightControl.menu.querySelector<HTMLButtonElement>(
      '[data-mode="uniform"]',
    );
    uniformBtn?.click();
    expect(onHighlightModeChange).toHaveBeenCalledWith('uniform');

    handle.destroy();
  });
});
