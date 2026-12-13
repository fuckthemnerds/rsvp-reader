// @vitest-environment jsdom
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	getAppSetting,
	resetDbForTesting,
	setAppSetting,
} from "../src/storage/db";
import {
	DEFAULT_READER_SETTINGS,
	loadReaderSettings,
	type ReaderSettings,
	SETTING_KEYS,
	saveReaderSetting,
} from "../src/storage/settings";
import { createSyncFolderControl } from "../src/ui/sync-folder";
import { createTypographyStudio } from "../src/ui/typography";
import { createViewport } from "../src/ui/viewport";

describe("Reader Settings Persistence", () => {
	beforeEach(() => {
		resetDbForTesting();
	});

	afterEach(() => {
		resetDbForTesting();
	});

	it("loads spec defaults when no settings exist in app_settings", async () => {
		const loaded = await loadReaderSettings();
		expect(loaded).toEqual(DEFAULT_READER_SETTINGS);
		expect(loaded.default_starting_wpm).toBe(300);
		expect(loaded.chunk_size).toBe(3);
		expect(loaded.highlight_mode).toBe("orp");
		expect(loaded.show_on_pause).toBe(false);
		expect(loaded.font_family).toBe("iA Writer Quattro");
		expect(loaded.font_weight).toBe(400);
		expect(loaded.font_size).toBe(48);
		expect(loaded.letter_spacing).toBe(0);
		expect(loaded.reticle_offset).toBe(0);
		expect(loaded.context_lines).toBe(1);
		expect(loaded.irlen_tint).toBe("none");
		expect(loaded.text_clarity).toBe("subpixel");
	});

	it("clamps and coerces corrupt or out-of-range stored values", async () => {
		await setAppSetting("default_starting_wpm", "9999");
		await setAppSetting("chunk_size", "99");
		await setAppSetting("highlight_mode", "bogus");
		await setAppSetting("show_on_pause", "true");
		await setAppSetting("font_family", "   ");
		await setAppSetting("font_weight", "410");
		await setAppSetting("font_size", "500");
		await setAppSetting("letter_spacing", "2.5");
		await setAppSetting("reticle_offset", "-120");
		await setAppSetting("context_lines", "9");
		await setAppSetting("irlen_tint", "neon");
		await setAppSetting("text_clarity", "unknown");

		let loaded = await loadReaderSettings();
		expect(loaded.default_starting_wpm).toBe(1500);
		expect(loaded.chunk_size).toBe(4);
		expect(loaded.highlight_mode).toBe("orp");
		expect(loaded.show_on_pause).toBe(true);
		expect(loaded.font_family).toBe("iA Writer Quattro");
		expect(loaded.font_weight).toBe(400);
		expect(loaded.font_size).toBe(120);
		expect(loaded.letter_spacing).toBe(0.5);
		expect(loaded.reticle_offset).toBe(-40);
		expect(loaded.context_lines).toBe(3);
		expect(loaded.irlen_tint).toBe("none");
		expect(loaded.text_clarity).toBe("subpixel");

		await setAppSetting("default_starting_wpm", "abc");
		loaded = await loadReaderSettings();
		expect(loaded.default_starting_wpm).toBe(300);
	});

	it("round-trips every setting key through saveReaderSetting and loadReaderSettings", async () => {
		const custom: ReaderSettings = {
			default_starting_wpm: 420,
			chunk_size: 2,
			highlight_mode: "bionic",
			show_on_pause: true,
			font_family: "System Sans",
			font_weight: 625,
			font_size: 56,
			letter_spacing: 0.04,
			reticle_offset: -8,
			context_lines: 3,
			irlen_tint: "mint",
			text_clarity: "antialiased",
		};

		for (const key of SETTING_KEYS) {
			await saveReaderSetting(key, custom[key]);
		}

		const loaded = await loadReaderSettings();
		expect(loaded).toEqual(custom);
	});

	it("does not clobber stored settings on createTypographyStudio construction and supports Default Starting WPM", async () => {
		await setAppSetting("text_clarity", "antialiased");
		await setAppSetting("default_starting_wpm", "450");

		const onDefaultStartingWpmChange = vi.fn();
		const onSettingChange = vi.fn();
		const viewport = createViewport(document);
		const studio = createTypographyStudio(viewport, {
			onDefaultStartingWpmChange,
			onSettingChange,
		});

		// Stored settings remain untouched by initial defaults
		expect(await getAppSetting("text_clarity")).toBe("antialiased");
		expect(await getAppSetting("default_starting_wpm")).toBe("450");
		expect(onSettingChange).not.toHaveBeenCalled();

		// Hydrate via applySettings without triggering persistence callbacks
		const loaded = await loadReaderSettings();
		studio.applySettings(loaded);
		expect(studio.getTextClarity()).toBe("antialiased");
		expect(studio.getDefaultStartingWpm()).toBe(450);

		const wpmInput = studio.element.querySelector<HTMLInputElement>(
			"#rsvp-typo-default-wpm",
		);
		expect(wpmInput).not.toBeNull();
		expect(wpmInput?.value).toBe("450");
		expect(onSettingChange).not.toHaveBeenCalled();

		// Changing Default Starting WPM fires callbacks and clamps
		if (wpmInput) {
			wpmInput.value = "520";
			wpmInput.dispatchEvent(new Event("change"));
		}
		expect(studio.getDefaultStartingWpm()).toBe(520);
		expect(onDefaultStartingWpmChange).toHaveBeenCalledWith(520);
		expect(onSettingChange).toHaveBeenCalledWith("default_starting_wpm", 520);

		const fontSelect = studio.element.querySelector<HTMLSelectElement>(
			"#rsvp-typo-font-family",
		);
		const options = Array.from(fontSelect?.options ?? []).map((o) => o.value);
		expect(options).toEqual([
			"iA Writer Quattro",
			"System Sans",
			"System Serif",
			"System Mono",
		]);

		studio.destroy();
		viewport.destroy();
	});

	it("synchronizes path and lock state across Sidebar and Hub SyncFolderControl instances", async () => {
		const sidebarHost = document.createElement("div");
		const hubHost = document.createElement("div");
		document.body.append(sidebarHost, hubHost);

		const sidebarSync = createSyncFolderControl(document, {
			variant: "sidebar",
			dialogContainer: sidebarHost,
		});
		const hubSync = createSyncFolderControl(document, {
			variant: "hub",
			dialogContainer: hubHost,
		});
		sidebarHost.append(sidebarSync.element);
		hubHost.append(hubSync.element);

		const sidebarInput = sidebarSync.element.querySelector<HTMLInputElement>(
			".rsvp-sidebar-sync-input",
		);
		const sidebarSaveBtn = sidebarSync.element.querySelector<HTMLButtonElement>(
			".rsvp-sidebar-sync-save",
		);
		const sidebarLockBtn = sidebarSync.element.querySelector<HTMLButtonElement>(
			".rsvp-sidebar-sync-lock",
		);

		const hubInput = hubSync.element.querySelector<HTMLInputElement>(
			".rsvp-sync-folder-input",
		);
		const hubLockBtn = hubSync.element.querySelector<HTMLButtonElement>(
			".rsvp-sync-folder-lock-btn",
		);

		expect(sidebarInput).not.toBeNull();
		expect(hubInput).not.toBeNull();

		if (sidebarInput) sidebarInput.value = "/mnt/syncthing/books";
		sidebarSaveBtn?.click();

		await vi.waitFor(() => {
			expect(hubInput?.value).toBe("/mnt/syncthing/books");
		});

		// Lock from sidebar -> hub immediately locks too
		sidebarLockBtn?.click();
		const confirmLockBtn = sidebarHost.querySelector<HTMLButtonElement>(
			'[data-action="dialog-confirm"]',
		);
		confirmLockBtn?.click();

		await vi.waitFor(() => {
			expect(hubInput?.disabled).toBe(true);
			expect(hubLockBtn?.classList.contains("is-locked")).toBe(true);
		});

		sidebarSync.destroy();
		hubSync.destroy();
		sidebarHost.remove();
		hubHost.remove();
	});
});
