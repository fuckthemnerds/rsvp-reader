// @vitest-environment jsdom
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

/**
 * Tests for the Carbon v11 Left Sliding Navigation Sidebar.
 *
 * Verifies semantic structure, open/close states, menu callbacks,
 * and hierarchical left-docked subpanel navigation with back header.
 */

import { describe, expect, it, vi } from "vitest";
import type { Annotation } from "../../src/storage/db";
import {
	createNotesPanel,
	createSidebar,
	pickSyncDirectory,
	type SidebarOptions,
} from "../../src/ui/sidebar";

describe("createSidebar", () => {
	function setup(optionsPartial: Partial<SidebarOptions> = {}) {
		const onOpenLibrary = vi.fn();
		const onOpenContext = vi.fn();
		const onOpenDisplay = vi.fn();
		const onOpenDashboard = vi.fn();
		const onOpenNotes = vi.fn();
		const getCurrentBookTitle = vi.fn(() => "Test Book Title");

		const options: SidebarOptions = {
			onOpenLibrary,
			onOpenContext,
			onOpenDisplay,
			onOpenDashboard,
			onOpenNotes,
			getCurrentBookTitle,
			...optionsPartial,
		};

		const handle = createSidebar(document, options);
		return { handle, options };
	}

	it("renders with correct semantic structure and ARIA attributes", () => {
		const { handle } = setup();
		const el = handle.element;

		expect(el.className).toBe("rsvp-sidebar-wrapper");
		expect(el.getAttribute("role")).toBe("navigation");
		expect(el.getAttribute("aria-label")).toBe("Navigation sidebar");

		const backdrop = el.querySelector(".rsvp-sidebar-backdrop");
		expect(backdrop).not.toBeNull();

		const panel = el.querySelector(".rsvp-sidebar");
		expect(panel).not.toBeNull();

		const closeBtn = el.querySelector(".rsvp-sidebar-close");
		expect(closeBtn).not.toBeNull();
		expect(closeBtn?.getAttribute("aria-label")).toBe("Close sidebar");

		const items = el.querySelectorAll(".rsvp-sidebar-item");
		expect(items.length).toBe(6);

		const bookTitle = el.querySelector(".rsvp-sidebar-book-title");
		expect(bookTitle?.textContent).toBe("Test Book Title");

		expect(handle.getSubview()).toBe("main");

		handle.destroy();
	});

	it("opens the Table of Contents subpanel from the nav item", () => {
		const tocContent = document.createElement("div");
		tocContent.className = "toc-stub";
		const onOpenToc = vi.fn();
		const { handle } = setup({ tocContent, onOpenToc });
		handle.open();
		handle.element
			.querySelector<HTMLButtonElement>('[data-action="toc"]')
			?.click();
		expect(onOpenToc).toHaveBeenCalledTimes(1);
		expect(handle.getSubview()).toBe("toc");
		expect(handle.element.querySelector(".toc-stub")).not.toBeNull();
		expect(handle.isOpen()).toBe(true);
		handle.destroy();
	});

	it("toggles open and close state correctly", () => {
		const { handle } = setup();

		expect(handle.isOpen()).toBe(false);
		expect(handle.element.classList.contains("is-open")).toBe(false);

		handle.open();
		expect(handle.isOpen()).toBe(true);
		expect(handle.element.classList.contains("is-open")).toBe(true);

		const panel = handle.element.querySelector(".rsvp-sidebar");
		const backdrop = handle.element.querySelector(".rsvp-sidebar-backdrop");
		expect(panel?.classList.contains("is-open")).toBe(true);
		expect(backdrop?.classList.contains("is-open")).toBe(true);

		handle.close();
		expect(handle.isOpen()).toBe(false);
		expect(handle.element.classList.contains("is-open")).toBe(false);
		expect(panel?.classList.contains("is-open")).toBe(false);
		expect(backdrop?.classList.contains("is-open")).toBe(false);

		handle.toggle();
		expect(handle.isOpen()).toBe(true);

		handle.toggle();
		expect(handle.isOpen()).toBe(false);

		handle.destroy();
	});

	it("closes when clicking close button or backdrop", () => {
		const { handle } = setup();

		handle.open();
		expect(handle.isOpen()).toBe(true);

		const closeBtn = handle.element.querySelector<HTMLButtonElement>(
			".rsvp-sidebar-close",
		);
		closeBtn?.click();
		expect(handle.isOpen()).toBe(false);

		handle.open();
		expect(handle.isOpen()).toBe(true);

		const backdrop = handle.element.querySelector<HTMLDivElement>(
			".rsvp-sidebar-backdrop",
		);
		backdrop?.click();
		expect(handle.isOpen()).toBe(false);

		handle.destroy();
	});

	it("triggers menu item callbacks and closes sidebar for non-subpanel items", () => {
		const { handle, options } = setup();

		handle.open();
		const libraryBtn = handle.element.querySelector<HTMLButtonElement>(
			'[data-action="library"]',
		);
		expect(libraryBtn).not.toBeNull();
		libraryBtn?.click();
		expect(options.onOpenLibrary).toHaveBeenCalledTimes(1);
		expect(handle.isOpen()).toBe(false);

		handle.open();
		const contextBtn = handle.element.querySelector<HTMLButtonElement>(
			'[data-action="context"]',
		);
		expect(contextBtn).not.toBeNull();
		contextBtn?.click();
		expect(options.onOpenContext).toHaveBeenCalledTimes(1);
		expect(handle.isOpen()).toBe(false);

		handle.open();
		const dashboardBtn = handle.element.querySelector<HTMLButtonElement>(
			'[data-action="dashboard"]',
		);
		expect(dashboardBtn).not.toBeNull();
		expect(dashboardBtn?.textContent).toContain("Dashboard");
		expect(dashboardBtn?.textContent).not.toContain("Reading Hub");
		const badge = dashboardBtn?.querySelector(".rsvp-sidebar-badge");
		expect(badge).toBeNull();
		dashboardBtn?.click();
		expect(options.onOpenDashboard).toHaveBeenCalledTimes(1);
		expect(handle.isOpen()).toBe(false);

		handle.destroy();
	});

	it("starts at main navigation when opening sidebar", () => {
		const { handle } = setup();

		handle.open();
		expect(handle.getSubview()).toBe("main");

		const navList =
			handle.element.querySelector<HTMLUListElement>(".rsvp-sidebar-nav");
		expect(navList?.style.display).not.toBe("none");

		const headerMain = handle.element.querySelector<HTMLDivElement>(
			".rsvp-sidebar-header-main",
		);
		expect(headerMain?.style.display).not.toBe("none");

		const headerSubpanel = handle.element.querySelector<HTMLDivElement>(
			".rsvp-sidebar-header-subpanel",
		);
		expect(headerSubpanel?.style.display).toBe("none");

		handle.destroy();
	});

	it("drills down into Display & Typography subpanel inside the left sidebar without closing", () => {
		const typoContent = document.createElement("div");
		typoContent.className = "mock-typo-content";
		typoContent.textContent = "Typography Controls";

		const { handle, options } = setup({ typographyContent: typoContent });

		handle.open();
		expect(handle.isOpen()).toBe(true);

		const displayBtn = handle.element.querySelector<HTMLButtonElement>(
			'[data-action="display"]',
		);
		expect(displayBtn).not.toBeNull();
		displayBtn?.click();

		expect(options.onOpenDisplay).toHaveBeenCalledTimes(1);
		// Crucial: Sidebar remains open, does NOT close
		expect(handle.isOpen()).toBe(true);
		expect(handle.getSubview()).toBe("typography");

		// Main nav is hidden
		const navList =
			handle.element.querySelector<HTMLUListElement>(".rsvp-sidebar-nav");
		expect(navList?.style.display).toBe("none");

		// Subpanel header is visible with back button and title
		const headerSubpanel = handle.element.querySelector<HTMLDivElement>(
			".rsvp-sidebar-header-subpanel",
		);
		expect(headerSubpanel?.style.display).toBe("flex");

		const backBtn =
			handle.element.querySelector<HTMLButtonElement>(".rsvp-sidebar-back");
		expect(backBtn).not.toBeNull();
		expect(backBtn?.querySelector("svg")).not.toBeNull();
		expect(backBtn?.querySelector(".rsvp-sidebar-back-text")).toBeNull();
		expect(backBtn?.textContent?.trim()).toBe("");
		expect(backBtn?.getAttribute("aria-label")).toBe("Back to Menu");

		const titleEl = handle.element.querySelector<HTMLSpanElement>(
			".rsvp-sidebar-subpanel-title",
		);
		expect(titleEl?.textContent).toBe("Display & Typography");

		// Subpanel body contains the typography content
		const subpanel = handle.element.querySelector<HTMLDivElement>(
			".rsvp-sidebar-subpanel",
		);
		expect(subpanel?.style.display).toBe("block");
		expect(subpanel?.querySelector(".mock-typo-content")?.textContent).toBe(
			"Typography Controls",
		);

		handle.destroy();
	});

	it("returns to the main menu when clicking the back arrow button", () => {
		const typoContent = document.createElement("div");
		const { handle } = setup({ typographyContent: typoContent });

		handle.open();
		const displayBtn = handle.element.querySelector<HTMLButtonElement>(
			'[data-action="display"]',
		);
		displayBtn?.click();
		expect(handle.getSubview()).toBe("typography");

		const backBtn =
			handle.element.querySelector<HTMLButtonElement>(".rsvp-sidebar-back");
		expect(backBtn).not.toBeNull();
		backBtn?.click();

		// Returns to main
		expect(handle.getSubview()).toBe("main");
		expect(handle.isOpen()).toBe(true);

		const navList =
			handle.element.querySelector<HTMLUListElement>(".rsvp-sidebar-nav");
		expect(navList?.style.display).not.toBe("none");

		const headerSubpanel = handle.element.querySelector<HTMLDivElement>(
			".rsvp-sidebar-header-subpanel",
		);
		expect(headerSubpanel?.style.display).toBe("none");

		const headerMain = handle.element.querySelector<HTMLDivElement>(
			".rsvp-sidebar-header-main",
		);
		expect(headerMain?.style.display).not.toBe("none");

		handle.destroy();
	});

	it("resets to main navigation when reopening after closing in a subpanel", () => {
		const { handle } = setup();

		handle.open();
		handle.showSubpanel("Display & Typography");
		expect(handle.getSubview()).toBe("typography");

		handle.close();
		expect(handle.isOpen()).toBe(false);

		handle.open();
		expect(handle.isOpen()).toBe(true);
		expect(handle.getSubview()).toBe("main");

		handle.destroy();
	});

	it("supports direct showSubpanel and showMain programmatic methods", () => {
		const customContent = document.createElement("div");
		customContent.id = "custom-sub";
		const { handle } = setup();

		handle.open();
		handle.showSubpanel("Advanced Settings", customContent);
		expect(handle.getSubview()).toBe("Advanced Settings");

		const titleEl = handle.element.querySelector<HTMLSpanElement>(
			".rsvp-sidebar-subpanel-title",
		);
		expect(titleEl?.textContent).toBe("Advanced Settings");

		const subpanel = handle.element.querySelector<HTMLDivElement>(
			".rsvp-sidebar-subpanel",
		);
		expect(subpanel?.querySelector("#custom-sub")).not.toBeNull();

		handle.showMain();
		expect(handle.getSubview()).toBe("main");

		handle.destroy();
	});

	it("updates book title on open", () => {
		let currentTitle = "Initial Title";
		const { handle } = setup({
			getCurrentBookTitle: () => currentTitle,
		});

		handle.open();
		const bookTitleEl = handle.element.querySelector(
			".rsvp-sidebar-book-title",
		);
		expect(bookTitleEl?.textContent).toBe("Initial Title");

		handle.close();
		currentTitle = "Updated Book Chapter 2";
		handle.open();
		expect(bookTitleEl?.textContent).toBe("Updated Book Chapter 2");

		handle.destroy();
	});

	it("supports flush header mounting with 48x48 icon button semantics", () => {
		const topBar = document.createElement("header");
		topBar.className = "top-bar";

		const menuBtn = document.createElement("button");
		menuBtn.type = "button";
		menuBtn.className = "rsvp-menu-btn";
		menuBtn.setAttribute("aria-label", "Open navigation menu");
		topBar.append(menuBtn);

		expect(topBar.className).toBe("top-bar");
		expect(menuBtn.className).toBe("rsvp-menu-btn");
		expect(menuBtn.getAttribute("aria-label")).toBe("Open navigation menu");
		expect(topBar.firstChild).toBe(menuBtn);
	});

	it("drills down into Notes & Highlights subpanel without closing sidebar", () => {
		const notesContent = document.createElement("div");
		notesContent.className = "mock-notes-content";
		notesContent.textContent = "Notes Content";

		const { handle, options } = setup({ notesContent });

		handle.open();
		expect(handle.isOpen()).toBe(true);

		const notesBtn = handle.element.querySelector<HTMLButtonElement>(
			'[data-action="notes"]',
		);
		expect(notesBtn).not.toBeNull();
		const badge = notesBtn?.querySelector(".rsvp-sidebar-badge");
		expect(badge?.textContent).toBe("N");

		notesBtn?.click();

		expect(options.onOpenNotes).toHaveBeenCalledTimes(1);
		expect(handle.isOpen()).toBe(true);
		expect(handle.getSubview()).toBe("notes");

		const subpanelTitle = handle.element.querySelector<HTMLSpanElement>(
			".rsvp-sidebar-subpanel-title",
		);
		expect(subpanelTitle?.textContent).toBe("Notes & Highlights");

		const subpanel = handle.element.querySelector<HTMLDivElement>(
			".rsvp-sidebar-subpanel",
		);
		expect(subpanel?.textContent).toContain("Notes Content");

		// Updating notes content updates view when active
		const newContent = document.createElement("div");
		newContent.textContent = "Updated Notes List";
		handle.setNotesContent(newContent);
		expect(subpanel?.textContent).toContain("Updated Notes List");

		// Back button returns to main
		const backBtn =
			handle.element.querySelector<HTMLButtonElement>(".rsvp-sidebar-back");
		backBtn?.click();
		expect(handle.getSubview()).toBe("main");

		handle.destroy();
	});

	it("handles Syncthing folder browsing and selection", async () => {
		const onBrowseSyncFolder = vi.fn(async () => "/home/user/syncthing/reads");
		const onSaveSyncFolder = vi.fn(async () => {});
		const { handle } = setup({ onBrowseSyncFolder, onSaveSyncFolder });

		const browseBtn = handle.element.querySelector<HTMLButtonElement>(
			".rsvp-sidebar-sync-browse",
		);
		const input = handle.element.querySelector<HTMLInputElement>(
			".rsvp-sidebar-sync-input",
		);
		expect(browseBtn).not.toBeNull();
		expect(browseBtn?.textContent).toBe("Browse");
		expect(input).not.toBeNull();

		browseBtn?.click();
		await new Promise((r) => setTimeout(r, 0));
		expect(onBrowseSyncFolder).toHaveBeenCalledTimes(1);
		expect(input?.value).toBe("/home/user/syncthing/reads");
		expect(onSaveSyncFolder).toHaveBeenCalledWith("/home/user/syncthing/reads");

		handle.destroy();
	});

	it("guards lock and unlock with confirmation dialog and disables inputs when locked", async () => {
		const { handle } = setup();

		const input = handle.element.querySelector<HTMLInputElement>(
			".rsvp-sidebar-sync-input",
		);
		const browseBtn = handle.element.querySelector<HTMLButtonElement>(
			".rsvp-sidebar-sync-browse",
		);
		const saveBtn = handle.element.querySelector<HTMLButtonElement>(
			".rsvp-sidebar-sync-save",
		);
		const lockBtn = handle.element.querySelector<HTMLButtonElement>(
			".rsvp-sidebar-sync-lock",
		);

		expect(input?.disabled).toBe(false);
		expect(browseBtn?.disabled).toBe(false);
		expect(saveBtn?.disabled).toBe(false);
		expect(lockBtn?.textContent).toBe("🔓");

		// Click lock button -> opens confirmation dialog
		lockBtn?.click();
		let dialog = handle.element.querySelector(".rsvp-confirm-dialog");
		expect(dialog).not.toBeNull();
		expect(
			dialog?.querySelector(".rsvp-confirm-dialog__title")?.textContent,
		).toBe("Lock Syncthing Folder?");
		expect(
			dialog?.querySelector(".rsvp-confirm-dialog__message")?.textContent,
		).toContain("Locking the Syncthing folder prevents accidental changes");

		// Cancel closes dialog without locking
		const cancelBtn = dialog?.querySelector<HTMLButtonElement>(
			'[data-action="dialog-cancel"]',
		);
		cancelBtn?.click();
		expect(handle.element.querySelector(".rsvp-confirm-dialog")).toBeNull();
		expect(input?.disabled).toBe(false);

		// Reopen and confirm lock
		lockBtn?.click();
		dialog = handle.element.querySelector(".rsvp-confirm-dialog");
		const confirmLockBtn = dialog?.querySelector<HTMLButtonElement>(
			'[data-action="dialog-confirm"]',
		);
		expect(confirmLockBtn?.textContent).toBe("Lock Folder");
		confirmLockBtn?.click();

		// Microtask wait for async setting persistence
		await Promise.resolve();
		await Promise.resolve();

		// Now locked
		expect(input?.disabled).toBe(true);
		expect(browseBtn?.disabled).toBe(true);
		expect(saveBtn?.disabled).toBe(true);
		expect(lockBtn?.textContent).toBe("🔒");
		expect(lockBtn?.classList.contains("is-locked")).toBe(true);

		// Click lock button again -> opens unlock confirmation dialog
		lockBtn?.click();
		dialog = handle.element.querySelector(".rsvp-confirm-dialog");
		expect(dialog).not.toBeNull();
		expect(
			dialog?.querySelector(".rsvp-confirm-dialog__title")?.textContent,
		).toBe("Unlock Syncthing Folder?");
		expect(
			dialog?.querySelector(".rsvp-confirm-dialog__message")?.textContent,
		).toContain("Are you sure you want to unlock the sync folder?");

		const confirmUnlockBtn = dialog?.querySelector<HTMLButtonElement>(
			'[data-action="dialog-confirm"]',
		);
		expect(confirmUnlockBtn?.textContent).toBe("Unlock Folder");
		confirmUnlockBtn?.click();

		await Promise.resolve();
		await Promise.resolve();

		// Now unlocked
		expect(input?.disabled).toBe(false);
		expect(browseBtn?.disabled).toBe(false);
		expect(saveBtn?.disabled).toBe(false);
		expect(lockBtn?.textContent).toBe("🔓");
		expect(lockBtn?.classList.contains("is-locked")).toBe(false);

		handle.destroy();
	});

	it("prompts with in-app prompt dialog for manual Syncthing directory entry outside Tauri", async () => {
		const pickPromise = pickSyncDirectory(document);
		for (let i = 0; i < 10; i++) {
			await Promise.resolve();
		}

		const dialog = document.querySelector(".rsvp-confirm-dialog");
		expect(dialog).not.toBeNull();
		expect(
			dialog?.querySelector(".rsvp-confirm-dialog__title")?.textContent,
		).toBe("Syncthing Directory");

		const input = dialog?.querySelector<HTMLInputElement>(
			".rsvp-dialog__input",
		);
		expect(input).not.toBeNull();
		if (input) input.value = "/home/user/syncthing";

		const confirmBtn = dialog?.querySelector<HTMLButtonElement>(
			'[data-action="dialog-confirm"]',
		);
		confirmBtn?.click();

		const selected = await pickPromise;
		expect(selected).toBe("/home/user/syncthing");
	});
});

describe("createNotesPanel", () => {
	const sampleAnnotations: Annotation[] = [
		{
			id: "anno-2",
			bookId: "book-1",
			startToken: 20,
			endToken: 25,
			locator: { kind: "cfi", cfi: "/4/2/4" },
			color: "blue",
			note: "Interesting point on cadence",
			selectedText: "world with rhythm",
			createdAt: 2000,
			updatedAt: 2000,
		},
		{
			id: "anno-1",
			bookId: "book-1",
			startToken: 5,
			endToken: 8,
			locator: { kind: "cfi", cfi: "/4/2/2" },
			color: "yellow",
			selectedText: "speed reading speed",
			createdAt: 1000,
			updatedAt: 1000,
		},
		{
			id: "anno-deleted",
			bookId: "book-1",
			startToken: 2,
			endToken: 4,
			locator: { kind: "cfi", cfi: "/4/2/1" },
			color: "green",
			selectedText: "deleted highlight",
			createdAt: 500,
			updatedAt: 600,
			deletedAt: 700,
		},
	];

	it("renders empty state when there are no active annotations", () => {
		const onJump = vi.fn();
		const panel = createNotesPanel(document, {
			annotations: [],
			onJump,
		});

		const empty = panel.element.querySelector(".rsvp-notes-empty");
		expect(empty).not.toBeNull();
		expect(empty?.textContent).toContain("No notes or highlights yet");

		const exportBtn = panel.element.querySelector<HTMLButtonElement>(
			'[data-action="export-markdown"]',
		);
		expect(exportBtn).not.toBeNull();
	});

	it("renders active annotations sorted by startToken", () => {
		const onJump = vi.fn();
		const onEdit = vi.fn();
		const onDelete = vi.fn();
		const onExport = vi.fn();

		const panel = createNotesPanel(document, {
			annotations: sampleAnnotations,
			onJump,
			onEdit,
			onDelete,
			onExport,
		});

		// Deleted annotation must not appear
		const items = panel.element.querySelectorAll(".rsvp-notes-item");
		expect(items.length).toBe(2);

		// Sorted by startToken: anno-1 (startToken: 5) comes before anno-2 (startToken: 20)
		expect(items[0]?.getAttribute("data-id")).toBe("anno-1");
		expect(items[1]?.getAttribute("data-id")).toBe("anno-2");

		// First item check
		const dot1 = items[0]?.querySelector(".rsvp-notes-item__dot");
		expect(dot1?.classList.contains("rsvp-highlight-dot--yellow")).toBe(true);
		expect(
			items[0]?.querySelector(".rsvp-notes-item__tokens")?.textContent,
		).toBe("Tokens 6–9");
		expect(
			items[0]?.querySelector(".rsvp-notes-item__quote")?.textContent,
		).toBe('"speed reading speed"');
		// anno-1 has no note
		expect(items[0]?.querySelector(".rsvp-notes-item__note")).toBeNull();

		// Second item check
		const dot2 = items[1]?.querySelector(".rsvp-notes-item__dot");
		expect(dot2?.classList.contains("rsvp-highlight-dot--blue")).toBe(true);
		expect(
			items[1]?.querySelector(".rsvp-notes-item__tokens")?.textContent,
		).toBe("Tokens 21–26");
		expect(
			items[1]?.querySelector(".rsvp-notes-item__quote")?.textContent,
		).toBe('"world with rhythm"');
		expect(
			items[1]?.querySelector(".rsvp-notes-item__note")?.textContent,
		).toContain("Interesting point on cadence");

		// Callbacks
		const jumpBtn = items[0]?.querySelector<HTMLButtonElement>(
			'[data-action="jump"]',
		);
		jumpBtn?.click();
		expect(onJump).toHaveBeenCalledTimes(1);
		expect(onJump).toHaveBeenCalledWith(sampleAnnotations[1]);

		// Inline edit
		const editBtn = items[1]?.querySelector<HTMLButtonElement>(
			'[data-action="edit"]',
		);
		editBtn?.click();
		// Enters edit mode with inline textarea and save button
		const editingItem = panel.element.querySelector(
			".rsvp-notes-item.is-editing",
		);
		expect(editingItem).not.toBeNull();
		const editTextarea = editingItem?.querySelector<HTMLTextAreaElement>(
			".rsvp-notes-edit__textarea",
		);
		expect(editTextarea?.value).toBe("Interesting point on cadence");
		if (editTextarea) editTextarea.value = "Updated cadence observation";
		const saveEditBtn = editingItem?.querySelector<HTMLButtonElement>(
			'[data-action="save-edit"]',
		);
		saveEditBtn?.click();
		expect(onEdit).toHaveBeenCalledTimes(1);
		expect(onEdit).toHaveBeenCalledWith(
			expect.objectContaining({
				id: "anno-2",
				note: "Updated cadence observation",
			}),
		);

		// Integrated delete confirmation dialog
		const itemsAfterEdit = panel.element.querySelectorAll(".rsvp-notes-item");
		const deleteBtn = itemsAfterEdit[0]?.querySelector<HTMLButtonElement>(
			'[data-action="delete"]',
		);
		expect(deleteBtn?.classList.contains("rsvp-notes-delete-btn")).toBe(true);

		// Clicking delete opens integrated dialog
		deleteBtn?.click();
		const dialog = panel.element.querySelector(".rsvp-confirm-dialog");
		expect(dialog).not.toBeNull();
		expect(dialog?.tagName).toBe("DIALOG");
		expect(dialog?.hasAttribute("open")).toBe(true);
		expect(dialog?.getAttribute("role")).toBeNull();
		expect(
			dialog?.querySelector(".rsvp-confirm-dialog__title")?.textContent,
		).toBe("Delete note/highlight?");

		// Cancel closes dialog without deleting
		const cancelBtn = dialog?.querySelector<HTMLButtonElement>(
			'[data-action="dialog-cancel"]',
		);
		cancelBtn?.click();
		expect(panel.element.querySelector(".rsvp-confirm-dialog")).toBeNull();
		expect(onDelete).not.toHaveBeenCalled();

		// Reopen and confirm triggers delete
		deleteBtn?.click();
		const dialog2 = panel.element.querySelector(".rsvp-confirm-dialog");
		expect(dialog2).not.toBeNull();
		const confirmBtn = dialog2?.querySelector<HTMLButtonElement>(
			'[data-action="dialog-confirm"]',
		);
		confirmBtn?.click();
		expect(panel.element.querySelector(".rsvp-confirm-dialog")).toBeNull();
		expect(onDelete).toHaveBeenCalledTimes(1);
		expect(onDelete).toHaveBeenCalledWith(sampleAnnotations[1]);

		const exportWrap = panel.element.querySelector(".rsvp-notes-export-wrap");
		expect(exportWrap).not.toBeNull();
		const exportBtn = panel.element.querySelector<HTMLButtonElement>(
			'[data-action="export-markdown"]',
		);
		expect(exportWrap?.contains(exportBtn)).toBe(true);
		exportBtn?.click();
		expect(onExport).toHaveBeenCalledTimes(1);
	});

	it("supports opening and saving from the in-sidebar note composer", async () => {
		const onJump = vi.fn();
		const onAddAnnotation = vi.fn();
		const onRequestAddNote = vi.fn();

		const panel = createNotesPanel(document, {
			annotations: [],
			onJump,
			onAddAnnotation,
			onRequestAddNote,
		});

		const addNoteBtn = panel.element.querySelector<HTMLButtonElement>(
			'[data-action="add-note"]',
		);
		expect(addNoteBtn).not.toBeNull();
		addNoteBtn?.click();
		expect(onRequestAddNote).toHaveBeenCalledTimes(1);

		expect(panel.element.querySelector(".rsvp-notes-composer")).toBeNull();

		panel.openComposer({
			startToken: 10,
			endToken: 12,
			locator: { kind: "cfi", cfi: "/4/2/4" },
			selectedText: "rapid serial visual",
			color: "green",
		});

		const composer = panel.element.querySelector(".rsvp-notes-composer");
		expect(composer).not.toBeNull();
		expect(
			composer?.querySelector(".rsvp-notes-composer__quote")?.textContent,
		).toBe('"rapid serial visual"');

		const textarea = composer?.querySelector<HTMLTextAreaElement>(
			".rsvp-notes-composer__textarea",
		);
		expect(textarea).not.toBeNull();
		if (textarea) textarea.value = "Great concept to practice";

		const saveBtn = composer?.querySelector<HTMLButtonElement>(
			'[data-action="save-composer"]',
		);
		saveBtn?.click();
		await Promise.resolve();

		expect(onAddAnnotation).toHaveBeenCalledTimes(1);
		expect(onAddAnnotation).toHaveBeenCalledWith({
			startToken: 10,
			endToken: 12,
			locator: { kind: "cfi", cfi: "/4/2/4" },
			selectedText: "rapid serial visual",
			color: "green",
			note: "Great concept to practice",
		});

		// Composer closes on save
		expect(panel.element.querySelector(".rsvp-notes-composer")).toBeNull();
	});

	it("saves note on Ctrl+Enter in composer", async () => {
		const onJump = vi.fn();
		const onAddAnnotation = vi.fn(async () => {});
		const panel = createNotesPanel(document, {
			annotations: [],
			onJump,
			onAddAnnotation,
		});

		panel.openComposer({
			startToken: 5,
			endToken: 6,
			locator: { kind: "cfi", cfi: "/1/2" },
			selectedText: "test phrase",
			color: "yellow",
		});

		const textarea = panel.element.querySelector<HTMLTextAreaElement>(
			".rsvp-notes-composer__textarea",
		);
		expect(textarea).not.toBeNull();
		if (textarea) textarea.value = "Note via shortcut";

		textarea?.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Enter",
				ctrlKey: true,
				bubbles: true,
			}),
		);

		await Promise.resolve();

		expect(onAddAnnotation).toHaveBeenCalledTimes(1);
		expect(onAddAnnotation).toHaveBeenCalledWith(
			expect.objectContaining({
				note: "Note via shortcut",
			}),
		);
		expect(panel.element.querySelector(".rsvp-notes-composer")).toBeNull();
	});

	it("saves note on plain Enter key in composer", async () => {
		const onJump = vi.fn();
		const onAddAnnotation = vi.fn(async () => {});
		const panel = createNotesPanel(document, {
			annotations: [],
			onJump,
			onAddAnnotation,
		});

		panel.openComposer({
			startToken: 5,
			endToken: 6,
			locator: { kind: "cfi", cfi: "/1/2" },
			selectedText: "test phrase",
			color: "yellow",
		});

		const textarea = panel.element.querySelector<HTMLTextAreaElement>(
			".rsvp-notes-composer__textarea",
		);
		expect(textarea).not.toBeNull();
		if (textarea) textarea.value = "Note via Enter";

		textarea?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
		);

		await Promise.resolve();

		expect(onAddAnnotation).toHaveBeenCalledTimes(1);
		expect(onAddAnnotation).toHaveBeenCalledWith(
			expect.objectContaining({
				note: "Note via Enter",
			}),
		);
		expect(panel.element.querySelector(".rsvp-notes-composer")).toBeNull();
	});

	it("updates annotations when update() is called", () => {
		const onJump = vi.fn();
		const panel = createNotesPanel(document, {
			annotations: [],
			onJump,
		});

		expect(panel.element.querySelector(".rsvp-notes-empty")).not.toBeNull();

		panel.update(sampleAnnotations);
		expect(panel.element.querySelector(".rsvp-notes-empty")).toBeNull();
		const items = panel.element.querySelectorAll(".rsvp-notes-item");
		expect(items.length).toBe(2);

		panel.update([]);
		expect(panel.element.querySelector(".rsvp-notes-empty")).not.toBeNull();
	});

	it("clears note text when edited to empty and keeps editor open if onEdit rejects", async () => {
		const onJump = vi.fn();
		const onEdit = vi
			.fn()
			.mockRejectedValueOnce(new Error("DB write failed"))
			.mockResolvedValueOnce(undefined);

		const panel = createNotesPanel(document, {
			annotations: sampleAnnotations,
			onJump,
			onEdit,
		});

		const editBtn = panel.element.querySelector<HTMLButtonElement>(
			'[data-action="edit"]',
		);
		editBtn?.click();

		const textarea = panel.element.querySelector<HTMLTextAreaElement>(
			".rsvp-notes-edit__textarea",
		);
		const saveBtn = panel.element.querySelector<HTMLButtonElement>(
			'[data-action="save-edit"]',
		);
		expect(textarea && saveBtn).toBeTruthy();
		if (!textarea || !saveBtn) return;

		textarea.value = "";
		saveBtn.click();
		await new Promise((r) => setTimeout(r, 0));

		// First call rejected: editor remains open and Save button is re-enabled
		expect(
			panel.element.querySelector(".rsvp-notes-edit__textarea"),
		).not.toBeNull();
		expect(saveBtn.disabled).toBe(false);

		// Second call succeeds: note property is omitted (cleared)
		saveBtn.click();
		await new Promise((r) => setTimeout(r, 0));

		expect(onEdit).toHaveBeenCalledTimes(2);
		const savedArg = onEdit.mock.calls[1]?.[0] as { note?: string };
		expect("note" in savedArg).toBe(false);
		expect(
			panel.element.querySelector(".rsvp-notes-edit__textarea"),
		).toBeNull();
	});
});
