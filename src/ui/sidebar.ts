/**
 * Carbon v11 Left Sliding Navigation Sidebar.
 *
 * Consolidates Library, Chapter Context, Display & Typography,
 * and Dashboard into a unified left drawer with
 * hierarchical drill-down subpanel support.
 */

import {
  iconAdd,
  iconArrowLeft,
  iconClose,
  iconContext,
  iconDashboard,
  iconDownload,
  iconLibrary,
  iconNote,
  iconTypography,
} from './icons';
import { getAppSetting, setAppSetting, type Annotation, type HighlightColor } from '../storage/db';
import type { SourceLocator } from '../engine/types';

export interface DraftAnnotation {
  readonly startToken: number;
  readonly endToken: number;
  readonly locator: SourceLocator;
  readonly selectedText: string;
  readonly color?: HighlightColor;
  readonly note?: string;
}

export interface NotesPanelOptions {
  readonly annotations: readonly Annotation[];
  readonly onJump: (annotation: Annotation) => void;
  readonly onAddAnnotation?: (draft: {
    startToken: number;
    endToken: number;
    locator: SourceLocator;
    color: HighlightColor;
    note?: string;
    selectedText: string;
  }) => Promise<void> | void;
  readonly onEdit?: (annotation: Annotation) => void;
  readonly onDelete?: (annotation: Annotation) => void;
  readonly onExport?: () => void;
  readonly onRequestAddNote?: () => void;
}

export interface NotesPanelHandle {
  readonly element: HTMLElement;
  update(annotations: readonly Annotation[]): void;
  openComposer(draft: DraftAnnotation): void;
  closeComposer(): void;
}

export interface SidebarOptions {
  readonly onOpenLibrary: () => void;
  readonly onOpenContext: () => void;
  readonly onOpenDisplay?: () => void;
  readonly onOpenDashboard?: () => void;
  readonly onOpenNotes?: () => void;
  readonly onSaveSyncFolder?: (path: string) => Promise<void> | void;
  readonly onBrowseSyncFolder?: () => Promise<string | null>;
  readonly getCurrentBookTitle?: () => string;
  readonly typographyContent?: HTMLElement;
  readonly notesContent?: HTMLElement;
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
  setNotesContent(content: HTMLElement): void;
}

export interface ConfirmDialogOptions {
  readonly title: string;
  readonly message: string;
  readonly confirmText?: string;
  readonly cancelText?: string;
  readonly confirmVariant?: 'primary' | 'danger';
  readonly onConfirm: () => void | Promise<void>;
  readonly onCancel?: () => void;
}

/**
 * Display an interactive Carbon confirmation dialog modal.
 */
export function showConfirmDialog(
  container: HTMLElement,
  options: ConfirmDialogOptions,
): void {
  const doc = container.ownerDocument || document;
  const existing = container.querySelector('.rsvp-confirm-dialog-backdrop');
  existing?.remove();

  const backdrop = doc.createElement('div');
  backdrop.className = 'rsvp-confirm-dialog-backdrop';

  const dialog = doc.createElement('div');
  dialog.className = 'rsvp-confirm-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'rsvp-confirm-dialog-title');

  const titleEl = doc.createElement('h3');
  titleEl.id = 'rsvp-confirm-dialog-title';
  titleEl.className = 'rsvp-confirm-dialog__title';
  titleEl.textContent = options.title;

  const messageEl = doc.createElement('p');
  messageEl.className = 'rsvp-confirm-dialog__message';
  messageEl.textContent = options.message;

  const actions = doc.createElement('div');
  actions.className = 'rsvp-confirm-dialog__actions';

  const cancelBtn = doc.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'rsvp-confirm-dialog__btn rsvp-confirm-dialog__btn--cancel';
  cancelBtn.setAttribute('data-action', 'dialog-cancel');
  cancelBtn.textContent = options.cancelText ?? 'Cancel';

  const confirmBtn = doc.createElement('button');
  confirmBtn.type = 'button';
  const variantClass =
    options.confirmVariant === 'danger'
      ? 'rsvp-confirm-dialog__btn--danger'
      : 'rsvp-confirm-dialog__btn--primary';
  confirmBtn.className = `rsvp-confirm-dialog__btn ${variantClass}`;
  confirmBtn.setAttribute('data-action', 'dialog-confirm');
  confirmBtn.textContent = options.confirmText ?? 'Confirm';

  function closeDialog(): void {
    backdrop.remove();
    doc.removeEventListener('keydown', handleKey);
  }

  function handleKey(ev: KeyboardEvent): void {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closeDialog();
      options.onCancel?.();
    }
  }

  cancelBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    closeDialog();
    options.onCancel?.();
  });

  confirmBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    closeDialog();
    void options.onConfirm();
  });

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) {
      closeDialog();
      options.onCancel?.();
    }
  });

  actions.append(cancelBtn, confirmBtn);
  dialog.append(titleEl, messageEl, actions);
  backdrop.append(dialog);
  container.append(backdrop);
  doc.addEventListener('keydown', handleKey);
  cancelBtn.focus();
}

let mockDirectoryPicker: (() => Promise<string | null>) | null = null;

export function setMockDirectoryPicker(fn: (() => Promise<string | null>) | null): void {
  mockDirectoryPicker = fn;
}

/**
 * Directory picker dialog helper.
 * Attempts Tauri dialog plugin, Tauri invoke, or falls back to web file input / prompt.
 */
export async function pickSyncDirectory(doc?: Document): Promise<string | null> {
  if (mockDirectoryPicker) {
    return await mockDirectoryPicker();
  }

  try {
    const dialogMod = (await import('@tauri-apps/plugin-dialog')) as {
      open?: (options: { title?: string; directory?: boolean; multiple?: boolean }) => Promise<string | string[] | null>;
    };
    if (typeof dialogMod?.open === 'function') {
      const res = await dialogMod.open({ title: 'Select Syncthing Sync Folder', directory: true, multiple: false });
      if (typeof res === 'string') return res;
      if (Array.isArray(res) && res.length > 0 && typeof res[0] === 'string') return res[0];
      return null;
    }
  } catch {
    // ignore
  }

  try {
    const coreMod = await import('@tauri-apps/api/core');
    if (typeof coreMod?.invoke === 'function') {
      const res = await coreMod.invoke<string | string[] | null>('plugin:dialog|open', {
        options: { title: 'Select Syncthing Sync Folder', directory: true, multiple: false },
      });
      if (typeof res === 'string') return res;
      if (Array.isArray(res) && res.length > 0 && typeof res[0] === 'string') return res[0];
    }
  } catch {
    // ignore
  }

  if (typeof window !== 'undefined' && 'showDirectoryPicker' in window) {
    try {
      const handle = await (window as unknown as { showDirectoryPicker: () => Promise<{ name: string }> }).showDirectoryPicker();
      if (handle?.name) return handle.name;
    } catch {
      return null;
    }
  }

  const documentObj = doc ?? (typeof document !== 'undefined' ? document : null);
  if (documentObj) {
    return new Promise<string | null>((resolve) => {
      const input = documentObj.createElement('input');
      input.type = 'file';
      input.setAttribute('webkitdirectory', '');
      input.setAttribute('directory', '');
      input.style.display = 'none';

      input.addEventListener('change', () => {
        const file = input.files?.[0];
        input.remove();
        if (file) {
          const pathParts = file.webkitRelativePath.split('/');
          if (pathParts.length > 0 && pathParts[0]) {
            resolve(pathParts[0]);
            return;
          }
        }
        resolve(null);
      });

      documentObj.body?.append(input);
      try {
        input.click();
      } catch {
        input.remove();
        if (typeof window !== 'undefined' && typeof window.prompt === 'function') {
          const res = window.prompt('Enter Syncthing directory path:');
          resolve(res ? res.trim() : null);
        } else {
          resolve(null);
        }
      }
    });
  }

  return null;
}

export function createNotesPanel(doc: Document, options: NotesPanelOptions): NotesPanelHandle {
  const container = doc.createElement('div');
  container.className = 'rsvp-notes-panel';

  let currentAnnotations = options.annotations;
  let activeComposerDraft: DraftAnnotation | null = null;
  let editingAnnoId: string | null = null;

  const HIGHLIGHT_COLORS: readonly HighlightColor[] = [
    'yellow',
    'green',
    'blue',
    'pink',
    'purple',
  ];

  function requestConfirm(
    title: string,
    message: string,
    onConfirm: () => void,
  ): void {
    showConfirmDialog(container, {
      title,
      message,
      confirmText: 'Delete',
      confirmVariant: 'danger',
      onConfirm,
    });
  }

  function render(): void {
    container.innerHTML = '';

    const active = currentAnnotations
      .filter((a) => a.deletedAt === undefined)
      .sort((a, b) => a.startToken - b.startToken || a.createdAt - b.createdAt);

    // Top action bar
    const topBar = doc.createElement('div');
    topBar.className = 'rsvp-notes-panel__actions';

    const addBtn = doc.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'rsvp-notes-btn rsvp-notes-btn--primary rsvp-notes-add-btn';
    addBtn.setAttribute('data-action', 'add-note');
    addBtn.title = 'Add note at current position';
    addBtn.append(iconAdd());
    const addText = doc.createElement('span');
    addText.textContent = 'Add Note';
    addBtn.append(addText);
    addBtn.addEventListener('click', () => {
      options.onRequestAddNote?.();
    });

    const exportWrap = doc.createElement('div');
    exportWrap.className = 'rsvp-notes-export-wrap';

    const exportBtn = doc.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'rsvp-notes-export-btn';
    exportBtn.setAttribute('data-action', 'export-markdown');
    exportBtn.title = 'Export notes to Markdown file';
    exportBtn.append(iconDownload());
    const exportText = doc.createElement('span');
    exportText.textContent = 'Export to Markdown';
    exportBtn.append(exportText);
    exportBtn.addEventListener('click', () => {
      options.onExport?.();
    });
    exportWrap.append(exportBtn);

    topBar.append(addBtn, exportWrap);
    container.append(topBar);

    // Composer box if active
    if (activeComposerDraft !== null) {
      const draft = activeComposerDraft;
      const composer = doc.createElement('div');
      composer.className = 'rsvp-notes-composer';
      composer.setAttribute('data-action', 'new-note-composer');

      const compHeader = doc.createElement('div');
      compHeader.className = 'rsvp-notes-composer__header';

      const compTitle = doc.createElement('span');
      compTitle.className = 'rsvp-notes-composer__title';
      compTitle.textContent = `New Note (Tokens ${draft.startToken + 1}–${draft.endToken + 1})`;

      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'rsvp-notes-composer__close';
      closeBtn.setAttribute('aria-label', 'Cancel note');
      closeBtn.title = 'Cancel note';
      closeBtn.textContent = '✕';
      closeBtn.addEventListener('click', () => {
        activeComposerDraft = null;
        render();
      });

      compHeader.append(compTitle, closeBtn);

      const quote = doc.createElement('blockquote');
      quote.className = 'rsvp-notes-composer__quote';
      quote.textContent = `"${draft.selectedText}"`;

      let selectedColor: HighlightColor = draft.color ?? 'yellow';

      const colorBox = doc.createElement('div');
      colorBox.className = 'rsvp-notes-composer__colors';

      const colorButtons: HTMLButtonElement[] = [];
      for (const col of HIGHLIGHT_COLORS) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = `rsvp-color-dot-choice rsvp-highlight-dot--${col}${col === selectedColor ? ' is-selected' : ''}`;
        btn.title = col;
        btn.setAttribute('data-color', col);
        btn.addEventListener('click', () => {
          selectedColor = col;
          for (const b of colorButtons) {
            b.classList.toggle('is-selected', b.getAttribute('data-color') === col);
          }
        });
        colorButtons.push(btn);
        colorBox.append(btn);
      }

      const textarea = doc.createElement('textarea');
      textarea.className = 'rsvp-notes-composer__textarea';
      textarea.placeholder = 'Type your note here... (Enter to save, Shift+Enter for newline)';
      textarea.rows = 3;
      if (draft.note) {
        textarea.value = draft.note;
      }

      const compActions = doc.createElement('div');
      compActions.className = 'rsvp-notes-composer__actions';

      const saveBtn = doc.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'rsvp-notes-btn rsvp-notes-btn--primary';
      saveBtn.setAttribute('data-action', 'save-composer');
      saveBtn.textContent = 'Save Note';

      const cancelBtn = doc.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'rsvp-notes-btn rsvp-notes-btn--secondary';
      cancelBtn.setAttribute('data-action', 'cancel-composer');
      cancelBtn.textContent = 'Cancel';

      saveBtn.addEventListener('click', async () => {
        saveBtn.disabled = true;
        try {
          const noteText = textarea.value.trim();
          await options.onAddAnnotation?.({
            startToken: draft.startToken,
            endToken: draft.endToken,
            locator: draft.locator,
            color: selectedColor,
            selectedText: draft.selectedText,
            ...(noteText.length > 0 ? { note: noteText } : {}),
          });
          activeComposerDraft = null;
          render();
        } catch (err) {
          console.error('Failed to save annotation in composer:', err);
          saveBtn.disabled = false;
        }
      });

      cancelBtn.addEventListener('click', () => {
        activeComposerDraft = null;
        render();
      });

      textarea.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          saveBtn.click();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          cancelBtn.click();
        }
      });

      compActions.append(cancelBtn, saveBtn);
      composer.append(compHeader, quote, colorBox, textarea, compActions);
      container.append(composer);

      setTimeout(() => textarea.focus(), 20);
    }

    if (active.length === 0 && activeComposerDraft === null) {
      const empty = doc.createElement('div');
      empty.className = 'rsvp-notes-empty';
      empty.textContent = 'No notes or highlights yet.';

      const hint = doc.createElement('div');
      hint.className = 'rsvp-notes-empty-hint';
      hint.innerHTML =
        'Press <b>B</b> to highlight or <b>N</b> to add a note while reading, or select words in the chapter pause view.';
      empty.append(hint);

      container.append(empty);
      return;
    }

    const list = doc.createElement('div');
    list.className = 'rsvp-notes-list';
    list.setAttribute('role', 'list');

    for (const anno of active) {
      const item = doc.createElement('div');
      item.className = 'rsvp-notes-item';
      item.setAttribute('data-id', anno.id);
      item.setAttribute('role', 'listitem');

      if (editingAnnoId === anno.id) {
        item.classList.add('is-editing');

        const header = doc.createElement('div');
        header.className = 'rsvp-notes-item__header';

        const tokensLabel = doc.createElement('span');
        tokensLabel.className = 'rsvp-notes-item__tokens';
        tokensLabel.textContent = `Editing Note (Tokens ${anno.startToken + 1}–${anno.endToken + 1})`;
        header.append(tokensLabel);

        const quote = doc.createElement('blockquote');
        quote.className = 'rsvp-notes-item__quote';
        quote.textContent = `"${anno.selectedText}"`;

        let editColor: HighlightColor = anno.color;
        const colorBox = doc.createElement('div');
        colorBox.className = 'rsvp-notes-edit__colors';

        const colorButtons: HTMLButtonElement[] = [];
        for (const col of HIGHLIGHT_COLORS) {
          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = `rsvp-color-dot-choice rsvp-highlight-dot--${col}${col === editColor ? ' is-selected' : ''}`;
          btn.title = col;
          btn.setAttribute('data-color', col);
          btn.addEventListener('click', () => {
            editColor = col;
            for (const b of colorButtons) {
              b.classList.toggle('is-selected', b.getAttribute('data-color') === col);
            }
          });
          colorButtons.push(btn);
          colorBox.append(btn);
        }

        const textarea = doc.createElement('textarea');
        textarea.className = 'rsvp-notes-edit__textarea';
        textarea.placeholder = 'Type note here...';
        textarea.rows = 3;
        textarea.value = anno.note ?? '';

        const actions = doc.createElement('div');
        actions.className = 'rsvp-notes-edit__actions';

        const saveBtn = doc.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'rsvp-notes-btn rsvp-notes-btn--primary';
        saveBtn.setAttribute('data-action', 'save-edit');
        saveBtn.textContent = 'Save';

        const cancelBtn = doc.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'rsvp-notes-btn rsvp-notes-btn--secondary';
        cancelBtn.setAttribute('data-action', 'cancel-edit');
        cancelBtn.textContent = 'Cancel';

        saveBtn.addEventListener('click', () => {
          const nextText = textarea.value.trim();
          options.onEdit?.({
            ...anno,
            ...(nextText.length > 0 ? { note: nextText } : {}),
            color: editColor,
            updatedAt: Date.now(),
          });
          editingAnnoId = null;
          render();
        });

        cancelBtn.addEventListener('click', () => {
          editingAnnoId = null;
          render();
        });

        textarea.addEventListener('keydown', (e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            saveBtn.click();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            cancelBtn.click();
          }
        });

        actions.append(cancelBtn, saveBtn);
        item.append(header, quote, colorBox, textarea, actions);

        setTimeout(() => textarea.focus(), 20);
      } else {
        const header = doc.createElement('div');
        header.className = 'rsvp-notes-item__header';

        const dot = doc.createElement('span');
        dot.className = `rsvp-notes-item__dot rsvp-highlight-dot--${anno.color}`;
        dot.title = anno.color;

        const tokensLabel = doc.createElement('span');
        tokensLabel.className = 'rsvp-notes-item__tokens';
        tokensLabel.textContent = `Tokens ${anno.startToken + 1}–${anno.endToken + 1}`;

        header.append(dot, tokensLabel);

        const quote = doc.createElement('blockquote');
        quote.className = 'rsvp-notes-item__quote';
        quote.textContent = `"${anno.selectedText}"`;

        item.append(header, quote);

        if (anno.note && anno.note.trim().length > 0) {
          const noteBox = doc.createElement('div');
          noteBox.className = 'rsvp-notes-item__note';
          const noteLabel = doc.createElement('span');
          noteLabel.className = 'rsvp-notes-item__note-label';
          noteLabel.textContent = 'Note: ';
          const noteText = doc.createElement('span');
          noteText.className = 'rsvp-notes-item__note-text';
          noteText.textContent = anno.note;
          noteBox.append(noteLabel, noteText);
          item.append(noteBox);
        }

        const actions = doc.createElement('div');
        actions.className = 'rsvp-notes-item__actions';

        const jumpBtn = doc.createElement('button');
        jumpBtn.type = 'button';
        jumpBtn.className = 'rsvp-notes-action-btn rsvp-notes-jump-btn';
        jumpBtn.setAttribute('data-action', 'jump');
        jumpBtn.textContent = 'Jump';
        jumpBtn.title = 'Jump to this passage';
        jumpBtn.addEventListener('click', () => {
          options.onJump(anno);
        });

        const editBtn = doc.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'rsvp-notes-action-btn rsvp-notes-edit-btn';
        editBtn.setAttribute('data-action', 'edit');
        editBtn.textContent = 'Edit';
        editBtn.title = 'Edit note';
        editBtn.addEventListener('click', () => {
          editingAnnoId = anno.id;
          render();
        });

        const deleteBtn = doc.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'rsvp-notes-action-btn rsvp-notes-delete-btn';
        deleteBtn.setAttribute('data-action', 'delete');
        deleteBtn.textContent = 'Delete';
        deleteBtn.title = 'Delete note/highlight';
        deleteBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          requestConfirm(
            'Delete note/highlight?',
            'Are you sure you want to delete this note/highlight? This action cannot be undone.',
            () => {
              options.onDelete?.(anno);
            },
          );
        });

        actions.append(jumpBtn, editBtn, deleteBtn);

        item.append(actions);
      }

      list.append(item);
    }

    container.append(list);
  }

  render();

  return {
    element: container,
    update(annotations: readonly Annotation[]) {
      currentAnnotations = annotations;
      render();
    },
    openComposer(draft: DraftAnnotation) {
      activeComposerDraft = draft;
      render();
    },
    closeComposer() {
      activeComposerDraft = null;
      render();
    },
  };
}

export function createSidebar(doc: Document, options: SidebarOptions): SidebarHandle {
  let opened = false;
  let subview: 'main' | 'typography' | 'notes' | string = 'main';
  let currentNotesContent = options.notesContent;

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

  // Subpanel Header (Icon-only Back Arrow + Centered Title)
  const headerSubpanel = doc.createElement('div');
  headerSubpanel.className = 'rsvp-sidebar-header-subpanel';
  headerSubpanel.style.display = 'none';

  const backButton = doc.createElement('button');
  backButton.type = 'button';
  backButton.className = 'rsvp-sidebar-back';
  backButton.setAttribute('data-action', 'back');
  backButton.setAttribute('aria-label', 'Back to Menu');
  backButton.title = 'Back to Menu';
  backButton.append(iconArrowLeft());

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
      id: 'dashboard',
      label: 'Dashboard',
      icon: iconDashboard,
      onClick: () => options.onOpenDashboard?.(),
    },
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
      id: 'notes',
      label: 'Notes & Highlights',
      icon: iconNote,
      badge: 'N',
      onClick: () => {
        showSubpanel('Notes & Highlights', currentNotesContent);
        options.onOpenNotes?.();
      },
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
      if (item.id === 'display' || item.id === 'notes') {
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

  // Sync Folder Configuration Section
  const syncSection = doc.createElement('div');
  syncSection.className = 'rsvp-sidebar-sync-section';
  syncSection.style.padding = '0.75rem 1rem';
  syncSection.style.borderTop = '1px solid var(--cds-border-subtle, #393939)';

  const syncLabel = doc.createElement('label');
  syncLabel.className = 'rsvp-sidebar-sync-label';
  syncLabel.textContent = 'Sync Folder';
  syncLabel.style.display = 'block';
  syncLabel.style.fontSize = '0.75rem';
  syncLabel.style.fontWeight = '600';
  syncLabel.style.color = 'var(--cds-text-secondary, #8d8d8d)';
  syncLabel.style.marginBottom = '0.35rem';

  const syncRow = doc.createElement('div');
  syncRow.className = 'rsvp-sidebar-sync-row';
  syncRow.style.display = 'flex';
  syncRow.style.gap = '0.35rem';
  syncRow.style.alignItems = 'center';

  const syncInput = doc.createElement('input');
  syncInput.type = 'text';
  syncInput.className = 'rsvp-sidebar-sync-input';
  syncInput.placeholder = 'Syncthing directory...';
  syncInput.setAttribute('aria-label', 'Sync Folder Path');
  syncInput.style.flex = '1';
  syncInput.style.minWidth = '0';
  syncInput.style.padding = '0.25rem 0.5rem';
  syncInput.style.fontSize = '0.85rem';
  syncInput.style.background = 'var(--cds-field, #262626)';
  syncInput.style.color = 'var(--cds-text-primary, #f4f4f4)';
  syncInput.style.border = '1px solid var(--cds-border-subtle, #393939)';

  const syncBrowseBtn = doc.createElement('button');
  syncBrowseBtn.type = 'button';
  syncBrowseBtn.className = 'rsvp-sidebar-sync-browse';
  syncBrowseBtn.textContent = 'Browse';
  syncBrowseBtn.setAttribute('aria-label', 'Browse sync directory');
  syncBrowseBtn.title = 'Browse sync directory';

  const syncSaveBtn = doc.createElement('button');
  syncSaveBtn.type = 'button';
  syncSaveBtn.className = 'rsvp-sidebar-sync-save';
  syncSaveBtn.textContent = 'Save';
  syncSaveBtn.setAttribute('aria-label', 'Save sync folder');
  syncSaveBtn.title = 'Save sync folder';

  const syncLockBtn = doc.createElement('button');
  syncLockBtn.type = 'button';
  syncLockBtn.className = 'rsvp-sidebar-sync-lock';
  syncLockBtn.setAttribute('aria-label', 'Lock sync folder');
  syncLockBtn.title = 'Lock sync folder';
  syncLockBtn.textContent = '🔓';

  let isLocked = false;
  function updateLockState(): void {
    syncInput.disabled = isLocked;
    syncBrowseBtn.disabled = isLocked;
    syncSaveBtn.disabled = isLocked;
    if (isLocked) {
      syncLockBtn.setAttribute('aria-label', 'Unlock sync folder');
      syncLockBtn.title = 'Unlock sync folder';
      syncLockBtn.textContent = '🔒';
      syncLockBtn.classList.add('is-locked');
    } else {
      syncLockBtn.setAttribute('aria-label', 'Lock sync folder');
      syncLockBtn.title = 'Lock sync folder';
      syncLockBtn.textContent = '🔓';
      syncLockBtn.classList.remove('is-locked');
    }
  }

  void getAppSetting('sync_folder_locked').then((stored) => {
    isLocked = stored === 'true';
    updateLockState();
  });

  void getAppSetting('sync_folder').then((stored) => {
    if (stored) syncInput.value = stored;
  });

  syncBrowseBtn.addEventListener('click', async () => {
    if (isLocked) return;
    const selected = options.onBrowseSyncFolder
      ? await options.onBrowseSyncFolder()
      : await pickSyncDirectory(doc);
    if (selected) {
      syncInput.value = selected;
      await setAppSetting('sync_folder', selected);
      await options.onSaveSyncFolder?.(selected);
    }
  });

  syncSaveBtn.addEventListener('click', async () => {
    if (isLocked) return;
    const val = syncInput.value.trim();
    syncSaveBtn.disabled = true;
    syncSaveBtn.textContent = 'Saving…';
    try {
      await setAppSetting('sync_folder', val);
      await options.onSaveSyncFolder?.(val);
      syncSaveBtn.textContent = 'Saved!';
      setTimeout(() => {
        syncSaveBtn.disabled = isLocked;
        syncSaveBtn.textContent = 'Save';
      }, 800);
    } catch {
      syncSaveBtn.disabled = isLocked;
      syncSaveBtn.textContent = 'Save';
    }
  });

  syncLockBtn.addEventListener('click', () => {
    if (!isLocked) {
      showConfirmDialog(container, {
        title: 'Lock Syncthing Folder?',
        message:
          'Locking the Syncthing folder prevents accidental changes to your sync path. You can unlock it at any time.',
        confirmText: 'Lock Folder',
        confirmVariant: 'primary',
        onConfirm: async () => {
          isLocked = true;
          updateLockState();
          await setAppSetting('sync_folder_locked', 'true');
        },
      });
    } else {
      showConfirmDialog(container, {
        title: 'Unlock Syncthing Folder?',
        message:
          'Are you sure you want to unlock the sync folder? This will allow editing or changing the synchronization directory.',
        confirmText: 'Unlock Folder',
        confirmVariant: 'primary',
        onConfirm: async () => {
          isLocked = false;
          updateLockState();
          await setAppSetting('sync_folder_locked', 'false');
        },
      });
    }
  });

  syncRow.append(syncInput, syncBrowseBtn, syncSaveBtn, syncLockBtn);
  syncSection.append(syncLabel, syncRow);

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

  panel.append(header, navList, subpanelContainer, syncSection, footer);
  container.append(backdrop, panel);

  function showMain(): void {
    subview = 'main';
    headerMain.style.display = 'flex';
    headerSubpanel.style.display = 'none';
    navList.style.display = '';
    syncSection.style.display = '';
    footer.style.display = '';
    subpanelContainer.style.display = 'none';
  }

  function showSubpanel(name: string, content?: HTMLElement): void {
    const isTypo = name.toLowerCase().includes('typo') || name.toLowerCase().includes('display');
    const isNotes = name.toLowerCase().includes('note');
    subview = isTypo ? 'typography' : isNotes ? 'notes' : name;

    headerMain.style.display = 'none';
    headerSubpanel.style.display = 'flex';
    subpanelTitle.textContent = name;

    navList.style.display = 'none';
    syncSection.style.display = 'none';
    footer.style.display = 'none';
    subpanelContainer.style.display = 'block';

    if (content) {
      subpanelContainer.innerHTML = '';
      subpanelContainer.append(content);
    }
  }

  function setNotesContent(content: HTMLElement): void {
    currentNotesContent = content;
    if (subview === 'notes') {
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
    setNotesContent,
  };
}
