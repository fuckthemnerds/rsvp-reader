import { iconFullscreen, iconFullscreenExit, iconMenu } from './icons';

export interface TopBarOptions {
  initialTitle: string;
  onToggleMenu: () => void;
}

export interface TopBar {
  element: HTMLElement;
  setTitle(title: string): void;
  toggleFullscreen(): void;
}

export function createTopBar(doc: Document, options: TopBarOptions): TopBar {
  function toggleFullscreen(): void {
    if (!doc.fullscreenElement) {
      doc.documentElement.requestFullscreen().catch(() => {});
    } else {
      doc.exitFullscreen().catch(() => {});
    }
  }

  const topBar = doc.createElement('header');
  topBar.className = 'top-bar';

  const topBarLeft = doc.createElement('div');
  topBarLeft.className = 'top-bar-left';

  // Left Navigation Sidebar Button (Hamburger)
  const menuBtn = doc.createElement('button');
  menuBtn.type = 'button';
  menuBtn.className = 'rsvp-menu-btn';
  menuBtn.title = 'Open Menu / Sidebar (M)';
  menuBtn.setAttribute('aria-label', 'Open navigation menu');
  menuBtn.append(iconMenu());
  menuBtn.addEventListener('click', () => {
    options.onToggleMenu();
  });

  const brand = doc.createElement('div');
  brand.className = 'app-brand';
  brand.innerHTML = 'RSVP <span class="app-brand-badge">SPEED</span>';

  const divider = doc.createElement('span');
  divider.className = 'top-bar-divider';
  divider.textContent = '/';

  const headerBookTitle = doc.createElement('span');
  headerBookTitle.className = 'header-book-title';
  headerBookTitle.textContent = options.initialTitle;
  headerBookTitle.title = options.initialTitle;

  topBarLeft.append(menuBtn, brand, divider, headerBookTitle);

  const topBarRight = doc.createElement('div');
  topBarRight.className = 'top-bar-right';

  // Fullscreen Button
  const fullscreenButton = doc.createElement('button');
  fullscreenButton.type = 'button';
  fullscreenButton.className = 'rsvp-top-btn';
  fullscreenButton.title = 'Toggle Fullscreen';
  fullscreenButton.setAttribute('aria-label', 'Toggle fullscreen');
  fullscreenButton.append(iconFullscreen());
  fullscreenButton.addEventListener('click', toggleFullscreen);

  doc.addEventListener('fullscreenchange', () => {
    fullscreenButton.innerHTML = '';
    if (doc.fullscreenElement) {
      fullscreenButton.append(iconFullscreenExit());
    } else {
      fullscreenButton.append(iconFullscreen());
    }
  });

  topBarRight.append(fullscreenButton);
  topBar.append(topBarLeft, topBarRight);

  return {
    element: topBar,
    setTitle(title: string): void {
      headerBookTitle.textContent = title;
      headerBookTitle.title = title;
    },
    toggleFullscreen,
  };
}
