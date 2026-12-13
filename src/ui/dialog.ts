// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Unified Carbon v11 In-App Dialog System
 *
 * Uses the native HTML `<dialog>` element (`showModal()`) for top-layer
 * rendering, page inertness, focus management, Esc/back-gesture dismissal,
 * and focus restoration, with feature-detected fallbacks for environments
 * lacking `closedby` or `HTMLDialogElement.prototype.showModal`.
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
		return nt === 1 || nt === 9;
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

function attachClosedByFallback(dialog: HTMLDialogElement): void {
	if (
		typeof HTMLDialogElement !== "undefined" &&
		"closedBy" in HTMLDialogElement.prototype
	) {
		return;
	}
	const isOutside = (e: PointerEvent): boolean => {
		const r = dialog.getBoundingClientRect();
		return (
			e.clientX < r.left ||
			e.clientX > r.right ||
			e.clientY < r.top ||
			e.clientY > r.bottom
		);
	};
	let pressedOutside = false;
	dialog.addEventListener("pointerdown", (e) => {
		pressedOutside = isOutside(e);
	});
	dialog.addEventListener("pointerup", (e) => {
		if (pressedOutside && isOutside(e)) {
			dialog.close("");
		}
	});
}

interface ModalFrameConfig<TResult> {
	readonly titleId: string;
	readonly messageId: string;
	readonly titleText: string;
	readonly messageText: string;
	readonly variantClass?: string | undefined;
	readonly buildBody?: (
		form: HTMLFormElement,
		doc: Document,
	) => {
		focusTarget?: HTMLElement | undefined;
		selectOnOpen?: HTMLInputElement | undefined;
	};
	readonly buildActions: (
		form: HTMLFormElement,
		doc: Document,
		requestCancel: () => void,
	) => {
		focusTarget?: HTMLElement | undefined;
		cancelBtn?: HTMLButtonElement | undefined;
		submitBtn?: HTMLButtonElement | undefined;
	};
	readonly onResolve: (confirmed: boolean) => {
		value: TResult;
		callback?: (() => void | Promise<void>) | undefined;
	};
}

function openModalDialog<TResult, TOpts extends object>(
	targetOrOptions: HTMLElement | Document | TOpts,
	maybeOptions: TOpts | undefined,
	createConfig: (options: TOpts) => ModalFrameConfig<TResult>,
): Promise<TResult> {
	const { container, doc, options } = resolveTargetAndOptions(
		targetOrOptions,
		maybeOptions,
	);
	const cfg = createConfig(options);

	if (activeDialogCleanup) {
		activeDialogCleanup();
		activeDialogCleanup = null;
	}

	container.querySelector(".rsvp-confirm-dialog")?.remove();

	return new Promise<TResult>((resolve) => {
		let settled = false;

		const dialog = doc.createElement("dialog");
		dialog.className = cfg.variantClass
			? `rsvp-confirm-dialog ${cfg.variantClass}`
			: "rsvp-confirm-dialog";
		dialog.setAttribute("closedby", "any");
		dialog.setAttribute("aria-labelledby", cfg.titleId);
		dialog.setAttribute("aria-describedby", cfg.messageId);

		const form = doc.createElement("form");
		form.method = "dialog";
		form.className = "rsvp-confirm-dialog__form";

		const titleEl = doc.createElement("h3");
		titleEl.id = cfg.titleId;
		titleEl.className = "rsvp-confirm-dialog__title";
		titleEl.textContent = cfg.titleText;

		const messageEl = doc.createElement("p");
		messageEl.id = cfg.messageId;
		messageEl.className = "rsvp-confirm-dialog__message";
		messageEl.textContent = cfg.messageText;

		form.append(titleEl, messageEl);

		const bodyResult = cfg.buildBody?.(form, doc);

		const hasNativeModal = typeof dialog.showModal === "function";

		function settle(confirmed: boolean): void {
			if (settled) return;
			settled = true;
			if (!hasNativeModal) {
				doc.removeEventListener("keydown", handleFallbackKey);
			}
			if (activeDialogCleanup === cleanupFn) {
				activeDialogCleanup = null;
			}
			dialog.remove();
			const out = cfg.onResolve(confirmed);
			void out.callback?.();
			resolve(out.value);
		}

		function requestCancel(): void {
			if (hasNativeModal && dialog.open) {
				dialog.close("cancel");
			} else {
				settle(false);
			}
		}

		const actionsResult = cfg.buildActions(form, doc, requestCancel);
		dialog.append(form);
		container.append(dialog);

		function cleanupFn(): void {
			if (hasNativeModal && dialog.open) {
				dialog.close("");
			} else {
				settle(false);
			}
		}
		activeDialogCleanup = cleanupFn;

		function handleFallbackKey(ev: KeyboardEvent): void {
			if (ev.key === "Escape") {
				ev.preventDefault();
				ev.stopPropagation();
				settle(false);
			} else if (ev.key === "Enter") {
				if (doc.activeElement === actionsResult.cancelBtn) {
					return;
				}
				if (ev.isComposing || ev.keyCode === 229) return;
				ev.preventDefault();
				ev.stopPropagation();
				settle(true);
			}
		}

		const initialFocus = bodyResult?.focusTarget ?? actionsResult.focusTarget;
		if (initialFocus) {
			initialFocus.autofocus = true;
		}

		if (hasNativeModal) {
			attachClosedByFallback(dialog);
			dialog.addEventListener("close", () => {
				const rv = dialog.returnValue;
				dialog.returnValue = "";
				settle(rv === "confirm");
			});
			dialog.showModal();
			if (bodyResult?.selectOnOpen) {
				bodyResult.selectOnOpen.select();
			}
		} else {
			dialog.setAttribute("open", "");
			actionsResult.submitBtn?.addEventListener("click", (ev) => {
				ev.preventDefault();
				ev.stopPropagation();
				settle(true);
			});
			form.addEventListener("submit", (ev) => {
				ev.preventDefault();
				settle(true);
			});
			dialog.addEventListener("click", (ev) => {
				if (ev.target === dialog) {
					settle(false);
				}
			});
			doc.addEventListener("keydown", handleFallbackKey);
			initialFocus?.focus();
			bodyResult?.selectOnOpen?.select();
		}
	});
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
	return openModalDialog(targetOrOptions, maybeOptions, (options) => {
		const isDanger =
			options.variant === "danger" || options.confirmVariant === "danger";
		return {
			titleId: "rsvp-confirm-dialog-title",
			messageId: "rsvp-confirm-dialog-message",
			titleText: options.title,
			messageText: options.message,
			buildActions: (form, doc, requestCancel) => {
				const actions = doc.createElement("div");
				actions.className = "rsvp-confirm-dialog__actions";

				const cancelBtn = doc.createElement("button");
				cancelBtn.type = "button";
				cancelBtn.className =
					"rsvp-confirm-dialog__btn rsvp-confirm-dialog__btn--cancel";
				cancelBtn.setAttribute("data-action", "dialog-cancel");
				cancelBtn.textContent = options.cancelText ?? "Cancel";
				cancelBtn.addEventListener("click", (ev) => {
					ev.stopPropagation();
					requestCancel();
				});

				const confirmBtn = doc.createElement("button");
				confirmBtn.type = "submit";
				confirmBtn.value = "confirm";
				const variantClass = isDanger
					? "rsvp-confirm-dialog__btn--danger"
					: "rsvp-confirm-dialog__btn--primary";
				confirmBtn.className = `rsvp-confirm-dialog__btn ${variantClass}`;
				confirmBtn.setAttribute("data-action", "dialog-confirm");
				confirmBtn.textContent = options.confirmText ?? "Confirm";

				actions.append(cancelBtn, confirmBtn);
				form.append(actions);

				return {
					focusTarget: isDanger ? cancelBtn : confirmBtn,
					cancelBtn,
					submitBtn: confirmBtn,
				};
			},
			onResolve: (confirmed) => ({
				value: confirmed,
				callback: confirmed ? options.onConfirm : options.onCancel,
			}),
		};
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
	return openModalDialog(targetOrOptions, maybeOptions, (options) => {
		const titleText =
			options.title ??
			(options.variant === "error"
				? "Error"
				: options.variant === "warning"
					? "Warning"
					: "Notice");
		return {
			titleId: "rsvp-alert-dialog-title",
			messageId: "rsvp-alert-dialog-message",
			titleText,
			messageText: options.message,
			...(options.variant
				? { variantClass: `rsvp-dialog--${options.variant}` }
				: {}),
			buildActions: (form, doc) => {
				const actions = doc.createElement("div");
				actions.className = "rsvp-confirm-dialog__actions";

				const okBtn = doc.createElement("button");
				okBtn.type = "submit";
				okBtn.value = "confirm";
				okBtn.className =
					"rsvp-confirm-dialog__btn rsvp-confirm-dialog__btn--primary";
				okBtn.setAttribute("data-action", "dialog-ok");
				okBtn.textContent = options.okText ?? "OK";

				actions.append(okBtn);
				form.append(actions);

				return { focusTarget: okBtn, submitBtn: okBtn };
			},
			onResolve: () => ({
				value: undefined,
				callback: options.onOk,
			}),
		};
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
	let inputEl: HTMLInputElement | undefined;

	return openModalDialog(targetOrOptions, maybeOptions, (options) => ({
		titleId: "rsvp-prompt-dialog-title",
		messageId: "rsvp-prompt-dialog-message",
		titleText: options.title,
		messageText: options.message,
		buildBody: (form, doc) => {
			inputEl = doc.createElement("input");
			inputEl.type = "text";
			inputEl.className = "rsvp-dialog__input";
			inputEl.setAttribute("aria-label", options.title);
			inputEl.value = options.defaultValue ?? "";
			if (options.placeholder) {
				inputEl.placeholder = options.placeholder;
			}
			form.append(inputEl);
			return { focusTarget: inputEl, selectOnOpen: inputEl };
		},
		buildActions: (form, doc, requestCancel) => {
			const actions = doc.createElement("div");
			actions.className = "rsvp-confirm-dialog__actions";

			const cancelBtn = doc.createElement("button");
			cancelBtn.type = "button";
			cancelBtn.className =
				"rsvp-confirm-dialog__btn rsvp-confirm-dialog__btn--cancel";
			cancelBtn.setAttribute("data-action", "dialog-cancel");
			cancelBtn.textContent = options.cancelText ?? "Cancel";
			cancelBtn.addEventListener("click", (ev) => {
				ev.stopPropagation();
				requestCancel();
			});

			const submitBtn = doc.createElement("button");
			submitBtn.type = "submit";
			submitBtn.value = "confirm";
			submitBtn.className =
				"rsvp-confirm-dialog__btn rsvp-confirm-dialog__btn--primary";
			submitBtn.setAttribute("data-action", "dialog-confirm");
			submitBtn.textContent = options.confirmText ?? "Submit";

			actions.append(cancelBtn, submitBtn);
			form.append(actions);

			return { cancelBtn, submitBtn };
		},
		onResolve: (confirmed) => {
			if (confirmed) {
				const val = inputEl?.value ?? "";
				return {
					value: val,
					callback: options.onConfirm
						? () => options.onConfirm?.(val)
						: undefined,
				};
			}
			return {
				value: null,
				callback: options.onCancel,
			};
		},
	}));
}
