---
phase: 22
researched_at: 2026-11-16
discovery_level: 2
---

# Phase 22 Research: Mobile Responsive Reader UI & Touch HUD

## Objective
Answer the three architectural and empirical questions required to plan Phase 22 (`MOB-01`, `MOB-02`, `MOB-03`):
1. How RSVP viewport/chunk/context sizing currently behaves and why chunks (`1–4w`, up to `L_max = 28`) and `.rsvp-context-lines` clip/wrap on `360–412px` viewports, and how to add responsive auto-scaling without violating the 3-column anti-jitter ORP contract (`<0.05px` pivot variance).
2. How `controls-bar.ts`, `controls.ts`, `touch.ts`, `book-loader.ts`, `main.ts`, and `player.ts` are wired, and what exact UI, CSS, and player hooks are required for the Hybrid mobile bottom HUD (`<=640px`) and unobtrusive on-stage pause/resume cue without breaking `touch.ts` or desktop (`>640px`).
3. What mobile layout breaks exist at `<=640px` (`390×844` and `360×800`) across `index.html`, `src/styles/app.css`, and UI components, and which Vitest UI/engine tests pin existing DOM selectors and behavior.

## Discovery Level
**Level 2** — Standard codebase & empirical Playwright viewport research (no architectural ambiguity; verified against live Chromium `390×844` / `360×800` measurements and the 634-test Vitest baseline).

---

## Key Decisions

### Decision 1: Responsive Viewport & Chunk Auto-Scaling Strategy (`MOB-01`)
**Question:** How should RSVP chunk text (1–4 words, up to `MAX_CHUNK_CHARS = 28`) and `.rsvp-context-lines` scale on `360–412px` phones while strictly preserving `tests/viewport.test.ts` and `verify-rsvp.cjs` (`<0.05px` pivot variance)?

**Options Considered:**
1. **Static small mobile font-size only (e.g., `16px` via CSS):** Prevents overflow for `L=28`, but shrinks normal `1–2` word chunks down to `16px`, harming mobile readability.
2. **Dynamic CSS + per-frame fit scaling in `viewport.ts` + CSS variable decoupling in `typography.ts`:**
   - `typography.ts` writes `--rsvp-user-font-size` instead of locking `root.style.fontSize` unconditionally (or `app.css` overrides via custom property), allowing `@media (max-width: 640px)` to clamp the base font size (e.g., `min(var(--rsvp-user-font-size, 48px), clamp(22px, 7.5vw, 32px))` with `padding: var(--cds-spacing-05) var(--cds-spacing-03)`).
   - `.rsvp-context-lines` gets an explicit decoupled font size (`clamp(14px, 0.35em, 20px)` on desktop; `clamp(12px, 3.4vw, 15px)` on `<=640px`) instead of inheriting `48px`.
   - Inside `viewport.ts`'s `render()` (never inside `viewportStylesheet()`), after `paint()`, if `preCell.clientWidth > 0` and either `preCell.scrollWidth > preCell.clientWidth` or `postCell.scrollWidth > postCell.clientWidth`, `grid.style.fontSize` is scaled down proportionally (`Math.max(12, Math.floor((basePx / maxRatio) * 0.96 * 10) / 10)`) so even `L=28` asymmetric ORP right flanks (`~19 chars`) never clip.

**Decision:** Option 2. Empirical Playwright test in Chromium at `390×844` confirmed dynamic `grid.style.fontSize` fit across chunks from `2` to `36` chars produced **`0.0078px` pivot x-variance** (6.4× under the `0.05px` gate) with `scrollWidth <= clientWidth` on both flanks, while leaving `viewportStylesheet()` completely free of `font-size:` / `font-family:` assertions (`tests/viewport.test.ts:357-358`) and being a pure no-op in jsdom where `clientWidth === 0`.
**Confidence:** High (empirically verified in Chromium).

### Decision 2: Hybrid Mobile Bottom HUD Architecture (`MOB-02`)
**Question:** How should `controls-bar.ts` and `player.ts` implement the `<=640px` thumb HUD without duplicating `.wpm-readout` or breaking desktop (`>640px`) or `verify-rsvp.cjs`?

**Options Considered:**
1. **Separate mobile HUD component vs. desktop `controls-bar`:** Duplicates `.wpm-readout` / `.rsvp-chunk-btn` / `.rsvp-mode-pill` DOM nodes, risking stale state sync and breaking `document.querySelector(".wpm-readout")` in `verify-rsvp.cjs:55`.
2. **Single unified `createControlsBar` DOM reshaped via `@media (max-width: 640px)`:** Keep one `.wpm-readout` (tap-to-type `50–1500`), one `.wpm-control-group` (`-`/`+` `±10` steppers), one `.badge-group` (`.rsvp-chunk-btn` + `.rsvp-mode-pill`), and one `.progress-section`, while adding `.wpm-slider-wrap` (`<input type="range" min="50" max="1500" step="10">`) and `.transport-bar` (`|<`, `<<`, `▶/⏸`, `>>`, `>|`) that are `display: none` above `640px` and `display: flex` with `>=44px` hit targets at `<=640px`.

**Decision:** Option 2. Single source of truth for DOM state and selectors, zero visual change on desktop `>640px`, and `controls-bar.ts` gets `setPlaying(playing)` wired from `main.ts:render(state)`. Add `nextParagraph(): void` to `Player` (`src/engine/player.ts`) to back the `>|` button cleanly.
**Confidence:** High.

### Decision 3: On-Stage Pause Cue & Touch Gesture Safety (`MOB-03` / `touch.ts`)
**Question:** How should the on-stage pause/resume cue guide tap/hold reading without breaking `touch.ts` tap/hold/swipe or `tests/touch.test.ts`?

**Options Considered:**
1. **Replace `touch.ts` tap behavior with immediate hold:** Would break `src/app/book-loader.ts:586-592` tap-to-toggle (`ERGO-01`) and `tests/touch.test.ts:47-254`.
2. **Non-blocking cue (`pointer-events: none`) OR excluded `<button>` pill + optional long-press hold in `touch.ts`:**
   - Keep `touch.ts` immediate `onStartHold`/`onEndHold` semantics intact when supplied (`tests/touch.test.ts:47-212`).
   - Optionally add `onLongPressStart` / `onLongPressEnd` (triggered after `~280ms` stationary press when `onStartHold` is omitted) in `touch.ts` + `book-loader.ts` so both **tap-to-toggle** and **hold-to-read** work on mobile stage!
   - Mount `.rsvp-pause-cue` inside `.stage` (`display: none` when `body.is-reading` or `.rsvp-reader-context.is-open`, and `display: none` on desktop `>640px`). Using `pointer-events: none` guarantees taps/holds/swipes work even directly over the cue; alternatively, making it a compact bottom-stage `<button>` works via `touch.ts:97`'s `target.closest("button...")` exclusion and triggers `togglePlay()` directly without interfering with the rest of `.stage`.

**Decision:** Option 2 (`pointer-events: none` status pill or small `<button>` in lower `.stage`, hidden on desktop `>640px`, plus non-breaking long-press hold support in `touch.ts` if both tap & hold are desired). Recommend `pointer-events: none` pill `"Paused — tap or hold to read"` paired with optional `onLongPressStart`/`onLongPressEnd` (since `.transport-bar` already provides a dedicated `44px+` `▶` Resume button), OR a small `<button>` pill `"Paused • Tap to resume"` if Playwright/click tests target `.rsvp-pause-cue` directly.
**Confidence:** High.

---

## Findings

### Question 1: Viewport Sizing, Font Scaling, Context Lines & Anti-Jitter Contract

#### Current Implementation & Root Causes of Clipping/Wrapping
1. **Hardcoded inline `48px` font size on `.rsvp-viewport.viewport-host`:**
   - `src/ui/typography.ts:413-418, 543` calls `setFontSize(48)` on init, writing `root.style.fontSize = "48px"` directly as an inline style on `viewport.element` (`.rsvp-viewport.viewport-host` mounted at `src/main.ts:88-89`).
   - `src/ui/viewport.ts:358` intentionally omits `font-size` and `font-family` from `viewportStylesheet()`.
   - Because inline `style="font-size: 48px"` beats non-`!important` CSS rules, mobile viewports (`360–412px`) render every chunk at `48px`.
2. **Asymmetric ORP geometry amplifies right-flank clipping on `360–412px`:**
   - `src/engine/chunk.ts:36` caps normal chunks at `MAX_CHUNK_CHARS = 28` (`L_max ≈ 28`).
   - `src/engine/orp.ts:61-68, 167-215` puts the pivot at `P(L) = Math.floor(0.30 * L)` for `L >= 14` (e.g., `P(28) = 8`, nudged off whitespace), placing **~70% of the chunk (`19` chars) in `.rsvp-viewport__cell--post`**.
   - In `src/ui/viewport.ts:204-220`, `.rsvp-viewport__grid` uses `grid-template-columns: 1fr auto 1fr` with `min-width: 0; overflow: hidden; white-space: pre;` on `.rsvp-viewport__cell`, pinning the pivot at `containerWidth / 2` so each flank gets `(containerWidth - pivotWidth) / 2`.
   - **Empirical Playwright measurements** (current app, `4 WORDS` `"printed line"`, only 12 chars):
     - At **`390×844`**: `.viewport-host` (`padding: 32px 16px` at `src/styles/app.css:294`) gives `.rsvp-viewport__grid` `w = 358px`, `--pre` `cw = 165px`, `--pivot` `w = 28.8px`, `--post` **`cw = 165px` vs `sw = 187px`** (`22px` clipped even on a 12-char chunk!).
     - At **`360×800`**: `.rsvp-viewport__grid` `w = 328px`, `--post` **`cw = 150px` vs `sw = 187px`** (`37px` clipped!).
     - For `L = 28` (`19` chars in `--post`) at `48px`, `--post` requires `~547px` inside a `150–165px` cell (>70% clipped).
3. **`.rsvp-context-lines` inherits `48px` and wraps vertically:**
   - `src/ui/typography.ts:114-123` prepends/appends `.rsvp-context-lines--above` and `.rsvp-context-lines--below` directly inside `viewport.element` (`.rsvp-viewport.viewport-host`).
   - `src/styles/app.css:308-318` sets `font-family: inherit; white-space: pre-wrap;` with **no `font-size` rule**, so context lines inherit `48px`!
   - **Empirical Playwright measurements**:
     - At `390×844`: `.rsvp-context-lines--above` (`"When reading across a"`) rendered at `fontSize: "48px"`, `h = 137.1px` (wrapped to 2 lines).
     - At `360×800`: `.rsvp-context-lines--above` rendered at `fontSize: "48px"`, **`h = 205.7px`** (wrapped to 3 lines!), making `.viewport-host` `491.4px` tall.
   - Note that `src/ui/typography.ts:391-392` joins multiple context lines with `"\n"` (`aboveLines.join("\n")`), so `white-space: pre-wrap` (or `pre-line`) must be preserved so `contextLineCount = 2 | 3` still separates lines at `"\n"`.
   - At `12–14px` font-size (`~7.5px/char`), a `28`-char context chunk is `~210px`, fitting on **one line** inside `328–344px` without wrapping or clipping (`overflow-wrap: break-word` handles rare overlong URLs).

#### Exact Constraints from `tests/viewport.test.ts` & `verify-rsvp.cjs`
- `tests/viewport.test.ts:301-367` pins `viewportStylesheet()` string contents:
  - Every selector in `viewportStylesheet()` must start with `.rsvp-` (`:308`).
  - Must contain `display: grid`, `grid-template-columns: 1fr auto 1fr` (`:314-315`).
  - Must match `.rsvp-viewport__cell` with `min-width: 0`, `overflow: hidden`, `white-space: pre` (`:331-333`).
  - Must match `.rsvp-viewport__cell--pre` (`text-align: right`) and `--post` (`text-align: left`) (`:320, 323`).
  - **MUST NOT contain `"font-family:"` or `"font-size:"`** (`:357-358`).
  - Must contain `transform: translateX(var(--reticle-offset))`, `--reticle-offset: 0px;` and NOT `margin-left:` or `left: var(` (`:346-349`).
  - Must NOT contain `will-change: transform` (`:363`).
- `verify-rsvp.cjs:35-51` measures `.rsvp-viewport__cell--pivot` (`rect.left + rect.width / 2`) across 10 samples at `800×600` and asserts `max - min <= 0.05` px.

#### Verified Responsive Auto-Scaling Solution
1. **`src/ui/typography.ts:413-418` (`setFontSize`)**:
   - Set `--rsvp-user-font-size: ${size}px` and `--rsvp-font-size: ${size}px` on `root` (and `--rsvp-font-size` on `doc.documentElement` so `.rsvp-context-scroll` at `app.css:1503` actually tracks user font size too, or scoped appropriately). Remove hardcoded pixel lock `root.style.fontSize = "${size}px"` in favor of `root.style.setProperty("--rsvp-user-font-size", "${size}px")` + `.viewport-host { font-size: var(--rsvp-user-font-size, 48px); }` in `app.css` (note: zero existing tests in `tests/` assert `root.style.fontSize`).
2. **`src/styles/app.css`**:
   - Under `@media (max-width: 640px)`:
     - `.viewport-host { padding: var(--cds-spacing-04) var(--cds-spacing-03); font-size: min(var(--rsvp-user-font-size, 48px), clamp(22px, 7.5vw, 32px)); }`
     - `.rsvp-context-lines { font-size: clamp(12px, 3.4vw, 15px); line-height: 1.35; overflow-wrap: break-word; padding: 0 var(--cds-spacing-02); }`
   - On desktop (`>640px`), `.rsvp-context-lines` should also decouple from raw `48px` (e.g., `font-size: clamp(14px, 0.35em, 20px); line-height: 1.4;`) rather than rendering dimmed context at `48px`.
3. **`src/ui/viewport.ts` (`render` + `ResizeObserver` guard)**:
   - After `paint()` into `preCell`, `pivotCell`, `postCell`: clear any previous `grid.style.fontSize = ""` ONLY if set, check `if (preCell.clientWidth > 0 && postCell.clientWidth > 0)`: compute `preRatio = preCell.scrollWidth / preCell.clientWidth`, `postRatio = postCell.scrollWidth / postCell.clientWidth`, `maxRatio = Math.max(1, preRatio, postRatio)`. If `maxRatio > 1.01`, read `basePx = Number.parseFloat(win.getComputedStyle(root).fontSize) || 32` and apply `grid.style.fontSize = "${Math.max(12, Math.floor((basePx / maxRatio) * 0.96 * 10) / 10)}px"`.
   - Guard `typeof ResizeObserver !== "undefined"` if adding a resize listener on `root` to re-fit the active frame on orientation change (`390×844` ↔ `844×390`), since `tests/sync/syncthing-wiring.test.ts` imports `src/main.ts` in jsdom.

---

### Question 2: Controls Wiring, Hybrid Mobile HUD (`<=640px`), Player & Touch Hooks

#### Current Wiring Map
- `src/engine/player.ts:100-119`: exposes `play`, `pause`, `toggle`, `next`, `prev`, `seek`, `seekToProgress`, `restartParagraph` (`:318-333`), `setWpm`, `setHighlightMode`, `getState`, `subscribe`, `destroy`. **Missing:** `nextParagraph()` to power the `>|` transport button.
- `src/ui/controls-bar.ts:6-30, 32-213`: `createControlsBar(doc, options)` builds `.controls-wrapper > .controls > (.controls-left > (.wpm-control-group + .badge-group)) + .progress-section`. Currently receives only `onStepWpm`, `onSetWpm`, `onChunkSizeChange`, `onHighlightModeChange`, `getCurrentWpm`. Does **not** receive transport callbacks (`onTogglePlay`, `onPrevChunk`, `onNextChunk`, `onRestartParagraph`, `onNextParagraph`) or `setPlaying(playing: boolean)`.
- `src/ui/controls.ts:18-46, 68-420`: `createBadgeControls` wraps `createChunkPicker` (`.rsvp-chunk-container > .rsvp-chunk-btn` `"3 WORDS ▼"` + `.rsvp-chunk-menu` with `1–4` words) and `createHighlightControl` (`.rsvp-highlight-container > .rsvp-mode-pill` `"ORP"`/`"BIONIC"` + `.rsvp-highlight-menu` with `min-width: 250px`).
- `src/ui/touch.ts:26-153`: `attachTouchControls(element, options)` listens to `pointerdown` on `element` (ignoring `button, input, select, textarea, a, label` via `target.closest` at `:97`), `pointerup`/`pointercancel` on `window`, `wheel`, `contextmenu`.
  - If `options.onStartHold`/`onEndHold` are passed: calls `onStartHold()` immediately on `pointerdown` and `onEndHold()` on `pointerup`/`pointercancel` (pinned by `tests/touch.test.ts:47-212`).
  - If tap (`deltaTime <= 450 && absX < 24 && absY < 24`): calls `options.onTogglePlay?.()`.
  - If swipe (`deltaTime <= 450 && (absX >= 48 || absY >= 48)`): vertical calls `onStepWpm(deltaY < 0 ? 1 : -1)`, horizontal calls `onNextChunk()` / `onPrevChunk()`.
- `src/app/book-loader.ts:570-606`: `attachControls(stage, options)` passes `onTogglePlay: options.togglePlay`, `onStepWpm`, `onNextChunk`, `onPrevChunk`, `onRestartParagraph` to `attachTouchControls` — **deliberately omits `onStartHold`/`onEndHold`** because immediate `onStartHold` + `onTogglePlay` on quick tap would double-toggle.
- `src/main.ts:112-172, 320-352, 412-421`: `controlsBar` is instantiated before `player` (`rebuild()` runs at `:363`), so transport callbacks must read `player` dynamically (via closure, just like `onSetWpm`), and `render(state)` (`:129-172`) updates `controlsBar` on every frame/transition.

#### Exact Hooks & Markup Changes Needed
1. **`src/engine/player.ts`**:
   - Add `nextParagraph(): void` to `Player` interface (`:100-119`) and implementation (`createPlayer`):
     Walk `j` from `chunkIndex` to `chunks.length - 2`; find first `j` where `chunks[j]?.tokens.some((t) => t.paragraphEnd)` (covers both paragraph-ending chunks and chunks spanning an unpunctuated heading `paragraphEnd` token, as in `src/data/sample-book.ts:15-20` + `src/engine/chunk.ts:75-84`). If found, call `jumpTo(j + 1)`; otherwise if `chunkIndex < chunks.length - 1`, either jump to `chunks.length - 1` or no-op (consistent with `restartParagraph()` resetting `frameIndex = 1` via `jumpTo`). Export & unit test in `tests/player.test.ts`.
2. **`src/ui/icons.ts`**:
   - Add Carbon v11 SVG helpers for the 5 transport buttons: `iconPlay`, `iconPause`, `iconSkipBack` (`|<`), `iconRewind` / `iconChevronLeft` (`<<`), `iconFastForward` / `iconChevronRight` (`>>`), `iconSkipForward` (`>|`).
3. **`src/ui/controls-bar.ts` & `src/main.ts`**:
   - Extend `ControlsBarOptions` with optional transport callbacks (`onTogglePlay?`, `onPrevChunk?`, `onNextChunk?`, `onRestartParagraph?`, `onNextParagraph?`) and `ControlsBar` with `setPlaying(playing: boolean): void`.
   - In `createControlsBar`:
     - Keep single `.wpm-control-group` (`-10` `.wpm-step-btn`, tap-to-type `.wpm-readout` `50–1500`, `+10` `.wpm-step-btn`) and single `.badge-group` (`createBadgeControls`).
     - Add `.wpm-slider-wrap > input.wpm-slider[type="range"][min="50"][max="1500"][step="10"]` synced in `setWpm(wpm)` and firing `options.onSetWpm(Number(slider.value))` on `input`.
     - Add `.transport-bar` with 5 buttons (`data-action="restart-paragraph"`, `"prev-chunk"`, `"toggle-play"`, `"next-chunk"`, `"next-paragraph"`), each `min-width: 44px; min-height: 44px` on mobile, with `setPlaying(playing)` updating the center `▶/⏸` icon and `aria-label` (`"Play"` / `"Pause"`).
     - Call `controlsBar.setPlaying(state.playing)` inside `src/main.ts:render(state)`.
     - Wire transport callbacks in `src/main.ts` (`createControlsBar` options) calling `player?.toggle()`, `player?.prev()`, `player?.next()`, `player?.restartParagraph()`, `player?.nextParagraph()`.
   - In `src/styles/app.css`:
     - **Desktop (`>640px`)**: `.wpm-slider-wrap { display: none; }` and `.transport-bar { display: none; }` — keeps desktop `controls` a single `48px` row!
     - **Mobile (`<=640px`)**:
       - **CRITICAL FIX (`app.css:144-155`)**: `body.is-reading .controls-wrapper` currently sets `pointer-events: none; opacity: 0.12;`. On mobile (`@media (max-width: 640px)` and `@media (hover: none)`), override to `pointer-events: auto; opacity: 0.75;` (or `0.85` on `.transport-bar`) so the Pause button, WPM controls, and scrub buttons remain touchable while playing!
       - Set `.controls` to `height: auto; flex-direction: column; align-items: stretch; gap: var(--cds-spacing-03); padding: var(--cds-spacing-03) var(--cds-spacing-04);`.
       - Row 1 (`.progress-section`, `order: 1; max-width: 100%; width: 100%;`): `.progress` gets `white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: left;` (or flex split) so `"7% • 2 min left (7/101)"` never wraps across 3–4 lines (`sw=48px` bug observed in probe).
       - Row 2 (`.controls-wpm-row` / `.wpm-slider-wrap` + `.wpm-control-group`, `order: 2`): WPM slider (`flex: 1; min-width: 90px; min-height: 44px;`) alongside `.wpm-control-group` (`height: 44px`, `.wpm-step-btn` `width: 44px`, `.wpm-readout` `min-height: 44px`, `.wpm-inline-input` `font-size: 16px` to prevent WebView zoom).
       - Row 3 (`.badge-group`, `order: 3; justify-content: center` or `space-between`): `.rsvp-chunk-btn` and `.rsvp-mode-pill` get `min-height: 44px; padding: 0 var(--cds-spacing-04);`. Fix `.rsvp-highlight-menu` (`app.css:556-560`) from `left: 0; min-width: 250px;` to `left: auto; right: 0; max-width: calc(100vw - 24px);` on `<=640px` so the popover cannot clip off the right edge of `360px` screens!
       - Row 4 (`.transport-bar`, `order: 4; display: flex; justify-content: space-between; align-items: center; gap: var(--cds-spacing-02);`): all 5 buttons `min-width: 44px; min-height: 44px; flex: 1;` with centered `.rsvp-transport-play` primary highlight (`--cds-interactive` when paused / prominent outline when playing).
4. **On-stage Pause Cue + Hold-to-Read Safety (`src/ui/touch.ts`, `src/app/book-loader.ts`, `src/main.ts`)**:
   - In `src/main.ts`: append a compact `.rsvp-pause-cue` inside `.stage` (`"Paused — tap or hold to read"` / `"Resume"`), hidden on desktop (`>640px` `display: none`), hidden when `body.is-reading` or when `.stage:has(.rsvp-reader-context.is-open)`.
   - To avoid blocking `touch.ts` tap/hold/swipe on `.stage`:
     - Either give `.rsvp-pause-cue` `pointer-events: none` (pure visual cue so tapping/holding/swiping anywhere on `.stage` hits `touch.ts` directly, while the bottom `.transport-bar` `▶` button provides an explicit resume button), OR make it a compact lower-stage `<button>` calling `player?.play()` (excluded by `touch.ts:97`'s `target.closest("button...")`, leaving the upper/center 90% of `.stage` unobstructed for `touch.ts`).
   - In `src/ui/touch.ts`: keep immediate `onStartHold`/`onEndHold` untouched when passed (`tests/touch.test.ts:47-212`). Optionally add `onLongPressStart` / `onLongPressEnd` (triggered via a `~280ms` timer canceled if pointer moves `>= 24px` or releases before `280ms`, skipping `onTogglePlay` on release when long-press fired) and wire it in `src/app/book-loader.ts:586-592` (`onLongPressStart: () => !isPlaying && play()`, `onLongPressEnd: () => pause()`), or verify `player.play()` / `player.pause()` via `book-loader.ts` options!

---

### Question 3: Mobile Layout Breaks (`<=640px`) & Vitest Test Contracts

#### Empirical + Static Layout Audit at `<=640px` (`390×844` & `360×800`)

| Area / Selector | File:Line | Break Observed / Verified Cause | Required Fix |
|---|---|---|---|
| `<meta name="viewport">` | `index.html:5` | Missing `viewport-fit=cover` — `env(safe-area-inset-*)` resolves to `0px` on Android edge-to-edge / cutout screens. | Add `viewport-fit=cover` (`content="width=device-width, initial-scale=1, viewport-fit=cover"`). |
| `#app` height | `app.css:161-170` | Uses `height: 100vh;` (`width: 100vw;`) — ignores dynamic Android soft keyboard (`adjustResize` in `src-tauri/android/AndroidManifest.xml:19`) & mobile browser bars. | Use `width: 100%; height: 100vh; height: 100dvh;`. |
| `.top-bar` safe area & title | `app.css:176-187, 189-241, 1988-1994` | `height: 48px` with `box-sizing: border-box` and `padding-top: env(safe-area-inset-top, 0px)` shrinks usable height by the notch inset! On `360×800`, `.header-book-title` (`max-width: 160px`) reaches `x=312px` right up against the `48px` fullscreen button. | `height: calc(var(--cds-spacing-09) + env(safe-area-inset-top, 0px)); min-height: var(--cds-spacing-09); flex-shrink: 0; padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) 0 env(safe-area-inset-left, 0px);`. Make `.top-bar-left { flex: 1; min-width: 0; }` and `.header-book-title { min-width: 0; max-width: 100%; }`. |
| `.stage` flex overflow | `app.css:276-286` | Missing `min-height: 0; overflow: hidden;`! Probe at `390×844` & `360×800` showed opening `.rsvp-pause-view` stretched `.stage` / `.rsvp-pause-view` to `1848.8px` / `1957.5px`, pushing `.controls-wrapper` off-screen! | Add `min-height: 0; overflow: hidden;` on `.stage`, and `min-height: 0;` on `.rsvp-reader-context`. |
| `.controls-wrapper` / `.controls` | `app.css:324-352, 631-647, 1995-1997` | Single `48px` row leaves `73.1px` (`390px`) / `47.6px` (`360px`) for `.progress-section`, wrapping `.progress` across 3–4 lines (`h=62.8px`, clipping vertically at `y=741.6` vs `752`). Touch buttons are `32px` (`<44px`). `body.is-reading .controls-wrapper` sets `pointer-events: none` (`:148`). | Hybrid multi-row mobile layout (`<=640px`), `white-space: nowrap` progress, `>=44px` controls, `pointer-events: auto` on `<=640px` / `(hover: none)`, `padding-bottom: calc(8px + env(safe-area-inset-bottom, 0px))`. |
| `.rsvp-sidebar` width & sync row | `app.css:693-708, 2569-2583`; `sidebar.ts:813-846` | `width: 340px; max-width: 85vw;` leaves a `58.5px` (`390px`) / `54px` (`360px`) sliver on the right. `.rsvp-sidebar-sync-row` has inline `display: flex` squeezing `syncInput` (`137px`) and `21px`-tall `Browse`/`Save`/`Lock` buttons (`53×21`, `41×21`, `30×22`). | At `<=640px`: `.rsvp-sidebar { width: 100vw; max-width: 100vw; border-right: none; padding-top: env(safe-area-inset-top, 0px); padding-bottom: env(safe-area-inset-bottom, 0px); }`. Wrap `.rsvp-sidebar-sync-row` (`flex-wrap: wrap; gap: 8px;`), input full-row (`flex: 1 1 100%; min-height: 44px; font-size: 16px;`), buttons `min-height: 44px; flex: 1;` (`lock` `min-width: 44px`). Back/close buttons `44×44px`. |
| `.rsvp-pause-view` header & selection toolbar | `app.css:1348-1505, 2006-2009, 2054-2097`; `pause-view.ts:576-582` | `.rsvp-pause-header` on `360px` has tight `gap: 16px` (`255.6px` title group in `336px`). `.rsvp-selection-toolbar` (`pause-view.ts:580`) only clamps `Math.max(10, left)` with no right-edge clamp (`18px` color dots). | Tighten `.rsvp-context-title-group` gap to `8px`, `44×44px` close button, `min-height: 44px` switch target on `<=640px`. Clamp toolbar `left` against `elemRect.width` + `max-width: calc(100% - 16px); flex-wrap: wrap;`, enlarge color dots to `>=28px` on mobile. |
| `.rsvp-hub-view` horizontal overflow | `app.css:1567-2024`; `hub-view.ts:573-608` | **Confirmed horizontal overflow in Playwright probe:** `hubView.sw = 412px` at both `390×844` (`+22px`) and `360×800` (`+52px`)! Caused by `folderInput` (`hub-view.ts:584`) having `flex: 1` without `min-width: 0` (`hubSyncFolderRow.sw = 373px` inside `310–340px`), `rsvp-hub-health-grid` `minmax(300px, 1fr)`, and `.rsvp-hub-card` lacking `min-width: 0`. | Set `min-width: 0` on `.rsvp-sync-folder-input`, `.rsvp-hub-url-input`, `.rsvp-hub-card`. Under `<=640px`: `.rsvp-hub-health-grid { grid-template-columns: 1fr; }`, `.rsvp-hub-sync-folder-row { flex-wrap: wrap; }`, `.rsvp-hub-intake { flex-direction: column; align-items: stretch; }`, `44px` touch buttons, compact `.rsvp-hub-sessions-table` padding + safe-area padding on `.rsvp-hub-view`. |
| `.rsvp-typography-studio` & `.rsvp-library-drawer` | `app.css:913-1342, 1998-2005` | `top: var(--cds-spacing-09)` & `max-height: calc(100vh - var(--cds-spacing-09))` ignore `100dvh` and `safe-area-inset-*`. `.rsvp-lib-url-input` lacks `min-width: 0`. Buttons/inputs are `28–36px` tall (`<44px`), `.rsvp-notes-list` uses `100vh`. | Update `top` & `max-height` to `100dvh` + `env(safe-area-inset-*)`; `min-width: 0` on `.rsvp-lib-url-input` and `.rsvp-typo-row-2col > div`; `min-height: 44px` interactive controls & `font-size: 16px` inputs on `<=640px`; `100dvh` on `.rsvp-notes-list`. |
| `src/ui/dialog.ts` & `conflict-dialog.ts` | `app.css:2460-2568, 2662-2858` | `.rsvp-confirm-dialog` lacks `max-height: 90dvh; overflow-y: auto;`, `.rsvp-confirm-dialog__btn` is `~28px` tall (`padding: 5px 12px`), `.rsvp-dialog__input` is `~36px` (`font-size: 13px`). `.cds--modal-container` uses `max-height: 90vh`. | Add `90dvh` + safe-area backdrop padding; on `<=640px`: `width: 100%` dialog, `min-height: 44px` buttons, `min-height: 44px; font-size: 16px` input, flex-wrap/full-width footer actions on conflict modal. |

#### Vitest UI & Integration Tests Pinning Selectors / Behavior
1. **`tests/viewport.test.ts`** (Node):
   - Pins `computeColumns` 1-code-point `center`, `viewportStylesheet()` selector `.rsvp-` prefix, `grid-template-columns: 1fr auto 1fr`, `min-width: 0`, `overflow: hidden`, `white-space: pre`, `transform: translateX(var(--reticle-offset))`, `backface-visibility: hidden`, and **absence of `font-family:` / `font-size:` / `will-change: transform` / `margin-left:` / `left: var(`**.
2. **`tests/ui/viewport.test.ts`** (jsdom):
   - Queries `.rsvp-viewport__ch--bionic, .rsvp-viewport__char--bionic`, `.rsvp-viewport__cell--pivot`, `.rsvp-viewport__grid` (`dataset.highlightColor`), `#rsvp-typo-clarity-select`, `font-smoothing-*` classes, and `--rsvp-font-smoothing`.
3. **`tests/touch.test.ts`** (Node):
   - Asserts `attachTouchControls` calls `onStartHold` immediately on `pointerdown` and `onEndHold` on `pointerup`/`pointercancel`, `onStepWpm(1)` on upward swipe (`>48px`), `onNextChunk()` on leftward swipe (`>48px`), and `onTogglePlay` on clean tap (`<24px`, `<=450ms`) when `onStartHold` is omitted.
4. **`tests/ui/controls.test.ts`** (jsdom):
   - Asserts `createChunkPicker` renders `.rsvp-chunk-container`, `.rsvp-chunk-btn` with **exact textContent `"1 WORD ▼"` .. `"4 WORDS ▼"`**, no `.chunk-step-btn`, `.rsvp-chunk-menu` with 4 `.rsvp-chunk-item[data-words]` items; `createHighlightControl` renders `.rsvp-mode-pill` (`"ORP"`, `"BIONIC"`), `.rsvp-highlight-menu` with 2 `.rsvp-highlight-item[data-mode]` items; `createBadgeControls` renders `.badge-group`.
5. **`tests/ui/pause-view.test.ts`** (jsdom):
   - Queries `.rsvp-reader-context`, `.rsvp-pause-view`, `.rsvp-context-header`, `.rsvp-context-auto-toggle`, `.rsvp-context-close`, `.rsvp-context-scroll`, `h2.rsvp-context-h1`, `h3.rsvp-context-h2`, `p.rsvp-context-paragraph`, `.rsvp-context-chunk.is-active.is-active-chunk`, `.rsvp-context-word[data-token-index]`, `.rsvp-toggle-switch[role="switch"]`, `.rsvp-note-btn`, and `mockViewport.element.classList.contains("rsvp-context-hidden")`.
6. **`tests/ui/sidebar.test.ts`** (jsdom):
   - Queries `.rsvp-sidebar-wrapper`, `.rsvp-sidebar-backdrop`, `.rsvp-sidebar`, `.rsvp-sidebar-close`, `.rsvp-sidebar-item[data-action]`, `.rsvp-sidebar-book-title`, `.rsvp-sidebar-back` (asserts `textContent.trim() === ""`!), `.rsvp-sidebar-subpanel-title`, `.rsvp-sidebar-subpanel`, `.rsvp-sidebar-sync-browse` (`textContent === "Browse"`), `.rsvp-sidebar-sync-input`, `.rsvp-sidebar-sync-save`, `.rsvp-sidebar-sync-lock` (`"🔓"`/`"🔒"`), `.rsvp-notes-panel` & `.rsvp-confirm-dialog`.
7. **`tests/ui/hub-view.test.ts`** (jsdom):
   - Queries `.rsvp-hub-view`, `.rsvp-hub-title`, `.rsvp-hub-sync-pill`, `.rsvp-hub-continue-btn`, `.rsvp-hub-kpi-card`, `.rsvp-hub-book-card`, `.rsvp-hub-btn-read`, `.rsvp-hub-btn-delete`, `.rsvp-hub-file-input`, `.rsvp-hub-url-input`, `.rsvp-hub-clip-btn`, `.rsvp-hub-sessions-table tbody tr`, `.rsvp-hub-sync-card`, `.rsvp-hub-storage-card`, `.rsvp-hub-sync-btn`, `.rsvp-sync-folder-browse-btn`, `.rsvp-sync-folder-input`, `.rsvp-sync-folder-save-btn`, `.rsvp-sync-folder-lock-btn`.
8. **`tests/ui/dialog.test.ts` & `tests/ui/conflict-dialog.test.ts`** (jsdom):
   - Queries `.rsvp-confirm-dialog-backdrop`, `.rsvp-confirm-dialog`, `[data-action="dialog-confirm"|"dialog-cancel"|"dialog-ok"]`, `.rsvp-dialog__input`, `.cds--modal.is-visible`, `.cds--modal-container`, `[data-action="keep-local"|"use-remote"|"merge-both"]`.
9. **`tests/ui/key-bindings.test.ts`** (jsdom) & **`tests/sync/syncthing-wiring.test.ts`** (jsdom):
   - `syncthing-wiring.test.ts:4` imports `src/main.ts` directly in jsdom — any new browser APIs (`ResizeObserver`, `matchMedia`) used at runtime in `main.ts`, `viewport.ts`, `typography.ts`, or `controls-bar.ts` MUST be feature-guarded.
10. **`verify-rsvp.cjs`** (Playwright `800×600`):
    - Asserts `document.body.classList.contains("is-reading")`, `.rsvp-viewport__cell--pivot` center x variance `<= 0.05px`, `.wpm-readout` text contains `"310"` after `ArrowUp`, `.rsvp-pause-view` visible after `V`, `.rsvp-hub-view` present after `H`.

---

## Patterns to Follow
- **CSS-first responsiveness + minimal structural hooks:** Use `@media (max-width: 640px)` in `src/styles/app.css` to reshape single-instance DOM controls rather than cloning `.wpm-readout` or badge pills.
- **Keep `viewportStylesheet()` pure:** Never add `font-size:`, `font-family:`, `margin-left:`, `left: var(`, or `will-change: transform` to `viewportStylesheet()` (`src/ui/viewport.ts:187-262`). Put base sizing rules in `src/styles/app.css` and per-frame overflow scaling on `grid.style.fontSize` inside `render()`.
- **Feature-guard DOM observers:** Guard `ResizeObserver` / `matchMedia` (`typeof ... !== "undefined"`) because `src/main.ts` runs inside jsdom during `tests/sync/syncthing-wiring.test.ts`.
- **Use `min-width: 0` and `min-height: 0` on flex/grid children:** Prevents intrinsic input widths (`hubSyncFolderRow`) and tall child panels (`.stage` + `.rsvp-pause-view`) from blowing out layout bounds.

## Anti-Patterns to Avoid
- **Do NOT put `font-size` in `viewportStylesheet()`:** Immediately fails `tests/viewport.test.ts:357-358`.
- **Do NOT keep `pointer-events: none` on `body.is-reading .controls-wrapper` for touch devices:** Renders the mobile Pause and WPM controls dead while reading.
- **Do NOT change `.rsvp-chunk-btn` textContent (`"3 WORDS ▼"`):** Fails `tests/ui/controls.test.ts:29-54`.
- **Do NOT alter immediate `onStartHold` behavior in `src/ui/touch.ts`:** Fails `tests/touch.test.ts:47-212`.
- **Do NOT use `100vh` alone or omit `viewport-fit=cover`:** Breaks `env(safe-area-inset-*)` and Android `adjustResize` soft-keyboard layout.
- **Do NOT use inline `fontSize` lock (`root.style.fontSize = "48px"`) in `typography.ts` without CSS custom-property override:** Blocks mobile `@media` sizing and forces `.rsvp-context-lines` to `48px`.

---

## Risks
- **Font metric layout read inside `viewport.ts` `render()`:** Reading `scrollWidth`/`clientWidth` after `paint()` triggers synchronous layout calculation once per frame. Mitigation: only clear `grid.style.fontSize = ""` when non-empty and only measure when `preCell.clientWidth > 0` (no-op in jsdom).
- **WPM slider vs keyboard/button sync:** Dragging `.wpm-slider` fires rapid `input` events; `player.setWpm()` reschedules the active frame when playing (`src/engine/player.ts:335-346`). Mitigation: keep `step="10"` (matching `WPM_STEP`) and guard redundant `setWpm` calls (`player.ts:338` already early-returns if `nextWpm === wpm`).
- **On-stage pause cue overlapping context lines:** On smaller `360×640` / `360×800` viewports with `3` dimmed context lines, `.rsvp-pause-cue` could collide with `.rsvp-context-lines--below` if centered too close to the reticle. Mitigation: pin `.rsvp-pause-cue` near the bottom edge of `.stage` (`position: absolute; bottom: 12px;`) and keep `.viewport-host` vertically centered with modest padding.

## Recommendations for Planning
1. **Plan 22-01 (Engine, Viewport Auto-Scaling & Typography CSS Variables):**
   - Add `nextParagraph()` to `src/engine/player.ts` + Vitest coverage in `tests/player.test.ts`.
   - Switch `src/ui/typography.ts` to `--rsvp-user-font-size` / `--rsvp-font-size` custom properties; add mobile base sizing and decoupled `.rsvp-context-lines` sizing in `src/styles/app.css`.
   - Add `scrollWidth > clientWidth` per-frame grid auto-fit scaling in `src/ui/viewport.ts` (plus `ResizeObserver` guard), preserving `viewportStylesheet()` contract and `<0.05px` pivot variance.
2. **Plan 22-02 (Hybrid Mobile Bottom HUD, Pause Cue & Touch Safety):**
   - Add transport icons to `src/ui/icons.ts`.
   - Extend `src/ui/controls-bar.ts` with WPM slider (`50–1500`), `>=44px` transport deck (`|< << ▶/⏸ >> >|`), `setPlaying()`, and non-wrapping `.progress`; wire callbacks + `setPlaying` in `src/main.ts`.
   - Add optional non-breaking long-press hold support in `src/ui/touch.ts` + `src/app/book-loader.ts` (keeping `tests/touch.test.ts` green) and mount `.rsvp-pause-cue` in `.stage`; fix `body.is-reading .controls-wrapper` `pointer-events` on mobile/touch.
3. **Plan 22-03 (Safe-Area `100dvh` Shell, Drawer/Hub Mobile Fixes & Verification):**
   - Add `viewport-fit=cover` in `index.html`; switch `#app`, drawers, notes list, and modals to `100dvh` + `env(safe-area-inset-*)`; add `min-height: 0; overflow: hidden;` on `.stage`.
   - Fix `.top-bar` safe-area height & flex title truncation, `100vw` `.rsvp-sidebar` with stacked `>=44px` Sync Folder row, `.rsvp-hub-view` horizontal overflow (`min-width: 0`, `1fr` health grid, stacked sync/intake rows), `.rsvp-pause-view` header/toolbar clamping, `.rsvp-library-drawer`, and `dialog.ts` mobile touch sizing.
   - Add Vitest coverage (`tests/ui/controls-bar.test.ts`, `tests/player.test.ts`, `tests/touch.test.ts`, `tests/ui/viewport.test.ts`) and run both desktop `npm run test:jitter` (`800×600`) AND a Playwright mobile viewport gate (`390×844` and `360×800`) asserting `scrollWidth <= innerWidth`, `<0.05px` ORP variance, `>=44px` transport targets, WPM/Chunk/ORP/Pause-cue flows.
