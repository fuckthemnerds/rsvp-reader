/**
 * Unified Carbon v11 In-App Dialog System
 *
 * Provides Promise-based, accessible replacement modals for browser native dialogs
 * (confirm, alert, prompt) with high contrast, sharp corners, keyboard trapping,
 * and responsive layout.
 */

export interface ConfirmDialogOptions {
	readonly title: string;
	readonly message: string;
	readonly confirmText?: string;
	readonly cancelText?: string;
	readonly variant?: "primary" | "danger";
	readonly confirmVariant?: "primary" | "danger";
	readonly onConfirm?: () => void | Promise<void>;
	readonly onCancel?: () => void | Promise<void>;
}

export interface AlertDialogOptions {
	readonly title?: string;
	readonly message: string;
	readonly okText?: string;
	readonly variant?: "info" | "warning" | "error";
	readonly onOk?: () => void | Promise<void>;
}

export interface PromptDialogOptions {
	readonly title: string;
	readonly message: string;
	readonly defaultValue?: string;
	readonly placeholder?: string;
	readonly confirmText?: string;
	readonly cancelText?: string;
	readonly onConfirm?: (val: string) => void | Promise<void>;
	readonly onCancel?: () => void | Promise<void>;
}

let activeDialogCleanup: (() => void) | null = null;

function isDomTarget(value: unknown): value is HTMLElement | Document {
	if (typeof value !== "object" || value === null) return false;
	if ("nodeType" in value) {
		const nt = (value as { nodeType: number }).nodeType;
		return nt === 1 || nt === 9; // ELEMENT_NODE or DOCUMENT_NODE
	}
	return false;
}

function resolveTargetAndOptions<T extends object>(
	targetOrOptions: HTMLElement | Document | T,
	maybeOptions?: T,
): { container: HTMLElement; doc: Document; options: T } {
	let container: HTMLElement;
	let doc: Document;
	let options: T;

	if (isDomTarget(targetOrOptions)) {
		if (targetOrOptions.nodeType === 9) {
			doc = targetOrOptions as Document;
			container = doc.body ?? doc.documentElement;
		} else {
			container = targetOrOptions as HTMLElement;
			doc = container.ownerDocument || document;
		}
		options = maybeOptions as T;
	} else {
		options = targetOrOptions as T;
		doc = typeof document !== "undefined" ? document : ({} as Document);
		container = doc.body ?? doc.documentElement;
	}

	return { container, doc, options };
}

function trapFocus(ev: KeyboardEvent, dialog: HTMLElement): void {
	if (ev.key !== "Tab") return;
	const focusable = dialog.querySelectorAll<HTMLElement>(
		'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
	);
	if (focusable.length === 0) return;
	const first = focusable[0];
	const last = focusable[focusable.length - 1];
	if (!first || !last) return;

	if (ev.shiftKey) {
		if (document.activeElement === first) {
			ev.preventDefault();
			last.focus();
		}
	} else {
		if (document.activeElement === last) {
			ev.preventDefault();
			first.focus();
		}
	}
}

/**
 * Show an in-app Carbon confirmation modal dialog.
 * Resolves to `true` when confirmed, `false` when cancelled or dismissed.
 */
export function showConfirmDialog(
	options: ConfirmDialogOptions,
): Promise<boolean>;
export function showConfirmDialog(
	target: HTMLElement | Document,
	options: ConfirmDialogOptions,
): Promise<boolean>;
export function showConfirmDialog(
	targetOrOptions: HTMLElement | Document | ConfirmDialogOptions,
	maybeOptions?: ConfirmDialogOptions,
): Promise<boolean> {
	const { container, doc, options } = resolveTargetAndOptions(
		targetOrOptions,
		maybeOptions,
	);

	if (activeDialogCleanup) {
		activeDialogCleanup();
		activeDialogCleanup = null;
	}

	const existing = container.querySelector(".rsvp-confirm-dialog-backdrop");
	existing?.remove();

	return new Promise<boolean>((resolve) => {
		let closed = false;

		const backdrop = doc.createElement("div");
		backdrop.className = "rsvp-confirm-dialog-backdrop";

		const dialog = doc.createElement("div");
		dialog.className = "rsvp-confirm-dialog";
		dialog.setAttribute("role", "dialog");
		dialog.setAttribute("aria-modal", "true");
		dialog.setAttribute("aria-labelledby", "rsvp-confirm-dialog-title");
		dialog.setAttribute("aria-describedby", "rsvp-confirm-dialog-message");

		const titleEl = doc.createElement("h3");
		titleEl.id = "rsvp-confirm-dialog-title";
		titleEl.className = "rsvp-confirm-dialog__title";
		titleEl.textContent = options.title;

		const messageEl = doc.createElement("p");
		messageEl.id = "rsvp-confirm-dialog-message";
		messageEl.className = "rsvp-confirm-dialog__message";
		messageEl.textContent = options.message;

		const actions = doc.createElement("div");
		actions.className = "rsvp-confirm-dialog__actions";

		const cancelBtn = doc.createElement("button");
		cancelBtn.type = "button";
		cancelBtn.className =
			"rsvp-confirm-dialog__btn rsvp-confirm-dialog__btn--cancel";
		cancelBtn.setAttribute("data-action", "dialog-cancel");
		cancelBtn.textContent = options.cancelText ?? "Cancel";

		const confirmBtn = doc.createElement("button");
		confirmBtn.type = "button";
		const isDanger =
			options.variant === "danger" || options.confirmVariant === "danger";
		const variantClass = isDanger
			? "rsvp-confirm-dialog__btn--danger"
			: "rsvp-confirm-dialog__btn--primary";
		confirmBtn.className = `rsvp-confirm-dialog__btn ${variantClass}`;
		confirmBtn.setAttribute("data-action", "dialog-confirm");
		confirmBtn.textContent = options.confirmText ?? "Confirm";

		function closeDialog(): void {
			if (closed) return;
			closed = true;
			backdrop.remove();
			doc.removeEventListener("keydown", handleKey);
			if (activeDialogCleanup === cleanupFn) {
				activeDialogCleanup = null;
			}
		}

		function cleanupFn(): void {
			closeDialog();
			void options.onCancel?.();
			resolve(false);
		}
		activeDialogCleanup = cleanupFn;

		function handleKey(ev: KeyboardEvent): void {
			if (ev.key === "Escape") {
				ev.preventDefault();
				ev.stopPropagation();
				closeDialog();
				void options.onCancel?.();
				resolve(false);
			} else if (ev.key === "Enter") {
				if (doc.activeElement === cancelBtn) {
					// Let button click handle cancel
					return;
				}
				ev.preventDefault();
				ev.stopPropagation();
				closeDialog();
				void options.onConfirm?.();
				resolve(true);
			} else if (ev.key === "Tab") {
				trapFocus(ev, dialog);
			}
		}

		cancelBtn.addEventListener("click", (ev) => {
			ev.stopPropagation();
			closeDialog();
			void options.onCancel?.();
			resolve(false);
		});

		confirmBtn.addEventListener("click", (ev) => {
			ev.stopPropagation();
			closeDialog();
			void options.onConfirm?.();
			resolve(true);
		});

		backdrop.addEventListener("click", (ev) => {
			if (ev.target === backdrop) {
				closeDialog();
				void options.onCancel?.();
				resolve(false);
			}
		});

		actions.append(cancelBtn, confirmBtn);
		dialog.append(titleEl, messageEl, actions);
		backdrop.append(dialog);
		container.append(backdrop);
		doc.addEventListener("keydown", handleKey);

		if (isDanger) {
			cancelBtn.focus();
		} else {
			confirmBtn.focus();
		}
	});
}

/**
 * Show an in-app Carbon alert modal dialog.
 * Resolves when the user acknowledges or dismisses the alert.
 */
export function showAlertDialog(options: AlertDialogOptions): Promise<void>;
export function showAlertDialog(
	target: HTMLElement | Document,
	options: AlertDialogOptions,
): Promise<void>;
export function showAlertDialog(
	targetOrOptions: HTMLElement | Document | AlertDialogOptions,
	maybeOptions?: AlertDialogOptions,
): Promise<void> {
	const { container, doc, options } = resolveTargetAndOptions(
		targetOrOptions,
		maybeOptions,
	);

	if (activeDialogCleanup) {
		activeDialogCleanup();
		activeDialogCleanup = null;
	}

	const existing = container.querySelector(".rsvp-confirm-dialog-backdrop");
	existing?.remove();

	return new Promise<void>((resolve) => {
		let closed = false;

		const backdrop = doc.createElement("div");
		backdrop.className = "rsvp-confirm-dialog-backdrop";

		const dialog = doc.createElement("div");
		dialog.className = "rsvp-confirm-dialog";
		if (options.variant) {
			dialog.classList.add(`rsvp-dialog--${options.variant}`);
		}
		dialog.setAttribute("role", "alertdialog");
		dialog.setAttribute("aria-modal", "true");
		dialog.setAttribute("aria-labelledby", "rsvp-alert-dialog-title");
		dialog.setAttribute("aria-describedby", "rsvp-alert-dialog-message");

		const titleEl = doc.createElement("h3");
		titleEl.id = "rsvp-alert-dialog-title";
		titleEl.className = "rsvp-confirm-dialog__title";
		titleEl.textContent =
			options.title ??
			(options.variant === "error"
				? "Error"
				: options.variant === "warning"
					? "Warning"
					: "Notice");

		const messageEl = doc.createElement("p");
		messageEl.id = "rsvp-alert-dialog-message";
		messageEl.className = "rsvp-confirm-dialog__message";
		messageEl.textContent = options.message;

		const actions = doc.createElement("div");
		actions.className = "rsvp-confirm-dialog__actions";

		const okBtn = doc.createElement("button");
		okBtn.type = "button";
		okBtn.className =
			"rsvp-confirm-dialog__btn rsvp-confirm-dialog__btn--primary";
		okBtn.setAttribute("data-action", "dialog-ok");
		okBtn.textContent = options.okText ?? "OK";

		function closeDialog(): void {
			if (closed) return;
			closed = true;
			backdrop.remove();
			doc.removeEventListener("keydown", handleKey);
			if (activeDialogCleanup === cleanupFn) {
				activeDialogCleanup = null;
			}
		}

		function cleanupFn(): void {
			closeDialog();
			void options.onOk?.();
			resolve();
		}
		activeDialogCleanup = cleanupFn;

		function handleKey(ev: KeyboardEvent): void {
			if (ev.key === "Escape" || ev.key === "Enter") {
				ev.preventDefault();
				ev.stopPropagation();
				closeDialog();
				void options.onOk?.();
				resolve();
			} else if (ev.key === "Tab") {
				trapFocus(ev, dialog);
			}
		}

		okBtn.addEventListener("click", (ev) => {
			ev.stopPropagation();
			closeDialog();
			void options.onOk?.();
			resolve();
		});

		backdrop.addEventListener("click", (ev) => {
			if (ev.target === backdrop) {
				closeDialog();
				void options.onOk?.();
				resolve();
			}
		});

		actions.append(okBtn);
		dialog.append(titleEl, messageEl, actions);
		backdrop.append(dialog);
		container.append(backdrop);
		doc.addEventListener("keydown", handleKey);

		okBtn.focus();
	});
}

/**
 * Show an in-app Carbon prompt modal dialog with a text input.
 * Resolves to the entered string when submitted, or `null` when cancelled.
 */
export function showPromptDialog(
	options: PromptDialogOptions,
): Promise<string | null>;
export function showPromptDialog(
	target: HTMLElement | Document,
	options: PromptDialogOptions,
): Promise<string | null>;
export function showPromptDialog(
	targetOrOptions: HTMLElement | Document | PromptDialogOptions,
	maybeOptions?: PromptDialogOptions,
): Promise<string | null> {
	const { container, doc, options } = resolveTargetAndOptions(
		targetOrOptions,
		maybeOptions,
	);

	if (activeDialogCleanup) {
		activeDialogCleanup();
		activeDialogCleanup = null;
	}

	const existing = container.querySelector(".rsvp-confirm-dialog-backdrop");
	existing?.remove();

	return new Promise<string | null>((resolve) => {
		let closed = false;

		const backdrop = doc.createElement("div");
		backdrop.className = "rsvp-confirm-dialog-backdrop";

		const dialog = doc.createElement("div");
		dialog.className = "rsvp-confirm-dialog";
		dialog.setAttribute("role", "dialog");
		dialog.setAttribute("aria-modal", "true");
		dialog.setAttribute("aria-labelledby", "rsvp-prompt-dialog-title");
		dialog.setAttribute("aria-describedby", "rsvp-prompt-dialog-message");

		const titleEl = doc.createElement("h3");
		titleEl.id = "rsvp-prompt-dialog-title";
		titleEl.className = "rsvp-confirm-dialog__title";
		titleEl.textContent = options.title;

		const messageEl = doc.createElement("p");
		messageEl.id = "rsvp-prompt-dialog-message";
		messageEl.className = "rsvp-confirm-dialog__message";
		messageEl.textContent = options.message;

		const inputEl = doc.createElement("input");
		inputEl.type = "text";
		inputEl.className = "rsvp-dialog__input";
		inputEl.value = options.defaultValue ?? "";
		if (options.placeholder) {
			inputEl.placeholder = options.placeholder;
		}

		const actions = doc.createElement("div");
		actions.className = "rsvp-confirm-dialog__actions";

		const cancelBtn = doc.createElement("button");
		cancelBtn.type = "button";
		cancelBtn.className =
			"rsvp-confirm-dialog__btn rsvp-confirm-dialog__btn--cancel";
		cancelBtn.setAttribute("data-action", "dialog-cancel");
		cancelBtn.textContent = options.cancelText ?? "Cancel";

		const submitBtn = doc.createElement("button");
		submitBtn.type = "button";
		submitBtn.className =
			"rsvp-confirm-dialog__btn rsvp-confirm-dialog__btn--primary";
		submitBtn.setAttribute("data-action", "dialog-confirm");
		submitBtn.textContent = options.confirmText ?? "Submit";

		function closeDialog(): void {
			if (closed) return;
			closed = true;
			backdrop.remove();
			doc.removeEventListener("keydown", handleKey);
			if (activeDialogCleanup === cleanupFn) {
				activeDialogCleanup = null;
			}
		}

		function cleanupFn(): void {
			closeDialog();
			void options.onCancel?.();
			resolve(null);
		}
		activeDialogCleanup = cleanupFn;

		function handleKey(ev: KeyboardEvent): void {
			if (ev.key === "Escape") {
				ev.preventDefault();
				ev.stopPropagation();
				closeDialog();
				void options.onCancel?.();
				resolve(null);
			} else if (ev.key === "Enter") {
				if (doc.activeElement === cancelBtn) {
					return;
				}
				ev.preventDefault();
				ev.stopPropagation();
				const val = inputEl.value;
				closeDialog();
				void options.onConfirm?.(val);
				resolve(val);
			} else if (ev.key === "Tab") {
				trapFocus(ev, dialog);
			}
		}

		cancelBtn.addEventListener("click", (ev) => {
			ev.stopPropagation();
			closeDialog();
			void options.onCancel?.();
			resolve(null);
		});

		submitBtn.addEventListener("click", (ev) => {
			ev.stopPropagation();
			const val = inputEl.value;
			closeDialog();
			void options.onConfirm?.(val);
			resolve(val);
		});

		backdrop.addEventListener("click", (ev) => {
			if (ev.target === backdrop) {
				closeDialog();
				void options.onCancel?.();
				resolve(null);
			}
		});

		actions.append(cancelBtn, submitBtn);
		dialog.append(titleEl, messageEl, inputEl, actions);
		backdrop.append(dialog);
		container.append(backdrop);
		doc.addEventListener("keydown", handleKey);

		inputEl.focus();
		inputEl.select();
	});
}
