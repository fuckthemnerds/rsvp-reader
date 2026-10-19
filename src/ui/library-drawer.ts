/**
 * Library drawer UI component.
 *
 * Allows users to:
 * - Pick local files (.epub, .pdf, .txt) to ingest into IndexedDB
 * - Browse the library of stored books
 * - Resume reading any stored book
 * - Delete books
 * - Export / import library backups
 */

import { deleteBook, exportBackup, importBackup, listBooks, type BookSummary, type StoredBookRecord, getBook } from '../storage/db';

export interface LibraryDrawerHandle {
  readonly element: HTMLElement;
  open(): Promise<void>;
  close(): void;
  toggle(): Promise<boolean>;
  refresh(): Promise<void>;
  destroy(): void;
}

export interface LibraryDrawerOptions {
  readonly onSelectBook: (book: StoredBookRecord) => void;
  readonly onImportFile: (file: File) => Promise<void>;
}

const DRAWER_CSS = [
  '.rsvp-library-drawer { position: fixed; left: 1rem; top: 4.5rem; width: 360px; max-height: calc(100vh - 6rem); overflow-y: auto; padding: 1.25rem; border-radius: 14px; background: rgba(18, 18, 22, 0.98); color: #e6e6e6; box-shadow: 0 16px 48px rgba(0, 0, 0, 0.5); z-index: 35; display: none; font-family: system-ui, sans-serif; }',
  '.rsvp-library-drawer.is-open { display: block; }',
  '.rsvp-library-drawer h2 { margin: 0 0 1rem; font-size: 1.1rem; font-weight: 600; display: flex; justify-content: space-between; align-items: center; }',
  '.rsvp-library-drawer .rsvp-lib-close { border: 0; background: transparent; color: inherit; cursor: pointer; font-size: 1.2rem; }',
  '.rsvp-library-drawer .rsvp-lib-actions { display: flex; gap: 0.5rem; margin-bottom: 1rem; flex-wrap: wrap; }',
  '.rsvp-library-drawer button.rsvp-lib-btn { flex: 1 1 45%; padding: 0.5rem 0.75rem; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; background: rgba(255,255,255,0.08); color: inherit; cursor: pointer; font-size: 0.82rem; font-weight: 500; transition: background 0.15s; }',
  '.rsvp-library-drawer button.rsvp-lib-btn:hover { background: rgba(255,255,255,0.16); }',
  '.rsvp-library-drawer .rsvp-lib-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.6rem; }',
  '.rsvp-library-drawer .rsvp-lib-item { padding: 0.75rem; border: 1px solid rgba(255,255,255,0.1); border-radius: 10px; background: rgba(255,255,255,0.04); display: flex; justify-content: space-between; align-items: center; cursor: pointer; transition: background 0.15s, border-color 0.15s; }',
  '.rsvp-library-drawer .rsvp-lib-item:hover { background: rgba(255,255,255,0.09); border-color: rgba(122, 162, 247, 0.4); }',
  '.rsvp-library-drawer .rsvp-lib-info { flex: 1; min-width: 0; margin-right: 0.5rem; }',
  '.rsvp-library-drawer .rsvp-lib-title { font-weight: 600; font-size: 0.88rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
  '.rsvp-library-drawer .rsvp-lib-meta { font-size: 0.75rem; opacity: 0.65; margin-top: 0.2rem; }',
  '.rsvp-library-drawer .rsvp-lib-delete { border: none; background: transparent; color: #ff6b6b; cursor: pointer; padding: 4px 8px; border-radius: 6px; font-size: 0.85rem; }',
  '.rsvp-library-drawer .rsvp-lib-delete:hover { background: rgba(255, 107, 107, 0.15); }',
  '.rsvp-library-drawer .rsvp-lib-badge { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 0.68rem; text-transform: uppercase; font-weight: 700; margin-right: 6px; background: rgba(122, 162, 247, 0.2); color: #7aa2f7; }',
  '.rsvp-library-drawer .rsvp-lib-empty { text-align: center; padding: 2rem 1rem; opacity: 0.5; font-size: 0.85rem; }',
].join('\n');

function injectStyle(doc: Document): void {
  if (doc.querySelector('style[data-rsvp-library-drawer]') !== null) return;
  const style = doc.createElement('style');
  style.setAttribute('data-rsvp-library-drawer', '');
  style.textContent = DRAWER_CSS;
  (doc.head ?? doc.documentElement).append(style);
}

export function createLibraryDrawer(
  doc: Document,
  options: LibraryDrawerOptions,
): LibraryDrawerHandle {
  injectStyle(doc);

  let open = false;

  const element = doc.createElement('section');
  element.className = 'rsvp-library-drawer';
  element.setAttribute('aria-label', 'Library drawer');

  const header = doc.createElement('h2');
  header.textContent = 'Library';
  const closeButton = doc.createElement('button');
  closeButton.className = 'rsvp-lib-close';
  closeButton.type = 'button';
  closeButton.textContent = '×';
  closeButton.addEventListener('click', () => closeDrawer());
  header.append(closeButton);

  const actions = doc.createElement('div');
  actions.className = 'rsvp-lib-actions';

  const fileInput = doc.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.epub,.pdf,.txt,application/epub+zip,application/pdf,text/plain';
  fileInput.style.display = 'none';
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (file) {
      await options.onImportFile(file);
      fileInput.value = '';
      await refreshList();
    }
  });

  const uploadBtn = doc.createElement('button');
  uploadBtn.className = 'rsvp-lib-btn';
  uploadBtn.type = 'button';
  uploadBtn.textContent = 'Import File…';
  uploadBtn.addEventListener('click', () => fileInput.click());

  const backupBtn = doc.createElement('button');
  backupBtn.className = 'rsvp-lib-btn';
  backupBtn.type = 'button';
  backupBtn.textContent = 'Export Backup';
  backupBtn.addEventListener('click', async () => {
    try {
      const json = await exportBackup();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = doc.createElement('a');
      a.href = url;
      a.download = `rsvp-library-backup-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(`Export failed: ${String(err)}`);
    }
  });

  const restoreInput = doc.createElement('input');
  restoreInput.type = 'file';
  restoreInput.accept = '.json,application/json';
  restoreInput.style.display = 'none';
  restoreInput.addEventListener('change', async () => {
    const file = restoreInput.files?.[0];
    if (file) {
      try {
        const text = await file.text();
        const res = await importBackup(text);
        alert(`Restored ${res.importedBooks} books and ${res.importedProgress} progress entries.`);
        restoreInput.value = '';
        await refreshList();
      } catch (err) {
        alert(`Restore failed: ${String(err)}`);
      }
    }
  });

  const restoreBtn = doc.createElement('button');
  restoreBtn.className = 'rsvp-lib-btn';
  restoreBtn.type = 'button';
  restoreBtn.textContent = 'Import Backup';
  restoreBtn.addEventListener('click', () => restoreInput.click());

  actions.append(uploadBtn, backupBtn, restoreBtn, fileInput, restoreInput);

  const listContainer = doc.createElement('ul');
  listContainer.className = 'rsvp-lib-list';

  element.append(header, actions, listContainer);

  async function refreshList(): Promise<void> {
    listContainer.innerHTML = '';
    try {
      const books: BookSummary[] = await listBooks();
      if (books.length === 0) {
        const empty = doc.createElement('div');
        empty.className = 'rsvp-lib-empty';
        empty.textContent = 'No books in library. Import an EPUB or PDF above!';
        listContainer.append(empty);
        return;
      }

      for (const book of books) {
        const item = doc.createElement('li');
        item.className = 'rsvp-lib-item';

        const info = doc.createElement('div');
        info.className = 'rsvp-lib-info';

        const titleRow = doc.createElement('div');
        titleRow.className = 'rsvp-lib-title';

        const badge = doc.createElement('span');
        badge.className = 'rsvp-lib-badge';
        badge.textContent = book.format;
        titleRow.append(badge, doc.createTextNode(book.title));

        const metaRow = doc.createElement('div');
        metaRow.className = 'rsvp-lib-meta';
        const dateStr = new Date(book.lastReadAt).toLocaleDateString();
        metaRow.textContent = `${book.author || 'Unknown author'} • ${book.virtualLocations} locs • ${dateStr}`;

        info.append(titleRow, metaRow);

        info.addEventListener('click', async () => {
          const fullBook = await getBook(book.id);
          if (fullBook) {
            options.onSelectBook(fullBook);
            closeDrawer();
          }
        });

        const delBtn = doc.createElement('button');
        delBtn.className = 'rsvp-lib-delete';
        delBtn.type = 'button';
        delBtn.textContent = '✕';
        delBtn.title = 'Delete book';
        delBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (confirm(`Delete "${book.title}" from library?`)) {
            await deleteBook(book.id);
            await refreshList();
          }
        });

        item.append(info, delBtn);
        listContainer.append(item);
      }
    } catch {
      const empty = doc.createElement('div');
      empty.className = 'rsvp-lib-empty';
      empty.textContent = 'Library storage initializing…';
      listContainer.append(empty);
    }
  }

  function openDrawer(): Promise<void> {
    open = true;
    element.classList.add('is-open');
    return refreshList();
  }

  function closeDrawer(): void {
    open = false;
    element.classList.remove('is-open');
  }

  async function toggleDrawer(): Promise<boolean> {
    if (open) {
      closeDrawer();
      return false;
    }
    await openDrawer();
    return true;
  }

  return {
    element,
    open: openDrawer,
    close: closeDrawer,
    toggle: toggleDrawer,
    refresh: refreshList,
    destroy: () => element.remove(),
  };
}
