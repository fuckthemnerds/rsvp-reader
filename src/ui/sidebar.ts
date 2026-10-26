/**
 * Carbon v11 Left Sliding Navigation Sidebar.
 *
 * Consolidates Library, Chapter Context, Display & Typography,
 * and Reading Hub & Dashboard into a unified left drawer with
 * hierarchical drill-down subpanel support.
 */

import {
  iconArrowLeft,
  iconClose,
  iconContext,
  iconDashboard,
  iconLibrary,
  iconTypography,
} from './icons';

export interface SidebarOptions {
  readonly onOpenLibrary: () => void;
  readonly onOpenContext: () => void;
  readonly onOpenDisplay?: () => void;
  readonly onOpenDashboard?: () => void;
  readonly getCurrentBookTitle?: () => string;
  readonly typographyContent?: HTMLElement;
}

export interface SidebarHandle {
  readonly element: HTMLElement;
  open(): void;
  close(): void;
  toggle(): boolean;
  isOpen(): boolean;
  showSubpanel(name: string, content?: HTMLElement): void;
  showMain(): void;
  getSubview(): string;
  destroy(): void;
}

export function createSidebar(doc: Document, options: SidebarOptions): SidebarHandle {
  let opened = false;
  let subview: 'main' | 'typography' | string = 'main';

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

  // Main Header (Brand)
  const headerMain = doc.createElement('div');
  headerMain.className = 'rsvp-sidebar-header-main';

  const brand = doc.createElement('div');
  brand.className = 'app-brand';
  brand.innerHTML = 'RSVP <span class="app-brand-badge">SPEED</span>';
  headerMain.append(brand);

  // Subpanel Header (< Back to Menu + Title)
  const headerSubpanel = doc.createElement('div');
  headerSubpanel.className = 'rsvp-sidebar-header-subpanel';
  headerSubpanel.style.display = 'none';

  const backButton = doc.createElement('button');
  backButton.type = 'button';
  backButton.className = 'rsvp-sidebar-back';
  backButton.setAttribute('data-action', 'back');
  backButton.setAttribute('aria-label', 'Back to Menu');
  backButton.title = 'Back to Menu';

  const backText = doc.createElement('span');
  backText.className = 'rsvp-sidebar-back-text';
  backText.textContent = '< Back to Menu';
  backButton.append(iconArrowLeft(), backText);

  const subpanelTitle = doc.createElement('span');
  subpanelTitle.className = 'rsvp-sidebar-subpanel-title';

  headerSubpanel.append(backButton, subpanelTitle);

  // Close Button
  const closeButton = doc.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'rsvp-sidebar-close';
  closeButton.setAttribute('aria-label', 'Close sidebar');
  closeButton.title = 'Close sidebar';
  closeButton.append(iconClose());

  header.append(headerMain, headerSubpanel, closeButton);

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
      onClick: () => {
        showSubpanel('Display & Typography', options.typographyContent);
        options.onOpenDisplay?.();
      },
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
      if (item.id === 'display') {
        item.onClick();
        // Do not close sidebar for hierarchical subpanel
      } else {
        item.onClick();
        close();
      }
    });

    li.append(btn);
    navList.append(li);
  }

  // Subpanel Body Container
  const subpanelContainer = doc.createElement('div');
  subpanelContainer.className = 'rsvp-sidebar-subpanel';
  subpanelContainer.style.display = 'none';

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

  panel.append(header, navList, subpanelContainer, footer);
  container.append(backdrop, panel);

  function showMain(): void {
    subview = 'main';
    headerMain.style.display = 'flex';
    headerSubpanel.style.display = 'none';
    navList.style.display = '';
    footer.style.display = '';
    subpanelContainer.style.display = 'none';
  }

  function showSubpanel(name: string, content?: HTMLElement): void {
    const isTypo = name.toLowerCase().includes('typo') || name.toLowerCase().includes('display');
    subview = isTypo ? 'typography' : name;

    headerMain.style.display = 'none';
    headerSubpanel.style.display = 'flex';
    subpanelTitle.textContent = name;

    navList.style.display = 'none';
    footer.style.display = 'none';
    subpanelContainer.style.display = 'block';

    if (content) {
      subpanelContainer.innerHTML = '';
      subpanelContainer.append(content);
    }
  }

  function open(): void {
    opened = true;
    showMain();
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
    showMain();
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

  function getSubview(): string {
    return subview;
  }

  function destroy(): void {
    close();
    container.remove();
  }

  backdrop.addEventListener('click', () => close());
  closeButton.addEventListener('click', () => close());
  backButton.addEventListener('click', () => showMain());

  return {
    element: container,
    open,
    close,
    toggle,
    isOpen,
    showSubpanel,
    showMain,
    getSubview,
    destroy,
  };
}
