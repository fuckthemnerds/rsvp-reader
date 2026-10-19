import type { Chunk } from '../engine/types';
import type { ViewportHandle } from './viewport';

export interface TypographyStudio {
  readonly element: HTMLElement;
  applyPreset(name: string): void;
  setWeight(n: number): void;
  setFontFamily(name: string): void;
  setFontSize(px: number): void;
  setLetterSpacing(em: number): void;
  setReticleOffset(px: number): void;
  setContextLines(n: number): void;
  setContextLineCount(n: number): void;
  setContextChunks(previous?: Chunk | readonly Chunk[] | null, next?: Chunk | readonly Chunk[] | null): void;
  setContext(previous?: Chunk | readonly Chunk[] | null, next?: Chunk | readonly Chunk[] | null): void;
  setContextData(data?: { previous?: Chunk | readonly Chunk[] | null; next?: Chunk | readonly Chunk[] | null; count?: number }): void;
  setIrlenOverlay(name: string): void;
  setOverlay(name: string): void;
  setIrlen(name: string): void;
  toggleIrlen(name: string): void;
  toggle(): boolean;
  open(): void;
  close(): void;
  openDrawer(): void;
  closeDrawer(): void;
  toggleDrawer(): boolean;
  isOpen(): boolean;
  getContextLineCount(): number;
  destroy(): void;
}
const FONT_STACKS: Readonly<Record<string, string>> = {
  'iA Writer Quattro': '"iA Writer Quattro", "IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  'IBM Plex Sans': '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  'IBM Plex Mono': '"IBM Plex Mono", "Menlo", "DejaVu Sans Mono", monospace',
  Merriweather: '"Merriweather", Georgia, "Times New Roman", serif',
  C059: '"C059", "Century Schoolbook", Georgia, serif',
  Inglobal: '"Inglobal", "Helvetica Neue", Arial, sans-serif',
  Inter: '"Inter", system-ui, -apple-system, "Segoe UI", sans-serif',
  'JetBrains Mono': '"JetBrains Mono", "Fira Code", "Cascadia Code", monospace',
  OpenDyslexic: '"OpenDyslexic", "Comic Sans MS", cursive',
};

const PRESETS: Readonly<Record<string, { readonly bg: string; readonly fg: string; readonly accent: string }>> = {
  'IBM Carbon (g100)': { bg: '#161616', fg: '#f4f4f4', accent: '#0f62fe' },
  'IBM Carbon (g10)': { bg: '#f4f4f4', fg: '#161616', accent: '#0f62fe' },
  'Pure Dark OLED': { bg: '#000000', fg: '#e6e6e6', accent: '#7aa2f7' },
  'Warm Espresso': { bg: '#1e1a17', fg: '#e8dcc8', accent: '#d4a373' },
  'Solarized Dark': { bg: '#002b36', fg: '#839496', accent: '#268bd2' },
  'Solarized Light': { bg: '#fdf6e3', fg: '#657b83', accent: '#268bd2' },
  'Sepia Paper': { bg: '#f4ecd8', fg: '#5b4636', accent: '#8b5a2b' },
  'E-Ink High Contrast': { bg: '#ffffff', fg: '#000000', accent: '#000000' },
  Nord: { bg: '#2e3440', fg: '#d8dee9', accent: '#88c0d0' },
  Gruvbox: { bg: '#282828', fg: '#ebdbb2', accent: '#fabd2f' },
};

const IRLLEN: Readonly<Record<string, string>> = {
  none: '',
  peach: 'rgba(255, 218, 185, 0.15)',
  mint: 'rgba(152, 251, 152, 0.15)',
  parchment: 'rgba(245, 222, 179, 0.15)',
};

const TYPOGRAPHY_CSS = [
  '.rsvp-typography-studio { position: fixed; right: 1rem; top: 4.5rem; width: 340px; max-height: calc(100vh - 6rem); overflow: auto; padding: 1rem; border-radius: 14px; background: rgba(18, 18, 22, 0.97); color: #e6e6e6; box-shadow: 0 16px 48px rgba(0, 0, 0, 0.45); z-index: 30; display: none; font-family: system-ui, sans-serif; }',
  '.rsvp-typography-studio.is-open { display: block; }',
  '.rsvp-typography-studio h2 { margin: 0 0 0.75rem; font-size: 1rem; font-weight: 600; }',
  '.rsvp-typography-studio label { display: block; margin: 0.6rem 0 0.25rem; font-size: 0.78rem; opacity: 0.8; }',
  '.rsvp-typography-studio input, .rsvp-typography-studio select { width: 100%; box-sizing: border-box; background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.14); color: #fff; border-radius: 8px; padding: 0.35rem 0.5rem; font-family: inherit; font-size: 0.82rem; outline: none; }',
  '.rsvp-typography-studio input:focus, .rsvp-typography-studio select:focus { border-color: #60a5fa; }',
  '.rsvp-typography-studio select option { background: #161821; color: #fff; }',
  '.rsvp-typography-studio input[type="range"] { accent-color: #60a5fa; height: 5px; padding: 0; cursor: pointer; }',
  '.rsvp-typography-studio .rsvp-typo-row { display: flex; gap: 0.5rem; flex-wrap: wrap; }',
  '.rsvp-typography-studio button.rsvp-preset { flex: 1 1 45%; padding: 0.45rem; border: 1px solid rgba(255,255,255,0.12); border-radius: 8px; background: rgba(255,255,255,0.06); color: inherit; cursor: pointer; font-size: 0.78rem; }',
  '.rsvp-typography-studio button.rsvp-preset:hover { background: rgba(255,255,255,0.12); }',
  '.rsvp-typography-studio .rsvp-typo-close { position: absolute; top: 0.6rem; right: 0.6rem; border: 0; background: transparent; color: inherit; cursor: pointer; font-size: 1.1rem; }',
  '.rsvp-context-lines { opacity: 0.22; text-align: center; width: 100%; margin: 0.35rem 0; white-space: pre-wrap; pointer-events: none; }',
  '.rsvp-viewport::before { content: ""; position: absolute; inset: 0; pointer-events: none; z-index: 1; }',
  '.rsvp-viewport.rsvp-irlen-peach::before { background: rgba(255, 218, 185, 0.15); }',
  '.rsvp-viewport.rsvp-irlen-mint::before { background: rgba(152, 251, 152, 0.15); }',
  '.rsvp-viewport.rsvp-irlen-parchment::before { background: rgba(245, 222, 179, 0.15); }',
].join('\n');

function injectStyle(doc: Document): void {
  if (doc.querySelector('style[data-rsvp-typography]') !== null) return;
  const style = doc.createElement('style');
  style.setAttribute('data-rsvp-typography', '');
  style.textContent = TYPOGRAPHY_CSS;
  (doc.head ?? doc.documentElement).append(style);
}

function normalizeChunks(value: Chunk | readonly Chunk[] | null | undefined): Chunk[] {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? [...value] : [value as Chunk];}

function clampWeight(value: number): number {
  if (!Number.isFinite(value)) return 400;
  const clamped = Math.min(800, Math.max(300, value));
  return 300 + Math.round((clamped - 300) / 25) * 25;
}

function clampLines(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(3, Math.max(1, Math.trunc(value)));
}

export function createTypographyStudio(viewport: ViewportHandle): TypographyStudio {
  const doc = viewport.element.ownerDocument ?? document;
  injectStyle(doc);

  const root = viewport.element;
  root.style.flexDirection = 'column';

  const contextAbove = doc.createElement('div');
  contextAbove.className = 'rsvp-context-lines rsvp-context-lines--above';
  contextAbove.style.opacity = '0.22';
  const contextBelow = doc.createElement('div');
  contextBelow.className = 'rsvp-context-lines rsvp-context-lines--below';
  contextBelow.style.opacity = '0.22';
  root.prepend(contextAbove);
  root.append(contextBelow);
  let open = false;
  let weight = 400;
  let contextLineCount = 1;
  let contextAboveChunks: Chunk[] = [];
  let contextBelowChunks: Chunk[] = [];
  let irlen: string = 'none';

  const element = doc.createElement('section');
  element.className = 'rsvp-typography-studio';
  element.setAttribute('aria-label', 'Typography studio');

  const title = doc.createElement('h2');
  title.textContent = 'Typography';
  const close = doc.createElement('button');
  close.className = 'rsvp-typo-close';
  close.type = 'button';
  close.textContent = '×';
  close.addEventListener('click', () => closeStudio());
  element.append(title, close);

  const fontFamilyLabel = doc.createElement('label');
  fontFamilyLabel.textContent = 'Font family';
  const fontFamilySelect = doc.createElement('select');
  for (const family of Object.keys(FONT_STACKS)) {
    const option = doc.createElement('option');
    option.value = family;
    option.textContent = family;
    fontFamilySelect.append(option);
  }
  fontFamilySelect.value = 'iA Writer Quattro';
  element.append(fontFamilyLabel, fontFamilySelect);

  const customFontInput = doc.createElement('input');
  customFontInput.type = 'file';
  customFontInput.accept = '.ttf,.otf,.woff2,font/ttf,font/otf,font/woff2';
  customFontInput.style.display = 'none';
  customFontInput.addEventListener('change', async () => {
    const file = customFontInput.files?.[0];
    if (file && typeof FontFace !== 'undefined') {
      try {
        const familyName = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
        const buffer = await file.arrayBuffer();
        const face = new FontFace(familyName, buffer);
        await face.load();
        doc.fonts?.add(face);
        const opt = doc.createElement('option');
        opt.value = familyName;
        opt.textContent = `${familyName} (local)`;
        fontFamilySelect.append(opt);
        fontFamilySelect.value = familyName;
        root.style.fontFamily = `"${familyName}", sans-serif`;
      } catch (err) {
        alert(`Failed to load font: ${String(err)}`);
      }
    }
  });

  const customFontBtn = doc.createElement('button');
  customFontBtn.className = 'rsvp-preset';
  customFontBtn.type = 'button';
  customFontBtn.style.marginTop = '0.35rem';
  customFontBtn.style.width = '100%';
  customFontBtn.textContent = '+ Load Local Font (.ttf, .otf, .woff2)';
  customFontBtn.addEventListener('click', () => customFontInput.click());
  element.append(customFontBtn, customFontInput);

  const weightLabel = doc.createElement('label');
  weightLabel.textContent = 'Font weight';
  const weightInput = doc.createElement('input');
  weightInput.type = 'range';
  weightInput.min = '300';
  weightInput.max = '800';
  weightInput.step = '25';
  weightInput.value = '400';
  weightInput.addEventListener('input', () => setWeight(Number(weightInput.value)));
  element.append(weightLabel, weightInput);

  const fontSizeLabel = doc.createElement('label');
  fontSizeLabel.textContent = 'Font size (px)';
  const fontSizeInput = doc.createElement('input');
  fontSizeInput.type = 'number';
  fontSizeInput.min = '12';
  fontSizeInput.max = '120';
  fontSizeInput.value = '48';
  fontSizeInput.addEventListener('input', () => setFontSize(Number(fontSizeInput.value)));
  element.append(fontSizeLabel, fontSizeInput);

  const letterSpacingLabel = doc.createElement('label');
  letterSpacingLabel.textContent = 'Letter spacing (em)';
  const letterSpacingInput = doc.createElement('input');
  letterSpacingInput.type = 'number';
  letterSpacingInput.min = '-0.1';
  letterSpacingInput.max = '0.5';
  letterSpacingInput.step = '0.01';
  letterSpacingInput.value = '0';
  letterSpacingInput.addEventListener('input', () => setLetterSpacing(Number(letterSpacingInput.value)));
  element.append(letterSpacingLabel, letterSpacingInput);

  const reticleLabel = doc.createElement('label');
  reticleLabel.textContent = 'ORP reticle offset (px)';
  const reticleInput = doc.createElement('input');
  reticleInput.type = 'number';
  reticleInput.min = '-40';
  reticleInput.max = '40';
  reticleInput.step = '1';
  reticleInput.value = '0';
  reticleInput.addEventListener('input', () => setReticleOffset(Number(reticleInput.value)));
  element.append(reticleLabel, reticleInput);

  const contextLabel = doc.createElement('label');
  contextLabel.textContent = 'Dimmed context lines';
  const contextSelect = doc.createElement('select');
  for (const count of [1, 2, 3]) {
    const option = doc.createElement('option');
    option.value = String(count);
    option.textContent = String(count);
    contextSelect.append(option);
  }
  contextSelect.value = '1';
  contextSelect.addEventListener('change', () => setContextLines(Number(contextSelect.value)));
  element.append(contextLabel, contextSelect);

  const irlenLabel = doc.createElement('label');
  irlenLabel.textContent = 'Irlen overlay';
  const irlenSelect = doc.createElement('select');
  for (const name of ['none', 'peach', 'mint', 'parchment']) {
    const option = doc.createElement('option');
    option.value = name;
    option.textContent = name.charAt(0).toUpperCase() + name.slice(1);
    irlenSelect.append(option);
  }
  irlenSelect.addEventListener('change', () => setIrlenOverlay(irlenSelect.value));
  element.append(irlenLabel, irlenSelect);

  const presetLabel = doc.createElement('label');
  presetLabel.textContent = 'Presets';
  const presetRow = doc.createElement('div');
  presetRow.className = 'rsvp-typo-row';
  for (const name of Object.keys(PRESETS)) {
    const button = doc.createElement('button');
    button.className = 'rsvp-preset';
    button.type = 'button';
    button.textContent = name;
    button.addEventListener('click', () => applyPreset(name));
    presetRow.append(button);
  }
  element.append(presetLabel, presetRow);

  function setRootVar(name: string, value: string): void {
    root.style.setProperty(name, value);
  }

  function renderContext(): void {
    const aboveLines = contextAboveChunks.slice(-contextLineCount).map((chunk) => chunk.text);
    const belowLines = contextBelowChunks.slice(0, contextLineCount).map((chunk) => chunk.text);
    contextAbove.textContent = aboveLines.join('\n');
    contextBelow.textContent = belowLines.join('\n');
  }

  function setFontFamily(name: string): void {
    const stack = FONT_STACKS[name];
    if (stack !== undefined) {
      root.style.fontFamily = stack;
    } else {
      root.style.fontFamily = `"${name}", system-ui, sans-serif`;
    }
  }

  function setWeight(n: number): void {
    weight = clampWeight(n);
    weightInput.value = String(weight);
    setRootVar('--rsvp-weight', String(weight));
    root.style.fontWeight = String(weight);
    root.style.fontVariationSettings = `'wght' ${weight}`;
  }

  function setFontSize(px: number): void {
    if (!Number.isFinite(px)) return;
    const size = Math.min(120, Math.max(12, px));
    fontSizeInput.value = String(size);
    root.style.fontSize = `${size}px`;
  }

  function setLetterSpacing(em: number): void {
    if (!Number.isFinite(em)) return;
    const value = Math.min(0.5, Math.max(-0.1, em));
    letterSpacingInput.value = String(value);
    root.style.letterSpacing = `${value}em`;
  }

  function setReticleOffset(px: number): void {
    if (!Number.isFinite(px)) return;
    const value = Math.min(40, Math.max(-40, px));
    reticleInput.value = String(value);
    viewport.setReticleOffset(value);
  }

  function setContextLines(n: number): void {
    contextLineCount = clampLines(n);
    contextSelect.value = String(contextLineCount);
    renderContext();
  }

  function setContextChunks(previous?: Chunk | readonly Chunk[] | null, next?: Chunk | readonly Chunk[] | null): void {
    contextAboveChunks = normalizeChunks(previous ?? undefined);
    contextBelowChunks = normalizeChunks(next ?? undefined);
    renderContext();
  }

  function setIrlenOverlay(name: string): void {
    const normalized = name.trim().toLowerCase();
    const key = normalized === 'peach' || normalized === 'mint' || normalized === 'parchment' ? normalized : 'none';
    irlen = key;
    irlenSelect.value = key === 'none' ? 'none' : key;
    root.classList.remove('rsvp-irlen-peach', 'rsvp-irlen-mint', 'rsvp-irlen-parchment');
    if (key !== 'none') root.classList.add(`rsvp-irlen-${key}`);
    if (IRLLEN[key] !== undefined && IRLLEN[key] !== '') {
      setRootVar('--rsvp-irlen', IRLLEN[key]);
    } else {
      root.style.removeProperty('--rsvp-irlen');
    }
  }

  function applyPreset(name: string): void {
    const preset = PRESETS[name];
    if (preset === undefined) return;
    const docEl = doc.documentElement;
    docEl.style.setProperty('--rsvp-bg', preset.bg);
    docEl.style.setProperty('--rsvp-fg', preset.fg);
    docEl.style.setProperty('--rsvp-accent', preset.accent);
    if (doc.body) {
      doc.body.style.backgroundColor = preset.bg;
      doc.body.style.color = preset.fg;
    }
    root.style.backgroundColor = 'transparent';
    root.style.color = preset.fg;
    setRootVar('--rsvp-accent', preset.accent);
  }

  function openStudio(): void {
    open = true;
    element.classList.add('is-open');
  }

  function closeStudio(): void {
    open = false;
    element.classList.remove('is-open');
  }

  function toggleStudio(): boolean {
    if (open) closeStudio();
    else openStudio();
    return open;
  }

  // Initial defaults.
  setFontFamily('iA Writer Quattro');
  setWeight(400);
  setFontSize(48);
  setLetterSpacing(0);
  setReticleOffset(0);
  setContextLines(1);
  setIrlenOverlay('none');
  applyPreset('IBM Carbon (g100)');

  return {
    element,
    applyPreset,
    setWeight,
    setFontFamily,
    setFontSize,
    setLetterSpacing,
    setReticleOffset,
    setContextLines,
    setContextLineCount: setContextLines,
    setContextChunks,
    setContext: setContextChunks,
    setContextData: (data?: { previous?: Chunk | readonly Chunk[] | null; next?: Chunk | readonly Chunk[] | null; count?: number }) => {
      if (data?.count !== undefined) setContextLines(data.count);
      setContextChunks(data?.previous, data?.next);
    },
    setIrlenOverlay,
    setOverlay: setIrlenOverlay,
    setIrlen: setIrlenOverlay,
    toggleIrlen: setIrlenOverlay,
    toggle: toggleStudio,
    open: openStudio,
    close: closeStudio,
    openDrawer: openStudio,
    closeDrawer: closeStudio,
    toggleDrawer: toggleStudio,
    isOpen: () => open,
    getContextLineCount: () => contextLineCount,
    destroy: () => {
      contextAbove.remove();
      contextBelow.remove();
      element.remove();
    },  };
}
