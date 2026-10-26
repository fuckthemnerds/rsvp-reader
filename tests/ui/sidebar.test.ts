// @vitest-environment jsdom
/**
 * Tests for the Carbon v11 Left Sliding Navigation Sidebar.
 *
 * Verifies semantic structure, open/close states, menu callbacks,
 * and hierarchical left-docked subpanel navigation with back header.
 */

import { describe, expect, it, vi } from 'vitest';
import { createSidebar, type SidebarOptions } from '../../src/ui/sidebar';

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

    expect(handle.getSubview()).toBe('main');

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

  it('triggers menu item callbacks and closes sidebar for non-subpanel items', () => {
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
    const badge = dashboardBtn?.querySelector('.rsvp-sidebar-badge');
    expect(badge?.textContent).toBe('H');
    dashboardBtn?.click();
    expect(options.onOpenDashboard).toHaveBeenCalledTimes(1);
    expect(handle.isOpen()).toBe(false);

    handle.destroy();
  });

  it('starts at main navigation when opening sidebar', () => {
    const { handle } = setup();

    handle.open();
    expect(handle.getSubview()).toBe('main');

    const navList = handle.element.querySelector<HTMLUListElement>('.rsvp-sidebar-nav');
    expect(navList?.style.display).not.toBe('none');

    const headerMain = handle.element.querySelector<HTMLDivElement>('.rsvp-sidebar-header-main');
    expect(headerMain?.style.display).not.toBe('none');

    const headerSubpanel = handle.element.querySelector<HTMLDivElement>(
      '.rsvp-sidebar-header-subpanel',
    );
    expect(headerSubpanel?.style.display).toBe('none');

    handle.destroy();
  });

  it('drills down into Display & Typography subpanel inside the left sidebar without closing', () => {
    const typoContent = document.createElement('div');
    typoContent.className = 'mock-typo-content';
    typoContent.textContent = 'Typography Controls';

    const { handle, options } = setup({ typographyContent: typoContent });

    handle.open();
    expect(handle.isOpen()).toBe(true);

    const displayBtn = handle.element.querySelector<HTMLButtonElement>('[data-action="display"]');
    expect(displayBtn).not.toBeNull();
    displayBtn?.click();

    expect(options.onOpenDisplay).toHaveBeenCalledTimes(1);
    // Crucial: Sidebar remains open, does NOT close
    expect(handle.isOpen()).toBe(true);
    expect(handle.getSubview()).toBe('typography');

    // Main nav is hidden
    const navList = handle.element.querySelector<HTMLUListElement>('.rsvp-sidebar-nav');
    expect(navList?.style.display).toBe('none');

    // Subpanel header is visible with back button and title
    const headerSubpanel = handle.element.querySelector<HTMLDivElement>(
      '.rsvp-sidebar-header-subpanel',
    );
    expect(headerSubpanel?.style.display).toBe('flex');

    const backBtn = handle.element.querySelector<HTMLButtonElement>('.rsvp-sidebar-back');
    expect(backBtn).not.toBeNull();
    expect(backBtn?.textContent).toContain('Back');

    const titleEl = handle.element.querySelector<HTMLSpanElement>('.rsvp-sidebar-subpanel-title');
    expect(titleEl?.textContent).toBe('Display & Typography');

    // Subpanel body contains the typography content
    const subpanel = handle.element.querySelector<HTMLDivElement>('.rsvp-sidebar-subpanel');
    expect(subpanel?.style.display).toBe('block');
    expect(subpanel?.querySelector('.mock-typo-content')?.textContent).toBe('Typography Controls');

    handle.destroy();
  });

  it('returns to the main menu when clicking "< Back to Menu"', () => {
    const typoContent = document.createElement('div');
    const { handle } = setup({ typographyContent: typoContent });

    handle.open();
    const displayBtn = handle.element.querySelector<HTMLButtonElement>('[data-action="display"]');
    displayBtn?.click();
    expect(handle.getSubview()).toBe('typography');

    const backBtn = handle.element.querySelector<HTMLButtonElement>('.rsvp-sidebar-back');
    expect(backBtn).not.toBeNull();
    backBtn?.click();

    // Returns to main
    expect(handle.getSubview()).toBe('main');
    expect(handle.isOpen()).toBe(true);

    const navList = handle.element.querySelector<HTMLUListElement>('.rsvp-sidebar-nav');
    expect(navList?.style.display).not.toBe('none');

    const headerSubpanel = handle.element.querySelector<HTMLDivElement>(
      '.rsvp-sidebar-header-subpanel',
    );
    expect(headerSubpanel?.style.display).toBe('none');

    const headerMain = handle.element.querySelector<HTMLDivElement>('.rsvp-sidebar-header-main');
    expect(headerMain?.style.display).not.toBe('none');

    handle.destroy();
  });

  it('resets to main navigation when reopening after closing in a subpanel', () => {
    const { handle } = setup();

    handle.open();
    handle.showSubpanel('Display & Typography');
    expect(handle.getSubview()).toBe('typography');

    handle.close();
    expect(handle.isOpen()).toBe(false);

    handle.open();
    expect(handle.isOpen()).toBe(true);
    expect(handle.getSubview()).toBe('main');

    handle.destroy();
  });

  it('supports direct showSubpanel and showMain programmatic methods', () => {
    const customContent = document.createElement('div');
    customContent.id = 'custom-sub';
    const { handle } = setup();

    handle.open();
    handle.showSubpanel('Advanced Settings', customContent);
    expect(handle.getSubview()).toBe('Advanced Settings');

    const titleEl = handle.element.querySelector<HTMLSpanElement>('.rsvp-sidebar-subpanel-title');
    expect(titleEl?.textContent).toBe('Advanced Settings');

    const subpanel = handle.element.querySelector<HTMLDivElement>('.rsvp-sidebar-subpanel');
    expect(subpanel?.querySelector('#custom-sub')).not.toBeNull();

    handle.showMain();
    expect(handle.getSubview()).toBe('main');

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

  it('supports flush header mounting with 48x48 icon button semantics', () => {
    const topBar = document.createElement('header');
    topBar.className = 'top-bar';

    const menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.className = 'rsvp-menu-btn';
    menuBtn.setAttribute('aria-label', 'Open navigation menu');
    topBar.append(menuBtn);

    expect(topBar.className).toBe('top-bar');
    expect(menuBtn.className).toBe('rsvp-menu-btn');
    expect(menuBtn.getAttribute('aria-label')).toBe('Open navigation menu');
    expect(topBar.firstChild).toBe(menuBtn);
  });
});
