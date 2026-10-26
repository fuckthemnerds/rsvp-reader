// @vitest-environment jsdom
/**
 * Tests for the Carbon v11 Left Sliding Navigation Sidebar.
 */

import { describe, expect, it, vi } from 'vitest';
import { createSidebar, type SidebarOptions } from '../src/ui/sidebar';

describe('createSidebar', () => {
  function setup(optionsPartial: Partial<SidebarOptions> = {}) {
    const onOpenLibrary = vi.fn();
    const onOpenContext = vi.fn();
    const onOpenDisplay = vi.fn();
    const onOpenDashboard = vi.fn();
    const getCurrentBookTitle = vi.fn(() => 'Test Book Title');

    const options: SidebarOptions = {
      onOpenLibrary,
      onOpenContext,
      onOpenDisplay,
      onOpenDashboard,
      getCurrentBookTitle,
      ...optionsPartial,
    };

    const handle = createSidebar(document, options);
    return { handle, options };
  }

  it('renders with correct semantic structure and ARIA attributes', () => {
    const { handle } = setup();
    const el = handle.element;

    expect(el.className).toBe('rsvp-sidebar-wrapper');
    expect(el.getAttribute('role')).toBe('navigation');
    expect(el.getAttribute('aria-label')).toBe('Navigation sidebar');

    const backdrop = el.querySelector('.rsvp-sidebar-backdrop');
    expect(backdrop).not.toBeNull();

    const panel = el.querySelector('.rsvp-sidebar');
    expect(panel).not.toBeNull();

    const closeBtn = el.querySelector('.rsvp-sidebar-close');
    expect(closeBtn).not.toBeNull();
    expect(closeBtn?.getAttribute('aria-label')).toBe('Close sidebar');

    const items = el.querySelectorAll('.rsvp-sidebar-item');
    expect(items.length).toBe(4);

    const bookTitle = el.querySelector('.rsvp-sidebar-book-title');
    expect(bookTitle?.textContent).toBe('Test Book Title');

    handle.destroy();
  });

  it('toggles open and close state correctly', () => {
    const { handle } = setup();

    expect(handle.isOpen()).toBe(false);
    expect(handle.element.classList.contains('is-open')).toBe(false);

    handle.open();
    expect(handle.isOpen()).toBe(true);
    expect(handle.element.classList.contains('is-open')).toBe(true);

    const panel = handle.element.querySelector('.rsvp-sidebar');
    const backdrop = handle.element.querySelector('.rsvp-sidebar-backdrop');
    expect(panel?.classList.contains('is-open')).toBe(true);
    expect(backdrop?.classList.contains('is-open')).toBe(true);

    handle.close();
    expect(handle.isOpen()).toBe(false);
    expect(handle.element.classList.contains('is-open')).toBe(false);
    expect(panel?.classList.contains('is-open')).toBe(false);
    expect(backdrop?.classList.contains('is-open')).toBe(false);

    handle.toggle();
    expect(handle.isOpen()).toBe(true);

    handle.toggle();
    expect(handle.isOpen()).toBe(false);

    handle.destroy();
  });

  it('closes when clicking close button or backdrop', () => {
    const { handle } = setup();

    handle.open();
    expect(handle.isOpen()).toBe(true);

    const closeBtn = handle.element.querySelector<HTMLButtonElement>('.rsvp-sidebar-close');
    closeBtn?.click();
    expect(handle.isOpen()).toBe(false);

    handle.open();
    expect(handle.isOpen()).toBe(true);

    const backdrop = handle.element.querySelector<HTMLDivElement>('.rsvp-sidebar-backdrop');
    backdrop?.click();
    expect(handle.isOpen()).toBe(false);

    handle.destroy();
  });

  it('triggers menu item callbacks and closes sidebar on item click', () => {
    const { handle, options } = setup();

    handle.open();

    const libraryBtn = handle.element.querySelector<HTMLButtonElement>('[data-action="library"]');
    expect(libraryBtn).not.toBeNull();
    libraryBtn?.click();
    expect(options.onOpenLibrary).toHaveBeenCalledTimes(1);
    expect(handle.isOpen()).toBe(false);

    handle.open();
    const contextBtn = handle.element.querySelector<HTMLButtonElement>('[data-action="context"]');
    expect(contextBtn).not.toBeNull();
    contextBtn?.click();
    expect(options.onOpenContext).toHaveBeenCalledTimes(1);
    expect(handle.isOpen()).toBe(false);

    handle.open();
    const dashboardBtn = handle.element.querySelector<HTMLButtonElement>(
      '[data-action="dashboard"]',
    );
    expect(dashboardBtn).not.toBeNull();
    dashboardBtn?.click();
    expect(options.onOpenDashboard).toHaveBeenCalledTimes(1);
    expect(handle.isOpen()).toBe(false);

    handle.open();
    const displayBtn = handle.element.querySelector<HTMLButtonElement>('[data-action="display"]');
    expect(displayBtn).not.toBeNull();
    displayBtn?.click();
    expect(options.onOpenDisplay).toHaveBeenCalledTimes(1);
    expect(handle.isOpen()).toBe(false);

    handle.destroy();
  });

  it('updates book title on open', () => {
    let currentTitle = 'Initial Title';
    const { handle } = setup({
      getCurrentBookTitle: () => currentTitle,
    });

    handle.open();
    const bookTitleEl = handle.element.querySelector('.rsvp-sidebar-book-title');
    expect(bookTitleEl?.textContent).toBe('Initial Title');

    handle.close();
    currentTitle = 'Updated Book Chapter 2';
    handle.open();
    expect(bookTitleEl?.textContent).toBe('Updated Book Chapter 2');

    handle.destroy();
  });
});
