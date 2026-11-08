/**
 * Carbon-styled Sync Conflict Resolution Dialog Component.
 *
 * Provides side-by-side comparison between local SQLite state and remote Syncthing
 * conflict copy (*.sync-conflict-*), giving the user explicit choices:
 * - "Keep Local" (retains local state, removes conflict file)
 * - "Use Remote" (applies remote conflict state, updates local SQLite)
 * - "Merge Both" (applies LWW progress and unions annotations)
 */

export type ConflictResolutionChoice = 'keep-local' | 'use-remote' | 'merge-both';

export interface ConflictVersionInfo {
  readonly tokenIndex: number;
  readonly totalTokens?: number | undefined;
  readonly progressPercent?: number | undefined;
  readonly lastModified: number;
  readonly annotationCount: number;
  readonly wpm?: number | undefined;
  readonly deviceId?: string | undefined;
}

export interface ConflictDialogOptions {
  readonly bookTitle: string;
  readonly bookMd5: string;
  readonly conflictFilename?: string | undefined;
  readonly local: ConflictVersionInfo;
  readonly remote: ConflictVersionInfo;
  readonly onResolve: (choice: ConflictResolutionChoice) => void | Promise<void>;
  readonly onCancel?: (() => void) | undefined;
}

export interface ConflictDialogHandle {
  readonly element: HTMLElement;
  readonly close: () => void;
}

export function formatConflictDate(timestamp: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return 'Unknown';
  try {
    const d = new Date(timestamp);
    return d.toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(timestamp).toISOString();
  }
}

export function formatConflictProgress(info: ConflictVersionInfo): string {
  const wordsStr = `${info.tokenIndex} words`;
  let pct: number | null = null;
  if (info.progressPercent !== undefined && Number.isFinite(info.progressPercent)) {
    pct = Math.round(info.progressPercent);
  } else if (info.totalTokens && info.totalTokens > 0) {
    pct = Math.min(100, Math.max(0, Math.round((info.tokenIndex / info.totalTokens) * 100)));
  }
  return pct !== null ? `${wordsStr} (${pct}%)` : wordsStr;
}

/**
 * Create and attach a Carbon v11 sync conflict resolution modal dialog.
 */
export function createConflictDialog(
  targetOrOptions: HTMLElement | Document | ConflictDialogOptions,
  maybeOptions?: ConflictDialogOptions,
): ConflictDialogHandle {
  let doc: Document;
  let parentElement: HTMLElement;
  let options: ConflictDialogOptions;

  if (maybeOptions) {
    options = maybeOptions;
    if ('body' in targetOrOptions && (targetOrOptions as Document).nodeType === 9) {
      doc = targetOrOptions as Document;
      parentElement = doc.body;
    } else {
      parentElement = targetOrOptions as HTMLElement;
      doc = parentElement.ownerDocument || document;
    }
  } else {
    options = targetOrOptions as ConflictDialogOptions;
    doc = document;
    parentElement = doc.body;
  }

  // Remove any preexisting conflict dialog
  const existing = parentElement.querySelector('.rsvp-conflict-modal');
  existing?.remove();

  // Root modal backdrop
  const modalEl = doc.createElement('div');
  modalEl.className = 'cds--modal is-visible rsvp-conflict-modal';
  modalEl.setAttribute('role', 'dialog');
  modalEl.setAttribute('aria-modal', 'true');
  modalEl.setAttribute('aria-labelledby', 'rsvp-conflict-dialog-heading');

  // Container
  const container = doc.createElement('div');
  container.className = 'cds--modal-container rsvp-conflict-dialog-container';

  // Header
  const header = doc.createElement('div');
  header.className = 'cds--modal-header';

  const labelEl = doc.createElement('h2');
  labelEl.className = 'cds--modal-header__label';
  labelEl.textContent = 'Sync Conflict Detected';

  const headingEl = doc.createElement('h3');
  headingEl.id = 'rsvp-conflict-dialog-heading';
  headingEl.className = 'cds--modal-header__heading';
  headingEl.textContent = `Resolve Conflict: ${options.bookTitle}`;

  header.append(labelEl, headingEl);

  // Content
  const content = doc.createElement('div');
  content.className = 'cds--modal-content';

  const metaEl = doc.createElement('div');
  metaEl.className = 'rsvp-conflict-meta';

  const titleRow = doc.createElement('div');
  titleRow.className = 'rsvp-conflict-meta-row rsvp-conflict-title';
  const titleLabel = doc.createElement('strong');
  titleLabel.textContent = 'Book: ';
  const titleVal = doc.createElement('span');
  titleVal.className = 'rsvp-conflict-book-title';
  titleVal.textContent = options.bookTitle;
  titleRow.append(titleLabel, titleVal);

  const md5Row = doc.createElement('div');
  md5Row.className = 'rsvp-conflict-meta-row rsvp-conflict-md5';
  const md5Label = doc.createElement('strong');
  md5Label.textContent = 'Hash: ';
  const md5Val = doc.createElement('span');
  md5Val.className = 'rsvp-conflict-hash';
  md5Val.textContent = options.bookMd5;
  md5Row.append(md5Label, md5Val);

  metaEl.append(titleRow, md5Row);

  if (options.conflictFilename) {
    const fileRow = doc.createElement('div');
    fileRow.className = 'rsvp-conflict-meta-row rsvp-conflict-filename';
    const fileLabel = doc.createElement('strong');
    fileLabel.textContent = 'Conflict File: ';
    const fileVal = doc.createElement('span');
    fileVal.textContent = options.conflictFilename;
    fileRow.append(fileLabel, fileVal);
    metaEl.append(fileRow);
  }

  // Comparison grid
  const comparison = doc.createElement('div');
  comparison.className = 'rsvp-conflict-comparison';

  function createColumn(
    variant: 'local' | 'remote',
    title: string,
    info: ConflictVersionInfo,
  ): HTMLElement {
    const col = doc.createElement('div');
    col.className = `rsvp-conflict-col rsvp-conflict-col--${variant}`;

    const colTitle = doc.createElement('h4');
    colTitle.className = 'rsvp-conflict-col-title';
    colTitle.textContent = title;
    col.append(colTitle);

    // Progress field
    const progField = doc.createElement('div');
    progField.className = 'rsvp-conflict-field';
    progField.setAttribute('data-field', 'progress');
    const progLabel = doc.createElement('span');
    progLabel.className = 'rsvp-conflict-label';
    progLabel.textContent = 'Reading Progress';
    const progVal = doc.createElement('span');
    progVal.className = 'rsvp-conflict-val rsvp-conflict-val--progress';
    progVal.textContent = formatConflictProgress(info);
    progField.append(progLabel, progVal);
    col.append(progField);

    // Last modified field
    const dateField = doc.createElement('div');
    dateField.className = 'rsvp-conflict-field';
    dateField.setAttribute('data-field', 'last-modified');
    const dateLabel = doc.createElement('span');
    dateLabel.className = 'rsvp-conflict-label';
    dateLabel.textContent = 'Last Read / Modified';
    const dateVal = doc.createElement('span');
    dateVal.className = 'rsvp-conflict-val rsvp-conflict-val--date';
    dateVal.textContent = formatConflictDate(info.lastModified);
    dateField.append(dateLabel, dateVal);
    col.append(dateField);

    // Annotation count field
    const noteField = doc.createElement('div');
    noteField.className = 'rsvp-conflict-field';
    noteField.setAttribute('data-field', 'notes');
    const noteLabel = doc.createElement('span');
    noteLabel.className = 'rsvp-conflict-label';
    noteLabel.textContent = 'Notes & Highlights';
    const noteVal = doc.createElement('span');
    noteVal.className = 'rsvp-conflict-val rsvp-conflict-val--notes';
    noteVal.textContent = `${info.annotationCount} ${info.annotationCount === 1 ? 'item' : 'items'}`;
    noteField.append(noteLabel, noteVal);
    col.append(noteField);

    // Optional WPM
    if (info.wpm !== undefined) {
      const wpmField = doc.createElement('div');
      wpmField.className = 'rsvp-conflict-field';
      wpmField.setAttribute('data-field', 'wpm');
      const wpmLabel = doc.createElement('span');
      wpmLabel.className = 'rsvp-conflict-label';
      wpmLabel.textContent = 'Reading Speed';
      const wpmVal = doc.createElement('span');
      wpmVal.className = 'rsvp-conflict-val rsvp-conflict-val--wpm';
      wpmVal.textContent = `${info.wpm} WPM`;
      wpmField.append(wpmLabel, wpmVal);
      col.append(wpmField);
    }

    return col;
  }

  const localCol = createColumn('local', 'Local Version', options.local);
  const remoteCol = createColumn('remote', 'Remote Conflict Version', options.remote);
  comparison.append(localCol, remoteCol);

  content.append(metaEl, comparison);

  // Footer Actions
  const footer = doc.createElement('div');
  footer.className = 'cds--modal-footer';

  const keepLocalBtn = doc.createElement('button');
  keepLocalBtn.type = 'button';
  keepLocalBtn.className = 'cds--btn cds--btn--secondary rsvp-conflict-btn rsvp-conflict-btn--local';
  keepLocalBtn.setAttribute('data-action', 'keep-local');
  keepLocalBtn.textContent = 'Keep Local';

  const useRemoteBtn = doc.createElement('button');
  useRemoteBtn.type = 'button';
  useRemoteBtn.className = 'cds--btn cds--btn--danger rsvp-conflict-btn rsvp-conflict-btn--remote';
  useRemoteBtn.setAttribute('data-action', 'use-remote');
  useRemoteBtn.textContent = 'Use Remote';

  const mergeBothBtn = doc.createElement('button');
  mergeBothBtn.type = 'button';
  mergeBothBtn.className = 'cds--btn cds--btn--primary rsvp-conflict-btn rsvp-conflict-btn--merge';
  mergeBothBtn.setAttribute('data-action', 'merge-both');
  mergeBothBtn.textContent = 'Merge Both';

  footer.append(keepLocalBtn, useRemoteBtn, mergeBothBtn);

  container.append(header, content, footer);
  modalEl.append(container);
  parentElement.append(modalEl);

  let isClosed = false;
  function close(): void {
    if (isClosed) return;
    isClosed = true;
    modalEl.remove();
    doc.removeEventListener('keydown', handleKeyDown);
  }

  function handleKeyDown(ev: KeyboardEvent): void {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      close();
      options.onCancel?.();
    }
  }
  doc.addEventListener('keydown', handleKeyDown);

  keepLocalBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    close();
    void options.onResolve('keep-local');
  });

  useRemoteBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    close();
    void options.onResolve('use-remote');
  });

  mergeBothBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    close();
    void options.onResolve('merge-both');
  });

  // Focus primary action button for accessibility
  setTimeout(() => {
    mergeBothBtn.focus();
  }, 0);

  return {
    element: modalEl,
    close,
  };
}

/**
 * Convenience helper returning a Promise with user resolution choice.
 */
export function showConflictDialog(
  targetOrOptions: HTMLElement | Document | Omit<ConflictDialogOptions, 'onResolve'>,
  maybeOptions?: Omit<ConflictDialogOptions, 'onResolve'>,
): Promise<ConflictResolutionChoice> {
  return new Promise((resolve) => {
    if (maybeOptions) {
      createConflictDialog(targetOrOptions as HTMLElement | Document, {
        ...maybeOptions,
        onResolve: (choice) => resolve(choice),
        onCancel: () => {
          maybeOptions.onCancel?.();
          resolve('keep-local');
        },
      });
    } else {
      const opts = targetOrOptions as Omit<ConflictDialogOptions, 'onResolve'>;
      createConflictDialog(opts as unknown as ConflictDialogOptions, {
        ...opts,
        onResolve: (choice) => resolve(choice),
        onCancel: () => {
          opts.onCancel?.();
          resolve('keep-local');
        },
      });
    }
  });
}
