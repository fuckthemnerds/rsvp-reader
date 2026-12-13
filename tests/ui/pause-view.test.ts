// @vitest-environment jsdom
// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later

/**
 * Tests for the Integrated Reader Chapter Context View.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildChunks } from "../../src/engine/chunk";
import type { Player, PlayerState } from "../../src/engine/player";
import { tokenizeParagraphs } from "../../src/engine/tokenize";
import type { Chunk, SourceLocator } from "../../src/engine/types";
import { createPauseView } from "../../src/ui/pause-view";
import type { ViewportHandle } from "../../src/ui/viewport";

describe("createPauseView", () => {
	const sampleLoc1: SourceLocator = { kind: "cfi", cfi: "epubcfi(/6/2!/4/2)" };
	const sampleLoc2: SourceLocator = { kind: "cfi", cfi: "epubcfi(/6/2!/4/4)" };
	const sampleLoc3: SourceLocator = { kind: "cfi", cfi: "epubcfi(/6/2!/4/6)" };

	const sampleParagraphs = [
		{
			text: "Chapter 1: The Mechanics of Rapid Reading",
			locator: sampleLoc1,
			isHeading: true,
			headingLevel: 1 as const,
		},
		{
			text: "Optimal Recognition Point",
			locator: sampleLoc2,
			isHeading: true,
			headingLevel: 2 as const,
		},
		{
			text: "Rapid serial visual presentation keeps words stationary so eye saccades are unnecessary.",
			locator: sampleLoc3,
		},
	];

	const tokens = tokenizeParagraphs(sampleParagraphs);
	const chunks = buildChunks(tokens, 3);
	let viewportEl: HTMLElement;
	let mockViewport: ViewportHandle;

	function createMockPlayer(initialChunks: Chunk[] = chunks) {
		let state: PlayerState = {
			chunkIndex: 0,
			chunk: initialChunks[0],
			frameIndex: 1,
			playing: false,
			finished: false,
			wpm: 300,
			highlightMode: "orp",
			durationMs: 200,
			pivot: undefined,
		};
		const listeners = new Set<(s: PlayerState) => void>();

		const player = {
			getState: vi.fn(() => state),
			play: vi.fn(() => {
				state = { ...state, playing: true };
				for (const fn of listeners) fn(state);
			}),
			pause: vi.fn(() => {
				state = { ...state, playing: false };
				for (const fn of listeners) fn(state);
			}),
			seek: vi.fn((idx: number) => {
				state = { ...state, chunkIndex: idx, chunk: initialChunks[idx] };
				for (const fn of listeners) fn(state);
			}),
			setWpm: vi.fn(),
			setHighlightMode: vi.fn(),
			prev: vi.fn(),
			next: vi.fn(),
			restartParagraph: vi.fn(),
			subscribe: vi.fn((fn: (s: PlayerState) => void) => {
				listeners.add(fn);
				return () => listeners.delete(fn);
			}),
			destroy: vi.fn(),
		} as unknown as Player;

		return {
			player,
			listeners,
			emitState: (s: Partial<PlayerState>) => {
				state = { ...state, ...s };
				for (const fn of listeners) fn(state);
			},
			getState: () => state,
		};
	}

	beforeEach(() => {
		viewportEl = document.createElement("div");
		viewportEl.className = "viewport-host";
		mockViewport = {
			element: viewportEl,
			render: vi.fn(),
			clear: vi.fn(),
			setReticleOffset: vi.fn(),
			destroy: vi.fn(),
		};
	});

	it("renders with integrated stage container structure and accessibility attributes", () => {
		const { player } = createMockPlayer();
		const handle = createPauseView(player, mockViewport);

		expect(handle.element.classList.contains("rsvp-reader-context")).toBe(true);
		expect(handle.element.classList.contains("rsvp-pause-view")).toBe(true);
		expect(handle.element.getAttribute("aria-label")).toBe(
			"Chapter context view",
		);

		// Header structure
		const header = handle.element.querySelector(".rsvp-context-header");
		expect(header).not.toBeNull();

		const title = header?.querySelector("h2");
		expect(title?.textContent).toBe("Chapter Context");

		const toggle = header?.querySelector(".rsvp-context-auto-toggle");
		expect(toggle).not.toBeNull();
		expect(toggle?.textContent).toContain("Show on Pause");

		const closeBtn = header?.querySelector(".rsvp-context-close");
		expect(closeBtn).not.toBeNull();

		// Body scroll container
		const scroll = handle.element.querySelector(".rsvp-context-scroll");
		expect(scroll).not.toBeNull();

		handle.destroy();
	});

	it("toggles visibility and coordinates with viewport element visibility", () => {
		const { player } = createMockPlayer();
		const handle = createPauseView(player, mockViewport);

		expect(handle.isOpen()).toBe(false);
		expect(handle.element.classList.contains("is-open")).toBe(false);
		expect(mockViewport.element.classList.contains("rsvp-context-hidden")).toBe(
			false,
		);

		handle.open();
		expect(handle.isOpen()).toBe(true);
		expect(handle.element.classList.contains("is-open")).toBe(true);
		expect(mockViewport.element.classList.contains("rsvp-context-hidden")).toBe(
			true,
		);

		handle.close();
		expect(handle.isOpen()).toBe(false);
		expect(handle.element.classList.contains("is-open")).toBe(false);
		expect(mockViewport.element.classList.contains("rsvp-context-hidden")).toBe(
			false,
		);

		handle.toggle();
		expect(handle.isOpen()).toBe(true);

		handle.destroy();
	});

	it("renders headings (H1 and H2) visually differentiated from body paragraphs", () => {
		const { player } = createMockPlayer();
		const handle = createPauseView(player, mockViewport);
		handle.setParagraphs(sampleParagraphs);
		handle.setChunks(chunks);
		handle.open();

		const h1 = handle.element.querySelector("h2.rsvp-context-h1");
		expect(h1).not.toBeNull();
		expect(h1?.textContent).toContain("The Mechanics of Rapid Reading");

		const h2 = handle.element.querySelector("h3.rsvp-context-h2");
		expect(h2).not.toBeNull();
		expect(h2?.textContent).toContain("Optimal Recognition Point");

		const bodyP = handle.element.querySelector("p.rsvp-context-paragraph");
		expect(bodyP).not.toBeNull();
		expect(bodyP?.textContent).toContain("Rapid serial visual presentation");

		handle.destroy();
	});

	it("parses markdown-style heading prefixes (# and ##) when paragraph metadata is absent", () => {
		const mdParagraphs = [
			{
				text: "# Markdown Chapter",
				locator: { kind: "cfi" as const, cfi: "loc-1" },
			},
			{
				text: "## Markdown Section",
				locator: { kind: "cfi" as const, cfi: "loc-2" },
			},
			{
				text: "Normal text line.",
				locator: { kind: "cfi" as const, cfi: "loc-3" },
			},
		];
		const mdTokens = tokenizeParagraphs(mdParagraphs);
		const mdChunks = buildChunks(mdTokens, 3);

		const { player } = createMockPlayer(mdChunks);
		const handle = createPauseView(player, mockViewport);
		handle.setParagraphs(mdParagraphs);
		handle.setChunks(mdChunks);
		handle.open();

		const h1 = handle.element.querySelector("h2.rsvp-context-h1");
		expect(h1).not.toBeNull();

		const h2 = handle.element.querySelector("h3.rsvp-context-h2");
		expect(h2).not.toBeNull();

		handle.destroy();
	});

	it("highlights the active reading chunk with .is-active and .is-active-chunk", () => {
		const { player } = createMockPlayer();
		const handle = createPauseView(player, mockViewport);
		handle.setParagraphs(sampleParagraphs);
		handle.setChunks(chunks);
		handle.open();

		const activeChunks = handle.element.querySelectorAll(
			".rsvp-context-chunk.is-active",
		);
		expect(activeChunks.length).toBeGreaterThanOrEqual(1);
		expect(activeChunks[0]?.classList.contains("is-active-chunk")).toBe(true);

		const activeWords = handle.element.querySelectorAll(
			".rsvp-context-word.is-active",
		);
		expect(activeWords.length).toBeGreaterThanOrEqual(1);

		handle.destroy();
	});

	it("jumps RSVP player and resumes reading when a word or chunk is clicked", () => {
		const { player } = createMockPlayer();
		const handle = createPauseView(player, mockViewport);
		handle.setParagraphs(sampleParagraphs);
		handle.setChunks(chunks);
		handle.open();

		const allWordSpans =
			handle.element.querySelectorAll<HTMLSpanElement>(".rsvp-context-word");
		expect(allWordSpans.length).toBeGreaterThan(3);

		// Click on a subsequent word
		const targetWord = allWordSpans[3];
		expect(targetWord).toBeDefined();
		targetWord?.click();

		expect(player.seek).toHaveBeenCalled();
		expect(player.play).toHaveBeenCalled();
		expect(handle.isOpen()).toBe(false);

		handle.destroy();
	});

	it("responds to auto-mode on pause state transitions", () => {
		const { player, emitState } = createMockPlayer();
		const handle = createPauseView(player, mockViewport);
		handle.setParagraphs(sampleParagraphs);
		handle.setChunks(chunks);

		handle.setAutoMode(true);
		expect(handle.isAutoMode()).toBe(true);

		// While playing -> context should close
		emitState({ playing: true });
		expect(handle.isOpen()).toBe(false);

		// When paused -> context should open
		emitState({ playing: false });
		expect(handle.isOpen()).toBe(true);

		// Resuming play closes context
		emitState({ playing: true });
		expect(handle.isOpen()).toBe(false);

		handle.destroy();
	});

	it("pauses player and sets is-open when open() is called while playing", () => {
		const { player, emitState } = createMockPlayer();
		const handle = createPauseView(player, mockViewport);
		handle.setParagraphs(sampleParagraphs);
		handle.setChunks(chunks);

		// Simulate player currently playing
		emitState({ playing: true });
		expect(player.getState().playing).toBe(true);

		handle.open();

		expect(player.pause).toHaveBeenCalled();
		expect(handle.isOpen()).toBe(true);
		expect(handle.element.classList.contains("is-open")).toBe(true);

		handle.destroy();
	});

	it('renders a Carbon switch button with role="switch" and toggles on click and keypress', () => {
		const { player } = createMockPlayer();
		const handle = createPauseView(player, mockViewport);

		const switchBtn = handle.element.querySelector<HTMLButtonElement>(
			".rsvp-toggle-switch",
		);
		expect(switchBtn).not.toBeNull();
		expect(switchBtn?.getAttribute("role")).toBe("switch");
		expect(switchBtn?.getAttribute("aria-checked")).toBe("false");

		const track = switchBtn?.querySelector(".rsvp-toggle-track");
		expect(track).not.toBeNull();
		expect(track?.classList.contains("is-checked")).toBe(false);

		const thumb = track?.querySelector(".rsvp-toggle-thumb");
		expect(thumb).not.toBeNull();

		const label = switchBtn?.querySelector(".rsvp-toggle-label");
		expect(label?.textContent).toBe("Show on Pause");

		// Click to toggle on
		switchBtn?.click();
		expect(handle.isAutoMode()).toBe(true);
		expect(switchBtn?.getAttribute("aria-checked")).toBe("true");
		expect(track?.classList.contains("is-checked")).toBe(true);

		// Space key to toggle off
		switchBtn?.dispatchEvent(new KeyboardEvent("keydown", { key: " " }));
		expect(handle.isAutoMode()).toBe(false);
		expect(switchBtn?.getAttribute("aria-checked")).toBe("false");
		expect(track?.classList.contains("is-checked")).toBe(false);

		// Enter key to toggle on
		switchBtn?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
		expect(handle.isAutoMode()).toBe(true);
		expect(switchBtn?.getAttribute("aria-checked")).toBe("true");
		expect(track?.classList.contains("is-checked")).toBe(true);

		// External setAutoMode(false) synchronizes the switch UI
		handle.setAutoMode(false);
		expect(switchBtn?.getAttribute("aria-checked")).toBe("false");
		expect(track?.classList.contains("is-checked")).toBe(false);

		handle.destroy();
	});

	it("renders highlights and tags word spans with data-token-index", () => {
		const { player } = createMockPlayer();
		const handle = createPauseView(player, mockViewport);
		handle.setParagraphs(sampleParagraphs);
		handle.setChunks(chunks);

		handle.setAnnotations([
			{
				id: "a1",
				bookId: "test-book",
				startToken: 0,
				endToken: 1,
				locator: sampleLoc1,
				color: "yellow",
				note: "Important title",
				selectedText: "Chapter 1",
				createdAt: 1000,
				updatedAt: 1000,
			},
		]);

		handle.open();

		const words =
			handle.element.querySelectorAll<HTMLElement>(".rsvp-context-word");
		expect(words.length).toBeGreaterThan(0);
		expect(words[0]?.dataset.tokenIndex).toBe("0");

		// Token 0 and 1 should be highlighted with yellow
		const highlighted = handle.element.querySelectorAll<HTMLElement>(
			".rsvp-context-word.rsvp-highlight",
		);
		expect(highlighted.length).toBe(2);
		expect(highlighted[0]?.dataset.color).toBe("yellow");
		expect(highlighted[0]?.title).toBe("Important title");

		handle.destroy();
	});

	it("triggers setOnOpenNoteInSidebar callback when note button is clicked", () => {
		const { player } = createMockPlayer();
		const handle = createPauseView(player, mockViewport);
		handle.setParagraphs(sampleParagraphs);
		handle.setChunks(chunks);
		handle.open();

		const onOpenNoteInSidebar = vi.fn();
		handle.setOnOpenNoteInSidebar?.(onOpenNoteInSidebar);

		const noteBtn =
			handle.element.querySelector<HTMLButtonElement>(".rsvp-note-btn");
		expect(noteBtn).not.toBeNull();

		// When there is no active selection range, clicking note button toggles floating box fallback
		noteBtn?.click();
		expect(onOpenNoteInSidebar).not.toHaveBeenCalled();

		handle.destroy();
	});

	it("isolates pointer and wheel events from parent stage while open", () => {
		const { player } = createMockPlayer();
		const handle = createPauseView(player, mockViewport);
		handle.setParagraphs(sampleParagraphs);
		handle.setChunks(chunks);

		const stage = document.createElement("div");
		stage.append(handle.element);
		const pointerSpy = vi.fn();
		const wheelSpy = vi.fn();
		stage.addEventListener("pointerdown", pointerSpy);
		stage.addEventListener("wheel", wheelSpy);

		handle.open();
		handle.element.dispatchEvent(new Event("pointerdown", { bubbles: true }));
		handle.element.dispatchEvent(new Event("wheel", { bubbles: true }));
		expect(pointerSpy).not.toHaveBeenCalled();
		expect(wheelSpy).not.toHaveBeenCalled();

		handle.destroy();
	});

	it("does not seek or resume when clicking chunkSpan with an active text selection", () => {
		const { player } = createMockPlayer();
		const handle = createPauseView(player, mockViewport);
		handle.setParagraphs(sampleParagraphs);
		handle.setChunks(chunks);
		handle.open();

		const chunkSpan = handle.element.querySelector<HTMLSpanElement>(
			".rsvp-context-chunk",
		);
		expect(chunkSpan).not.toBeNull();

		const getSelectionSpy = vi.spyOn(document, "getSelection").mockReturnValue({
			isCollapsed: false,
			toString: () => "serial visual",
		} as unknown as Selection);

		try {
			chunkSpan?.click();
			expect(player.seek).not.toHaveBeenCalled();
			expect(player.play).not.toHaveBeenCalled();
			expect(handle.isOpen()).toBe(true);
		} finally {
			getSelectionSpy.mockRestore();
			handle.destroy();
		}
	});

	it("shows selection toolbar on selectionchange and hides it when collapsed", async () => {
		vi.useFakeTimers();
		const { player } = createMockPlayer();
		const handle = createPauseView(player, mockViewport);
		handle.setParagraphs(sampleParagraphs);
		handle.setChunks(chunks);
		handle.open();

		const word =
			handle.element.querySelector<HTMLElement>(".rsvp-context-word");
		expect(word).not.toBeNull();
		const toolbar = handle.element.querySelector<HTMLElement>(
			".rsvp-selection-toolbar",
		);
		expect(toolbar?.style.display).toBe("none");

		const mockRange = {
			intersectsNode: (node: Node) => node === word,
			getBoundingClientRect: () => ({
				left: 20,
				top: 80,
				bottom: 100,
				width: 50,
				height: 20,
			}),
		};
		const getSelectionSpy = vi.spyOn(document, "getSelection").mockReturnValue({
			isCollapsed: false,
			rangeCount: 1,
			getRangeAt: () => mockRange,
			toString: () => word?.textContent ?? "",
		} as unknown as Selection);

		try {
			document.dispatchEvent(new Event("selectionchange"));
			vi.advanceTimersByTime(40);
			expect(toolbar?.style.display).toBe("flex");

			getSelectionSpy.mockReturnValue({
				isCollapsed: true,
				rangeCount: 0,
				toString: () => "",
			} as unknown as Selection);
			document.dispatchEvent(new Event("selectionchange"));
			vi.advanceTimersByTime(40);
			expect(toolbar?.style.display).toBe("none");
		} finally {
			getSelectionSpy.mockRestore();
			vi.useRealTimers();
			handle.destroy();
		}
	});

	it("indexes a large book without freezing (linear locator indexing)", () => {
		const large = Array.from({ length: 3000 }, (_, i) => ({
			text: `Paragraph ${i} has some ordinary words in it for testing.`,
			locator: {
				kind: "pdf" as const,
				page: Math.floor(i / 10),
				charOffset: i,
			},
		}));
		const largeChunks = buildChunks(tokenizeParagraphs(large), 3);
		const { player, emitState } = createMockPlayer(largeChunks);
		const handle = createPauseView(player, mockViewport);

		const start = performance.now();
		handle.setParagraphs(large);
		handle.setChunks(largeChunks);
		emitState({ chunkIndex: 5000, chunk: largeChunks[5000] });
		handle.open();
		const elapsed = performance.now() - start;

		expect(elapsed).toBeLessThan(1000);
		expect(
			handle.element.querySelectorAll(".rsvp-context-chunk.is-active").length,
		).toBeGreaterThanOrEqual(1);
		expect(
			handle.element.querySelectorAll(".rsvp-context-paragraph").length,
		).toBeLessThanOrEqual(6);

		handle.destroy();
	});

	it("supports header Highlight and Note buttons for active chunk on touch", () => {
		const { player } = createMockPlayer();
		const handle = createPauseView(player, mockViewport);
		handle.setParagraphs(sampleParagraphs);
		handle.setChunks(chunks);

		const onAdd = vi.fn();
		const onNote = vi.fn();
		handle.setOnAddAnnotation(onAdd);
		handle.setOnOpenNoteInSidebar?.(onNote);
		handle.open();

		const hlBtn = handle.element.querySelector<HTMLButtonElement>(
			".rsvp-context-highlight-btn",
		);
		const noteBtn = handle.element.querySelector<HTMLButtonElement>(
			".rsvp-context-note-btn",
		);
		expect(hlBtn).not.toBeNull();
		expect(noteBtn).not.toBeNull();

		hlBtn?.click();
		expect(onAdd).toHaveBeenCalledTimes(1);
		expect(onAdd).toHaveBeenCalledWith(
			expect.objectContaining({
				startToken: chunks[0]?.startIndex ?? 0,
				color: "yellow",
			}),
		);

		noteBtn?.click();
		expect(onNote).toHaveBeenCalledTimes(1);
		expect(onNote).toHaveBeenCalledWith(
			expect.objectContaining({
				startToken: chunks[0]?.startIndex ?? 0,
			}),
		);

		handle.destroy();
	});

	it("caps rendered paragraphs on lookup miss and updates atomically with setDocument", () => {
		const { player } = createMockPlayer();
		const handle = createPauseView(player, mockViewport);

		const manyParagraphs = Array.from({ length: 100 }, (_, i) => ({
			text: `Paragraph ${i}`,
			locator: { kind: "cfi" as const, cfi: `/6/${i}` },
		}));
		handle.setDocument(manyParagraphs, chunks);
		handle.open();

		const rendered = handle.element.querySelectorAll(".rsvp-context-paragraph");
		expect(rendered.length).toBeLessThanOrEqual(5);

		handle.destroy();
	});
});
