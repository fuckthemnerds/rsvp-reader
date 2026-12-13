// @vitest-environment jsdom
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

import { describe, expect, it, vi } from "vitest";
import {
	type ConflictDialogOptions,
	createConflictDialog,
	formatConflictDate,
	formatConflictProgress,
	showConflictDialog,
} from "../../src/ui/conflict-dialog";

describe("Carbon Conflict Dialog", () => {
	const sampleOptions: ConflictDialogOptions = {
		bookTitle: "The Great Gatsby",
		bookMd5: "e2fc714c4727ee9395f324cd2e7f331f",
		conflictFilename:
			"e2fc714c4727ee9395f324cd2e7f331f.sync-conflict-20261105-120000-DEVICE1.json",
		local: {
			tokenIndex: 120,
			totalTokens: 1000,
			progressPercent: 12,
			lastModified: 1700000000000,
			annotationCount: 4,
			wpm: 320,
		},
		remote: {
			tokenIndex: 350,
			totalTokens: 1000,
			progressPercent: 35,
			lastModified: 1700003600000,
			annotationCount: 6,
			wpm: 350,
		},
		onResolve: vi.fn(),
		onCancel: vi.fn(),
	};

	it("formats progress and date accurately", () => {
		const progStr = formatConflictProgress({
			tokenIndex: 250,
			totalTokens: 1000,
			lastModified: 1700000000000,
			annotationCount: 1,
		});
		expect(progStr).toBe("250 words (25%)");

		const explicitPctStr = formatConflictProgress({
			tokenIndex: 250,
			progressPercent: 42,
			lastModified: 1700000000000,
			annotationCount: 1,
		});
		expect(explicitPctStr).toBe("250 words (42%)");

		const dateStr = formatConflictDate(1700000000000);
		expect(dateStr).toContain("2023");
	});

	it("renders Carbon modal with correct semantic hierarchy and ARIA attributes", () => {
		const onResolve = vi.fn();
		const handle = createConflictDialog(document, {
			...sampleOptions,
			onResolve,
		});

		const el = handle.element;
		expect(el.tagName).toBe("DIALOG");
		expect(el.hasAttribute("open")).toBe(true);
		expect(el.classList.contains("cds--modal")).toBe(true);
		expect(el.classList.contains("is-visible")).toBe(true);
		expect(el.getAttribute("role")).toBeNull();
		expect(el.getAttribute("aria-modal")).toBeNull();
		expect(el.getAttribute("aria-labelledby")).toBe(
			"rsvp-conflict-dialog-heading",
		);

		const container = el.querySelector(".cds--modal-container");
		expect(container).not.toBeNull();

		const heading = el.querySelector("#rsvp-conflict-dialog-heading");
		expect(heading?.textContent).toContain("The Great Gatsby");

		const hash = el.querySelector(".rsvp-conflict-hash");
		expect(hash?.textContent).toBe(sampleOptions.bookMd5);

		handle.close();
		expect(document.querySelector(".rsvp-conflict-modal")).toBeNull();
	});

	it("renders side-by-side comparison with local and remote data", () => {
		const handle = createConflictDialog(document, sampleOptions);
		const el = handle.element;

		const localCol = el.querySelector(".rsvp-conflict-col--local");
		const remoteCol = el.querySelector(".rsvp-conflict-col--remote");
		expect(localCol).not.toBeNull();
		expect(remoteCol).not.toBeNull();

		// Local column checks
		expect(
			localCol?.querySelector(".rsvp-conflict-val--progress")?.textContent,
		).toBe("120 words (12%)");
		expect(
			localCol?.querySelector(".rsvp-conflict-val--notes")?.textContent,
		).toBe("4 items");
		expect(
			localCol?.querySelector(".rsvp-conflict-val--wpm")?.textContent,
		).toBe("320 WPM");

		// Remote column checks
		expect(
			remoteCol?.querySelector(".rsvp-conflict-val--progress")?.textContent,
		).toBe("350 words (35%)");
		expect(
			remoteCol?.querySelector(".rsvp-conflict-val--notes")?.textContent,
		).toBe("6 items");
		expect(
			remoteCol?.querySelector(".rsvp-conflict-val--wpm")?.textContent,
		).toBe("350 WPM");

		handle.close();
	});

	it("renders three distinct action buttons with exact text", () => {
		const handle = createConflictDialog(document, sampleOptions);
		const el = handle.element;

		const keepLocalBtn = el.querySelector('button[data-action="keep-local"]');
		const useRemoteBtn = el.querySelector('button[data-action="use-remote"]');
		const mergeBothBtn = el.querySelector('button[data-action="merge-both"]');

		expect(keepLocalBtn).not.toBeNull();
		expect(keepLocalBtn?.textContent).toBe("Keep Local");

		expect(useRemoteBtn).not.toBeNull();
		expect(useRemoteBtn?.textContent).toBe("Use Remote");

		expect(mergeBothBtn).not.toBeNull();
		expect(mergeBothBtn?.textContent).toBe("Merge Both");

		handle.close();
	});

	it("dispatches keep-local choice on Keep Local click", () => {
		const onResolve = vi.fn();
		const handle = createConflictDialog(document, {
			...sampleOptions,
			onResolve,
		});
		const keepLocalBtn = handle.element.querySelector<HTMLButtonElement>(
			'button[data-action="keep-local"]',
		);

		keepLocalBtn?.click();

		expect(onResolve).toHaveBeenCalledWith("keep-local");
		expect(document.querySelector(".rsvp-conflict-modal")).toBeNull();
	});

	it("dispatches use-remote choice on Use Remote click", () => {
		const onResolve = vi.fn();
		const handle = createConflictDialog(document, {
			...sampleOptions,
			onResolve,
		});
		const useRemoteBtn = handle.element.querySelector<HTMLButtonElement>(
			'button[data-action="use-remote"]',
		);

		useRemoteBtn?.click();

		expect(onResolve).toHaveBeenCalledWith("use-remote");
		expect(document.querySelector(".rsvp-conflict-modal")).toBeNull();
	});

	it("dispatches merge-both choice on Merge Both click", () => {
		const onResolve = vi.fn();
		const handle = createConflictDialog(document, {
			...sampleOptions,
			onResolve,
		});
		const mergeBothBtn = handle.element.querySelector<HTMLButtonElement>(
			'button[data-action="merge-both"]',
		);

		mergeBothBtn?.click();

		expect(onResolve).toHaveBeenCalledWith("merge-both");
		expect(document.querySelector(".rsvp-conflict-modal")).toBeNull();
	});

	it("blocks Escape key press so accidental Esc cannot close or keep-local", () => {
		const onCancel = vi.fn();
		const onResolve = vi.fn();
		const handle = createConflictDialog(document, {
			...sampleOptions,
			onResolve,
			onCancel,
		});

		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

		expect(onCancel).not.toHaveBeenCalled();
		expect(onResolve).not.toHaveBeenCalled();
		expect(document.querySelector(".rsvp-conflict-modal")).not.toBeNull();

		handle.close();
	});

	it("resolves promise via showConflictDialog", async () => {
		const promise = showConflictDialog(document, sampleOptions);
		const mergeBothBtn = document.querySelector<HTMLButtonElement>(
			'button[data-action="merge-both"]',
		);
		expect(mergeBothBtn).not.toBeNull();

		mergeBothBtn?.click();

		const result = await promise;
		expect(result).toBe("merge-both");
	});

	it("replaces existing dialog if called again", () => {
		createConflictDialog(document, sampleOptions);
		expect(document.querySelectorAll(".rsvp-conflict-modal").length).toBe(1);

		const secondHandle = createConflictDialog(document, {
			...sampleOptions,
			bookTitle: "Second Book",
		});
		expect(document.querySelectorAll(".rsvp-conflict-modal").length).toBe(1);
		expect(
			document.querySelector("#rsvp-conflict-dialog-heading")?.textContent,
		).toContain("Second Book");

		secondHandle.close();
	});

	it("supports 1-argument showConflictDialog(options) overload", async () => {
		const promise = showConflictDialog(sampleOptions);
		const useRemoteBtn = document.querySelector<HTMLButtonElement>(
			'button[data-action="use-remote"]',
		);
		expect(useRemoteBtn).not.toBeNull();

		useRemoteBtn?.click();

		const choice = await promise;
		expect(choice).toBe("use-remote");
	});
});
