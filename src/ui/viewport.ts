// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Anti-jitter RSVP viewport.
 *
 * ## Why this module exists
 *
 * With a proportional font, naively rendering a chunk as one centred
 * `<span>` makes the pivot glyph drift **horizontally** on every frame: the
 * chunk width changes, the browser re-centres the run, and the letter the eye
 * is fixating lands on a different sub-pixel offset each time. The result is
 * the shimmer that makes RSVP tiring to read.
 *
 * The cure is geometric, not cosmetic. The chunk is split into three columns
 * laid out as `grid-template-columns: 1fr auto 1fr`:
 *
 * ```
 *   ┌──────────── 1fr ────────────┬── auto ──┬──────────── 1fr ────────────┐
 *   │  left (text-align: right)   │  CENTER  │  right (text-align: left)  │
 *   │  pre-pivot substring        │  exactly │  post-pivot substring       │
 *   │                             │ 1 glyph  │                             │
 *   └─────────────────────────────┴──────────┴─────────────────────────────┘
 *                                    ▲ reticle
 * ```
 *
 * The **`auto` track is sized by exactly one glyph** — the ORP pivot character
 * and nothing else — and the two flanking `1fr` tracks are symmetric. So the
 * pivot's x-coordinate is
 *
 * ```
 *   x = (containerWidth − 1 glyph) / 2 + 1 glyph / 2 = containerWidth / 2
 * ```
 *
 * which is **independent of chunk width**. Every frame pins the pivot to the
 * same pixel column, regardless of how short or long the chunk is.
 *
 * `min-width: 0` on the flanking cells is what makes that identity hold: an
 * `fr` track's automatic minimum is `min-content`, so without it a 28-character
 * chunk would refuse to shrink below its own width, push the `auto` track off
 * centre and reintroduce the jitter. `overflow: hidden` and `white-space: pre`
 * close the remaining escape routes (a wrapped line, or a scrollable overflow
 * box, both change the track's measured width).
 *
 * ## Frame discipline
 *
 * The three cells and their per-character spans are built **once** in
 * {@link createViewport}. {@link ViewportHandle.render} only writes
 * `textContent` and toggles a class; it never touches `innerHTML`, never
 * rebuilds the tree, and never creates or destroys elements during steady-state
 * playback. Under the spec's `L_max ≈ 28` chunk cap the character pool is large
 * enough that it is allocated once and never grown again.
 *
 * All offsets are **Unicode code points**, never UTF-16 units, so an astral
 * pivot character survives as one whole glyph instead of a split surrogate
 * pair.
 */

import { resolvePivot } from "../engine/orp";
import type { Chunk, HighlightMode, PivotGeometry } from "../engine/types";
import type { HighlightColor } from "../storage/db";

/**
 * The three-column split of one chunk.
 *
 * `left + center + right` always reproduces {@link ViewportColumns.whole}, and
 * `center` is always exactly one code point — the invariant the whole
 * anti-jitter contract rests on.
 */
export interface ViewportColumns {
	/** Pre-pivot substring, right-aligned by CSS. */
	readonly left: string;
	/** Exactly one code point: the ORP pivot char. */
	readonly center: string;
	/** Post-pivot substring, left-aligned by CSS. */
	readonly right: string;
	/** Bionic ranges as `[start, end)` code-point offsets over {@link ViewportColumns.whole}. */
	readonly bionic: readonly (readonly [number, number])[];
	/** The full chunk text the columns were cut from. */
	readonly whole: string;
}

/** Construction-time options for {@link createViewport}. */
export interface ViewportOptions {
	/** Initial horizontal reticle shift in CSS pixels. Default `0`. */
	readonly reticleOffsetPx?: number;
	/** Extra class appended to the root element. */
	readonly className?: string;
}

/** Live viewport returned by {@link createViewport}. */
export interface ViewportHandle {
	/** Root element, ready to mount anywhere in the caller's tree. */
	readonly element: HTMLElement;
	/** Paint one chunk. Structure is never rebuilt. */
	render(chunk: Chunk, mode: HighlightMode, activeColor?: HighlightColor): void;
	/** Clear all cells so an unloaded reader shows an empty reticle. */
	clear(): void;
	/** Shift the grid horizontally by `px` via `--reticle-offset`. */
	setReticleOffset(px: number): void;
	/** Detach the injected stylesheet and drop the tree. Idempotent. */
	destroy(): void;
}

/**
 * Character spans pre-allocated per flexible cell.
 *
 * Sized above the engine's `L_max ≈ 28` chunk cap so that no render call in
 * normal operation ever has to allocate. It is a *starting* capacity, not a
 * limit: {@link growPool} doubles it, so a pathological over-long token costs
 * one amortised allocation rather than a per-frame rebuild.
 */
const INITIAL_SPAN_POOL = 64;

/** Character spans in the centre cell: the pivot, and nothing else. */
const PIVOT_SPAN_POOL = 1;

/** Class on the root wrapper. Every selector in the stylesheet hangs off it. */
const ROOT_CLASS = "rsvp-viewport";
const GRID_CLASS = "rsvp-viewport__grid";
const CELL_CLASS = "rsvp-viewport__cell";
const PRE_CLASS = `${CELL_CLASS}--pre`;
const PIVOT_CLASS = `${CELL_CLASS}--pivot`;
const POST_CLASS = `${CELL_CLASS}--post`;
const CHAR_CLASS = "rsvp-viewport__ch";
const BIONIC_CLASS = `${CHAR_CLASS}--bionic`;

/**
 * Split `whole` into the three anti-jitter columns at `geometry.pivotIndex`.
 *
 * `whole` — not `geometry.pre`/`geometry.post` — is the source of truth for the
 * split, so the columns always reconstruct exactly the text handed in even if
 * a caller's geometry disagrees about where the pivot sits.
 *
 * Slicing is code-point based (`[...whole]`), never UTF-16 based, so an astral
 * character at the pivot yields one whole code point in `center`.
 *
 * @param geometry The resolved pivot for the chunk.
 * @param whole The chunk text being rendered.
 * @returns Columns whose `center` is one code point whenever `whole` is
 * non-empty. An empty `whole` is the single degenerate case: there is nothing
 * to anchor, so `center` falls back to `geometry.pivotChar` and may be empty.
 * The engine never builds an empty chunk.
 */
export function computeColumns(
	geometry: PivotGeometry,
	whole: string,
): ViewportColumns {
	const chars = [...whole];

	if (chars.length === 0) {
		return {
			left: "",
			center: geometry.pivotChar,
			right: "",
			bionic: geometry.bionicRanges,
			whole,
		};
	}

	const pivotIndex = Math.min(
		Math.max(geometry.pivotIndex, 0),
		chars.length - 1,
	);

	return {
		left: chars.slice(0, pivotIndex).join(""),
		center: chars[pivotIndex] ?? geometry.pivotChar,
		right: chars.slice(pivotIndex + 1).join(""),
		bionic: geometry.bionicRanges,
		whole,
	};
}

/**
 * The viewport's stylesheet as a self-contained string.
 *
 * Every selector is prefixed with `.rsvp-` so the rules cannot leak into — or
 * be overridden by — the host page. The caller injects it once; the string is
 * identical on every call, so it is safe to cache.
 *
 * The three fragments below are the load-bearing contract, and
 * `tests/viewport.test.ts` pins them as strings:
 *
 * 1. `grid-template-columns: 1fr auto 1fr` — symmetric flanks around a
 *    one-glyph auto track, so the pivot sits at `containerWidth / 2`.
 * 2. `min-width: 0` on the cells — lets the `1fr` tracks shrink below their
 *    `min-content`, which is what keeps the auto track centred.
 * 3. `overflow: hidden` + `white-space: pre` — stops wrapping or scrolling
 *    from altering the measured track widths.
 */
export function viewportStylesheet(): string {
	return [
		`.${ROOT_CLASS} {`,
		"  --rsvp-accent: #7aa2f7;",
		"  --rsvp-reticle: rgba(140, 150, 170, 0.35);",
		"  --rsvp-weight: 400;",
		"  --reticle-offset: 0px;",
		"  position: relative;",
		"  display: flex;",
		"  align-items: center;",
		"  width: 100%;",
		"  -webkit-font-smoothing: var(--rsvp-font-smoothing, subpixel-antialiased);",
		"  -moz-osx-font-smoothing: var(--rsvp-moz-font-smoothing, auto);",
		"  text-rendering: optimizeLegibility;",
		"}",
		"",
		`.${GRID_CLASS} {`,
		"  display: grid;",
		"  grid-template-columns: 1fr auto 1fr;",
		"  align-items: baseline;",
		"  column-gap: 0;",
		"  width: 100%;",
		"  min-width: 0;",
		"  transform: translateX(var(--reticle-offset));",
		"  backface-visibility: hidden;",
		"}",
		"",
		`.${CELL_CLASS} {`,
		"  min-width: 0;",
		"  overflow: hidden;",
		"  white-space: pre;",
		"  font: inherit;",
		"  color: inherit;",
		"}",
		"",
		`.${PRE_CLASS} {`,
		"  text-align: right;",
		"}",
		"",
		`.${PIVOT_CLASS} {`,
		"  position: relative;",
		"  text-align: center;",
		"  color: var(--rsvp-accent, currentColor);",
		"  background-image: linear-gradient(",
		"    to right,",
		"    transparent calc(50% - 1px),",
		"    var(--rsvp-reticle) calc(50% - 1px),",
		"    var(--rsvp-reticle) calc(50% + 1px),",
		"    transparent calc(50% + 1px)",
		"  );",
		"  background-repeat: no-repeat;",
		"}",
		"",
		`.${POST_CLASS} {`,
		"  text-align: left;",
		"}",
		"",
		`.${CHAR_CLASS} {`,
		"  display: inline;",
		"  image-rendering: -webkit-optimize-contrast;",
		"  text-rendering: optimizeLegibility;",
		"}",
		"",
		`.${BIONIC_CLASS} {`,
		"  font-weight: 700 !important;",
		"  font-weight: calc(var(--rsvp-weight, 400) + 200) !important;",
		"  font-variation-settings: 'wght' calc(var(--rsvp-weight, 400) + 200) !important;",
		"}",
		"",
		`  .${GRID_CLASS}[data-highlight-color="yellow"] { background: rgba(230, 198, 13, 0.22); border-radius: 0; }`,
		`  .${GRID_CLASS}[data-highlight-color="green"] { background: rgba(66, 190, 101, 0.22); border-radius: 0; }`,
		`  .${GRID_CLASS}[data-highlight-color="blue"] { background: rgba(69, 137, 255, 0.22); border-radius: 0; }`,
		`  .${GRID_CLASS}[data-highlight-color="pink"] { background: rgba(255, 126, 182, 0.22); border-radius: 0; }`,
		`  .${GRID_CLASS}[data-highlight-color="purple"] { background: rgba(190, 149, 255, 0.22); border-radius: 0; }`,
	].join("\n");
}

/**
 * Build the three-cell viewport and return a handle that paints frames into it.
 *
 * The whole structure — root, grid, three cells, character span pools — is
 * allocated here, once. The stylesheet is injected into `doc` and removed again
 * by {@link ViewportHandle.destroy}.
 *
 * The caller owns font family, font size, letter spacing and base weight: set
 * them on the returned element, and set `--rsvp-weight` to drive the bionic
 * `+200` emphasis and `--rsvp-accent` to drive the pivot colour. Horizontal
 * reticle placement goes through {@link ViewportHandle.setReticleOffset}, never
 * through layout properties.
 *
 * @param doc Document that owns the created nodes and receives the stylesheet.
 * @param options Initial reticle offset and extra root class.
 */
export function createViewport(
	doc: Document,
	options: ViewportOptions = {},
): ViewportHandle {
	const style = doc.createElement("style");
	style.setAttribute("data-rsvp-viewport", "");
	style.textContent = viewportStylesheet();
	(doc.head ?? doc.documentElement).append(style);

	const extraClass = options.className ?? "";
	const root = doc.createElement("div");
	root.className =
		extraClass.length === 0 ? ROOT_CLASS : `${ROOT_CLASS} ${extraClass}`;

	const grid = doc.createElement("div");
	grid.className = GRID_CLASS;

	const preCell = doc.createElement("div");
	preCell.className = `${CELL_CLASS} ${PRE_CLASS}`;
	const pivotCell = doc.createElement("div");
	pivotCell.className = `${CELL_CLASS} ${PIVOT_CLASS}`;
	const postCell = doc.createElement("div");
	postCell.className = `${CELL_CLASS} ${POST_CLASS}`;

	grid.append(preCell, pivotCell, postCell);
	root.append(grid);

	const prePool: HTMLSpanElement[] = [];
	const pivotPool: HTMLSpanElement[] = [];
	const postPool: HTMLSpanElement[] = [];
	let destroyed = false;

	// Cached width + thresholded reflow: only react when the container width
	// changes by more than 0.5px, avoiding per-frame layout reads.
	let cachedWidth = 0;
	let reticleOffset = options.reticleOffsetPx ?? 0;

	let resizeObserver: ResizeObserver | null = null;
	if (typeof ResizeObserver !== "undefined") {
		resizeObserver = new ResizeObserver((entries) => {
			if (destroyed) return;
			for (const entry of entries) {
				const width =
					entry.contentRect?.width ??
					(entry.target as HTMLElement).getBoundingClientRect().width;
				if (Math.abs(width - cachedWidth) > 0.5) {
					cachedWidth = width;
					root.style.setProperty("--reticle-offset", `${reticleOffset}px`);
				}
			}
		});
		try {
			resizeObserver.observe(root);
		} catch {
			// ignore
		}
		try {
			resizeObserver.observe(grid);
		} catch {
			// ignore
		}
	}

	const setReticleOffset = (px: number): void => {
		const safe = Number.isFinite(px) ? px : 0;
		reticleOffset = safe;
		root.style.setProperty("--reticle-offset", `${safe}px`);
	};

	setReticleOffset(options.reticleOffsetPx ?? 0);

	const render = (
		chunk: Chunk,
		mode: HighlightMode,
		activeColor?: HighlightColor,
	): void => {
		if (destroyed) return;

		if (activeColor) {
			grid.dataset.highlightColor = activeColor;
		} else {
			delete grid.dataset.highlightColor;
		}

		const geometry = resolvePivot(chunk, mode);
		const columns = computeColumns(geometry, chunk.text);
		const chars = [...columns.whole];

		// One flag per code point; the pivot char can itself be inside a bionic
		// range, so the flag array spans the whole chunk, not just the flanks.
		const bionicFlags = new Array<boolean>(chars.length).fill(false);
		for (const [start, end] of columns.bionic) {
			const from = Math.max(0, start);
			const to = Math.min(chars.length, end);
			for (let i = from; i < to; i += 1) bionicFlags[i] = true;
		}

		const pivotIndex =
			chars.length === 0
				? 0
				: Math.min(Math.max(geometry.pivotIndex, 0), chars.length - 1);

		paint(
			preCell,
			prePool,
			chars.slice(0, pivotIndex),
			bionicFlags.slice(0, pivotIndex),
			INITIAL_SPAN_POOL,
		);
		paint(
			pivotCell,
			pivotPool,
			chars.slice(pivotIndex, pivotIndex + 1),
			bionicFlags.slice(pivotIndex, pivotIndex + 1),
			PIVOT_SPAN_POOL,
		);
		paint(
			postCell,
			postPool,
			chars.slice(pivotIndex + 1),
			bionicFlags.slice(pivotIndex + 1),
			INITIAL_SPAN_POOL,
		);
	};

	const clear = (): void => {
		if (destroyed) return;
		delete grid.dataset.highlightColor;
		paint(preCell, prePool, [], [], INITIAL_SPAN_POOL);
		paint(pivotCell, pivotPool, [], [], PIVOT_SPAN_POOL);
		paint(postCell, postPool, [], [], INITIAL_SPAN_POOL);
	};

	const destroy = (): void => {
		if (destroyed) return;
		destroyed = true;
		if (resizeObserver !== null) {
			try {
				resizeObserver.disconnect();
			} catch {
				// ignore
			}
			resizeObserver = null;
		}
		style.remove();
		grid.remove();
	};

	return {
		element: root,
		render,
		clear,
		setReticleOffset,
		destroy,
	};
}

/**
 * Write `chars` into a cell's span pool, one code point per span.
 *
 * Only `textContent` and a single class are touched — no nodes are created or
 * destroyed here.
 */
function paint(
	cell: HTMLElement,
	pool: HTMLSpanElement[],
	chars: readonly string[],
	bionic: readonly boolean[],
	initialPool: number,
): void {
	growPool(cell, pool, chars.length, initialPool);

	for (let i = 0; i < pool.length; i += 1) {
		const span = pool[i];
		if (span === undefined) continue;

		const text = chars[i] ?? "";
		if (span.textContent !== text) span.textContent = text;

		const bold = bionic[i] === true;
		if (bold !== span.classList.contains(BIONIC_CLASS))
			span.classList.toggle(BIONIC_CLASS, bold);
	}
}

/**
 * Ensure `pool` can hold `needed` spans, doubling from `initialPool`.
 *
 * Only ever called on a frame whose chunk exceeds the current pool, so element
 * creation is amortised rather than per-frame.
 */
function growPool(
	cell: HTMLElement,
	pool: HTMLSpanElement[],
	needed: number,
	initialPool: number,
): void {
	if (pool.length >= needed) return;

	let capacity = Math.max(pool.length, initialPool);
	while (capacity < needed) capacity *= 2;

	for (let i = pool.length; i < capacity; i += 1) {
		const span = cell.ownerDocument.createElement("span");
		span.className = CHAR_CLASS;
		pool.push(span);
		cell.append(span);
	}
}
