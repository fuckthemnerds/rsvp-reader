/**
 * Carbon v11 Left Sliding Navigation Sidebar.
 *
 * Consolidates Library, Chapter Context, Display & Typography,
 * and Reading Hub & Dashboard into a unified left drawer.
 */

import { iconClose, iconContext, iconDashboard, iconLibrary, iconTypography } from './icons';

export interface SidebarOptions {
  readonly onOpenLibrary: () => void;
  readonly onOpenContext: () => void;
  readonly onOpenDisplay: () => void;
  readonly onOpenDashboard?: () => void;
  readonly getCurrentBookTitle?: () => string;
}

export interface SidebarHandle {
  readonly element: HTMLElement;
  open(): void;
  close(): void;
  toggle(): boolean;
  isOpen(): boolean;
  destroy(): void;
}

export function createSidebar(doc: Document, options: SidebarOptions): SidebarHandle {
  let opened = false;

  const container = doc.createElement('div');
  container.className = 'rsvp-sidebar-wrapper';
  container.setAttribute('role', 'navigation');
  container.setAttribute('aria-label', 'Navigation sidebar');

  // Backdrop
  const backdrop = doc.createElement('div');
  backdrop.className = 'rsvp-sidebar-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');

  // Panel
  const panel = doc.createElement('aside');
  panel.className = 'rsvp-sidebar';
  panel.setAttribute('role', 'navigation');
  panel.setAttribute('aria-label', 'Navigation sidebar');

  // Header
  const header = doc.createElement('div');
  header.className = 'rsvp-sidebar-header';

  const brand = doc.createElement('div');
  brand.className = 'app-brand';
  brand.innerHTML = 'RSVP <span class="app-brand-badge">SPEED</span>';

  const closeButton = doc.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'rsvp-sidebar-close';
  closeButton.setAttribute('aria-label', 'Close sidebar');
  closeButton.title = 'Close sidebar';
  closeButton.append(iconClose());

  header.append(brand, closeButton);

  // Navigation list
  const navList = doc.createElement('ul');
  navList.className = 'rsvp-sidebar-nav';
  navList.setAttribute('role', 'list');

  interface NavItemDef {
    readonly id: string;
    readonly label: string;
    readonly icon: () => SVGSVGElement;
    readonly badge?: string;
    readonly onClick: () => void;
  }

  const navItems: readonly NavItemDef[] = [
    {
      id: 'library',
      label: 'Library',
      icon: iconLibrary,
      onClick: () => options.onOpenLibrary(),
    },
    {
      id: 'context',
      label: 'Full Chapter Context',
      icon: iconContext,
      badge: 'F',
      onClick: () => options.onOpenContext(),
    },
    {
      id: 'dashboard',
      label: 'Reading Hub & Dashboard',
      icon: iconDashboard,
      badge: 'D',
      onClick: () => options.onOpenDashboard?.(),
    },
    {
      id: 'display',
      label: 'Display & Typography',
      icon: iconTypography,
      onClick: () => options.onOpenDisplay(),
    },
  ];

  for (const item of navItems) {
    const li = doc.createElement('li');
    li.className = 'rsvp-sidebar-nav-item';

    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'rsvp-sidebar-item';
    btn.setAttribute('data-action', item.id);

    const iconEl = item.icon();
    const labelSpan = doc.createElement('span');
    labelSpan.className = 'rsvp-sidebar-label';
    labelSpan.textContent = item.label;

    btn.append(iconEl, labelSpan);

    if (item.badge) {
      const badgeSpan = doc.createElement('span');
      badgeSpan.className = 'rsvp-sidebar-badge';
      badgeSpan.textContent = item.badge;
      btn.append(badgeSpan);
    }

    btn.addEventListener('click', () => {
      item.onClick();
      close();
    });

    li.append(btn);
    navList.append(li);
  }

  // Footer (Active book info)
  const footer = doc.createElement('div');
  footer.className = 'rsvp-sidebar-footer';

  const footerLabel = doc.createElement('div');
  footerLabel.className = 'rsvp-sidebar-footer-label';
  footerLabel.textContent = 'Active Book';

  const footerTitle = doc.createElement('div');
  footerTitle.className = 'rsvp-sidebar-book-title';
  footerTitle.textContent = options.getCurrentBookTitle?.() ?? '';

  footer.append(footerLabel, footerTitle);

  panel.append(header, navList, footer);
  container.append(backdrop, panel);

  function open(): void {
    opened = true;
    container.classList.add('is-open');
    panel.classList.add('is-open');
    backdrop.classList.add('is-open');
    if (options.getCurrentBookTitle) {
      footerTitle.textContent = options.getCurrentBookTitle();
    }
  }

  function close(): void {
    opened = false;
    container.classList.remove('is-open');
    panel.classList.remove('is-open');
    backdrop.classList.remove('is-open');
  }

  function toggle(): boolean {
    if (opened) {
      close();
    } else {
      open();
    }
    return opened;
  }

  function isOpen(): boolean {
    return opened;
  }

  function destroy(): void {
    close();
    container.remove();
  }

  backdrop.addEventListener('click', () => close());
  closeButton.addEventListener('click', () => close());

  return {
    element: container,
    open,
    close,
    toggle,
    isOpen,
    destroy,
  };
}
