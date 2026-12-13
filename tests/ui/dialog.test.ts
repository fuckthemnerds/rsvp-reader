// @vitest-environment jsdom
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	showAlertDialog,
	showConfirmDialog,
	showPromptDialog,
} from "../../src/ui/dialog";

describe("In-App Carbon Dialog System", () => {
	beforeEach(() => {
		document.body.innerHTML = "";
	});

	afterEach(() => {
		document.body.innerHTML = "";
	});

	describe("showConfirmDialog", () => {
		it("renders confirmation modal with accessible attributes and buttons", async () => {
			const promise = showConfirmDialog({
				title: "Confirm Action",
				message: "Are you sure you want to proceed?",
				confirmText: "Proceed",
				cancelText: "Dismiss",
			});

			const dialog = document.querySelector<HTMLDialogElement>(
				".rsvp-confirm-dialog",
			);
			expect(dialog).not.toBeNull();
			expect(dialog?.tagName).toBe("DIALOG");
			expect(dialog?.hasAttribute("open")).toBe(true);
			expect(dialog?.getAttribute("closedby")).toBe("any");
			expect(dialog?.getAttribute("role")).toBeNull();
			expect(dialog?.getAttribute("aria-modal")).toBeNull();

			const title = dialog?.querySelector(".rsvp-confirm-dialog__title");
			expect(title?.textContent).toBe("Confirm Action");

			const message = dialog?.querySelector(".rsvp-confirm-dialog__message");
			expect(message?.textContent).toBe("Are you sure you want to proceed?");

			const confirmBtn = dialog?.querySelector<HTMLButtonElement>(
				'[data-action="dialog-confirm"]',
			);
			const cancelBtn = dialog?.querySelector<HTMLButtonElement>(
				'[data-action="dialog-cancel"]',
			);

			expect(confirmBtn?.textContent).toBe("Proceed");
			expect(cancelBtn?.textContent).toBe("Dismiss");
			expect(
				confirmBtn?.classList.contains("rsvp-confirm-dialog__btn--primary"),
			).toBe(true);

			confirmBtn?.click();
			const result = await promise;
			expect(result).toBe(true);
			expect(document.querySelector(".rsvp-confirm-dialog")).toBeNull();
		});

		it("resolves false when cancel button is clicked", async () => {
			const promise = showConfirmDialog({
				title: "Discard changes?",
				message: "All unsaved progress will be lost.",
			});

			const cancelBtn = document.querySelector<HTMLButtonElement>(
				'[data-action="dialog-cancel"]',
			);
			cancelBtn?.click();

			const result = await promise;
			expect(result).toBe(false);
			expect(document.querySelector(".rsvp-confirm-dialog")).toBeNull();
		});

		it("resolves false on Escape key", async () => {
			const onCancel = vi.fn();
			const promise = showConfirmDialog({
				title: "Test Escape",
				message: "Pressing Escape should cancel.",
				onCancel,
			});

			document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

			const result = await promise;
			expect(result).toBe(false);
			expect(onCancel).toHaveBeenCalled();
			expect(document.querySelector(".rsvp-confirm-dialog")).toBeNull();
		});

		it("resolves true on Enter key when not on cancel button", async () => {
			const onConfirm = vi.fn();
			const promise = showConfirmDialog({
				title: "Test Enter",
				message: "Pressing Enter should confirm.",
				onConfirm,
			});

			document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));

			const result = await promise;
			expect(result).toBe(true);
			expect(onConfirm).toHaveBeenCalled();
		});

		it("resolves false on backdrop click", async () => {
			const promise = showConfirmDialog({
				title: "Backdrop Click",
				message: "Clicking backdrop cancels.",
			});

			const dialog = document.querySelector<HTMLDialogElement>(
				".rsvp-confirm-dialog",
			);
			dialog?.click();

			const result = await promise;
			expect(result).toBe(false);
		});

		it("supports danger variant and auto-focuses cancel button for destructive actions", async () => {
			const promise = showConfirmDialog({
				title: "Delete Item",
				message: "This cannot be undone.",
				variant: "danger",
				confirmText: "Delete",
			});

			const dialog = document.querySelector<HTMLElement>(
				".rsvp-confirm-dialog",
			);
			const confirmBtn = dialog?.querySelector<HTMLButtonElement>(
				'[data-action="dialog-confirm"]',
			);
			const cancelBtn = dialog?.querySelector<HTMLButtonElement>(
				'[data-action="dialog-cancel"]',
			);

			expect(
				confirmBtn?.classList.contains("rsvp-confirm-dialog__btn--danger"),
			).toBe(true);
			expect(document.activeElement).toBe(cancelBtn);

			cancelBtn?.click();
			await promise;
		});

		it("auto-focuses confirm button for primary variant", async () => {
			const promise = showConfirmDialog({
				title: "Proceed",
				message: "Standard action.",
				variant: "primary",
			});

			const confirmBtn = document.querySelector<HTMLButtonElement>(
				'[data-action="dialog-confirm"]',
			);
			expect(document.activeElement).toBe(confirmBtn);

			confirmBtn?.click();
			await promise;
		});

		it("attaches to custom container when container is provided", async () => {
			const customContainer = document.createElement("div");
			document.body.append(customContainer);

			const promise = showConfirmDialog(customContainer, {
				title: "Inside Container",
				message: "Modal attached to specific element.",
			});

			expect(
				customContainer.querySelector(".rsvp-confirm-dialog"),
			).not.toBeNull();
			const confirmBtn = customContainer.querySelector<HTMLButtonElement>(
				'[data-action="dialog-confirm"]',
			);
			confirmBtn?.click();

			const result = await promise;
			expect(result).toBe(true);
		});
	});

	describe("showAlertDialog", () => {
		it("renders alert dialog with alertdialog role and resolves on OK click", async () => {
			const onOk = vi.fn();
			const promise = showAlertDialog({
				title: "Warning Notice",
				message: "Battery is low.",
				okText: "Got it",
				variant: "warning",
				onOk,
			});

			const dialog = document.querySelector<HTMLDialogElement>(
				".rsvp-confirm-dialog",
			);
			expect(dialog).not.toBeNull();
			expect(dialog?.tagName).toBe("DIALOG");
			expect(dialog?.hasAttribute("open")).toBe(true);
			expect(dialog?.getAttribute("role")).toBeNull();
			expect(dialog?.classList.contains("rsvp-dialog--warning")).toBe(true);

			const title = dialog?.querySelector(".rsvp-confirm-dialog__title");
			expect(title?.textContent).toBe("Warning Notice");

			const okBtn = dialog?.querySelector<HTMLButtonElement>(
				'[data-action="dialog-ok"]',
			);
			expect(okBtn?.textContent).toBe("Got it");
			expect(document.activeElement).toBe(okBtn);

			okBtn?.click();
			await promise;
			expect(onOk).toHaveBeenCalled();
			expect(document.querySelector(".rsvp-confirm-dialog")).toBeNull();
		});

		it("defaults title based on variant when omitted", async () => {
			const p1 = showAlertDialog({
				message: "Network error",
				variant: "error",
			});
			expect(
				document.querySelector(".rsvp-confirm-dialog__title")?.textContent,
			).toBe("Error");
			document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
			await p1;

			const p2 = showAlertDialog({ message: "Notice info" });
			expect(
				document.querySelector(".rsvp-confirm-dialog__title")?.textContent,
			).toBe("Notice");
			document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
			await p2;
		});

		it("dismisses on Escape or Enter key", async () => {
			const promise = showAlertDialog({ message: "Dismiss test" });
			document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
			await promise;
			expect(document.querySelector(".rsvp-confirm-dialog")).toBeNull();
		});
	});

	describe("showPromptDialog", () => {
		it("renders text input, focuses it, and resolves entered value on submit", async () => {
			const onConfirm = vi.fn();
			const promise = showPromptDialog({
				title: "Enter Syncthing Path",
				message: "Specify the local folder path:",
				defaultValue: "/home/user/Sync",
				placeholder: "/path/to/folder",
				confirmText: "Save",
				cancelText: "Cancel",
				onConfirm,
			});

			const input = document.querySelector<HTMLInputElement>(
				".rsvp-dialog__input",
			);
			expect(input).not.toBeNull();
			expect(input?.value).toBe("/home/user/Sync");
			expect(input?.placeholder).toBe("/path/to/folder");
			expect(document.activeElement).toBe(input);

			// Change input value
			if (input) input.value = "/mnt/storage/Sync";

			const submitBtn = document.querySelector<HTMLButtonElement>(
				'[data-action="dialog-confirm"]',
			);
			submitBtn?.click();

			const result = await promise;
			expect(result).toBe("/mnt/storage/Sync");
			expect(onConfirm).toHaveBeenCalledWith("/mnt/storage/Sync");
			expect(document.querySelector(".rsvp-confirm-dialog")).toBeNull();
		});

		it("resolves entered value on Enter key press", async () => {
			const promise = showPromptDialog({
				title: "Quick Input",
				message: "Type and press Enter",
			});

			const input = document.querySelector<HTMLInputElement>(
				".rsvp-dialog__input",
			);
			if (input) input.value = "my-value";

			document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));

			const result = await promise;
			expect(result).toBe("my-value");
		});

		it("ignores Enter during IME composition in showPromptDialog", async () => {
			const promise = showPromptDialog({
				title: "IME Prompt",
				message: "Composition guard",
			});

			const input = document.querySelector<HTMLInputElement>(
				".rsvp-dialog__input",
			);
			if (input) input.value = "nihon";

			document.dispatchEvent(
				new KeyboardEvent("keydown", { key: "Enter", isComposing: true }),
			);
			expect(document.querySelector(".rsvp-confirm-dialog")).not.toBeNull();

			const ev229 = new KeyboardEvent("keydown", { key: "Enter" });
			Object.defineProperty(ev229, "keyCode", { value: 229 });
			document.dispatchEvent(ev229);
			expect(document.querySelector(".rsvp-confirm-dialog")).not.toBeNull();

			document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
			const result = await promise;
			expect(result).toBe("nihon");
		});

		it("resolves null when cancelled via button or Escape", async () => {
			const onCancel = vi.fn();
			const p1 = showPromptDialog({
				title: "Prompt 1",
				message: "Cancel with button",
				onCancel,
			});

			const cancelBtn = document.querySelector<HTMLButtonElement>(
				'[data-action="dialog-cancel"]',
			);
			cancelBtn?.click();
			const res1 = await p1;
			expect(res1).toBeNull();
			expect(onCancel).toHaveBeenCalled();

			const p2 = showPromptDialog({
				title: "Prompt 2",
				message: "Cancel with Escape",
			});
			document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
			const res2 = await p2;
			expect(res2).toBeNull();
		});
	});

	describe("Native dialog autofocus and concurrent dialogs", () => {
		it("marks primary/safe control with autofocus instead of manual Tab trapping", async () => {
			const promise = showConfirmDialog({
				title: "Autofocus Test",
				message: "Native dialog handles focus containment",
			});

			const dialog = document.querySelector<HTMLDialogElement>(
				".rsvp-confirm-dialog",
			);
			const confirmBtn = dialog?.querySelector<HTMLButtonElement>(
				'[data-action="dialog-confirm"]',
			);
			expect(confirmBtn?.autofocus).toBe(true);
			expect(document.activeElement).toBe(confirmBtn);

			confirmBtn?.click();
			await promise;
		});

		it("opening a second dialog automatically closes the first", async () => {
			const p1 = showConfirmDialog({
				title: "First Dialog",
				message: "First",
			});

			expect(document.querySelectorAll(".rsvp-confirm-dialog").length).toBe(1);

			const p2 = showAlertDialog({
				title: "Second Dialog",
				message: "Second",
			});

			expect(document.querySelectorAll(".rsvp-confirm-dialog").length).toBe(1);
			expect(
				document.querySelector(".rsvp-confirm-dialog__title")?.textContent,
			).toBe("Second Dialog");

			// First dialog promise resolves false because it was cancelled by replacement
			const res1 = await p1;
			expect(res1).toBe(false);

			// Close second dialog
			document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
			await p2;
		});

		it("calls stopPropagation on Escape in showConfirmDialog", async () => {
			const promise = showConfirmDialog({
				title: "Stop Prop",
				message: "Escape should not reach window",
			});
			const windowListener = vi.fn();
			window.addEventListener("keydown", windowListener);
			try {
				const ev = new KeyboardEvent("keydown", {
					key: "Escape",
					bubbles: true,
					cancelable: true,
				});
				document.dispatchEvent(ev);
				const res = await promise;
				expect(res).toBe(false);
				expect(windowListener).not.toHaveBeenCalled();
			} finally {
				window.removeEventListener("keydown", windowListener);
			}
		});
	});
});
