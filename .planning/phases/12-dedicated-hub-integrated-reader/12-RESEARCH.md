# Phase 12 Research: Dedicated Hub, Integrated Reader & Navigation Architecture

## Executive Summary

Phase 12 addresses fundamental UI/UX architectural improvements identified during user testing:
1. **Dedicated Reading Hub & Dashboard View**: Decouple the reading hub/dashboard from the RSVP reader viewport into two distinct views (`hub` and `reader`) with two-way navigation.
2. **Rich Structured Sample Text**: Replace the 5 basic sentences with a realistic, multi-section chapter with headings, formatting, dialogue, and varied clause lengths for visual RSVP testing.
3. **Integrated Chapter Context**: Eliminate the disconnected floating modal popup for chapter context; embed it directly into the reader stage with consistent typography, active chunk highlighting, and word-jump seeking.
4. **Hierarchical Left-Docked Submenus**: Unify all secondary drawers (Typography, Info) so they build directly from the left sidebar navigation frame with a back-button hierarchy, eliminating disconnected panels opening on the right or floating as overlays.
5. **Direct Numeric Chunk Input**: Add a numeric input box (1–7) alongside steppers and keyboard shortcuts.
6. **All-Options Highlight Mode Menu**: Replace blind click-cycling with a popover menu showing all 5 highlight modes with clear descriptions and active indicator.

---

## 1. View Architecture: Hub View vs Reader View

### Current State
`src/main.ts` mounts a single `.stage` holding `viewport.element`. The library is a sliding drawer, and the dashboard was planned as another modal drawer. There is no concept of a dedicated "home" or "reading hub" screen.

### Proposed Architecture
Create a two-view application state in `src/main.ts`:
```typescript
type AppView = 'hub' | 'reader';
```

- **`HubView` (`src/ui/hub-view.ts`)**:
  - Full-page Carbon v11 dashboard.
  - Header: App brand, active sync status pill, "Continue Reading [Active Book]" primary action button.
  - KPI Summary Grid: Total Reading Time, Total Words Read, Average WPM, Peak WPM (from `fetchDashboardData`).
  - Reading Velocity & Recent Sessions list.
  - Library Collection: Grid/list of stored books with covers/placeholders, title, author, progress bar + %, "Read" action, and "Delete" action.
  - Intake Section: "Import File" (.epub, .pdf, .txt) and "Clip Web Article" URL input.
  - Sync & Storage Health card: Transport badge, sync status, "Sync Now" trigger, session cap monitor (N / 200), and storage usage estimate.

- **`ReaderView`**:
  - Clean, distraction-free reading canvas.
  - Top bar: Left hamburger menu, "RSVP SPEED / [Book Title]", and a prominent "Hub" button to return to the Hub View.
  - Viewport stage: RSVP reticle or integrated chapter context.
  - Controls HUD: WPM stepper & inline editor, chunk size numeric input, highlight mode dropdown menu, progress bar with estimated time remaining.

- **Navigation Transitions**:
  - In Hub: clicking "Read" on any book or "Continue Reading" sets the active book and switches view to `reader`.
  - In Reader: clicking "Hub" in the top bar (or pressing `H` / `Escape`) switches view to `hub`.

---

## 2. Structured Sample Text with Headings

### Current State
`src/main.ts` defines `SAMPLE_PARAGRAPHS` as 5 plain strings. It contains no headings, no complex formatting, no dialogue, and no variation in structure.

### Proposed Architecture
Create `src/data/sample-book.ts`:
- Define `SAMPLE_BOOK: DocumentBook`:
  - `id`: `'sample-primer'`
  - `title`: `'The Visual Flow: An RSVP Primer'`
  - `author`: `'Antigravity Speed Reading Lab'`
  - Rich sections with headings:
    - `# Chapter 1: The Physiology of Rapid Reading` (Heading 1)
    - Paragraphs explaining fixation pauses vs saccadic eye movements.
    - `## Section 1.1: Optimal Recognition Point` (Heading 2)
    - Dialogue and complex punctuation: em-dashes, semicolons, colons, quotes.
    - `## Section 1.2: Cadence and Cognitive Breathing` (Heading 2)
    - Numbered / bullet points explaining micro-pauses at clause boundaries.
    - `# Chapter 2: High-Velocity Comprehension` (Heading 1)
- Locators tagged with semantic kinds or paragraph prefix (e.g. `isHeading: boolean`, `headingLevel?: 1 | 2`) so both the RSVP tokenizer and the chapter context renderer can format headings distinctly.

---

## 3. Integrated Chapter Context View

### Current State
`src/ui/pause-view.ts` creates `.rsvp-pause-view`, a fixed full-screen modal popup with a dark backdrop (`rgba(0,0,0,0.7)`) and a detached center panel (`.rsvp-pause-panel`). It feels disconnected from the reader stage.

### Proposed Architecture
Refactor the context view to live inside the reader stage:
- Instead of a floating modal popup, `.rsvp-reader-context` is rendered directly in the stage container (`stage.append(contextView.element)`).
- When active (via toggle switch in HUD, pressing `F`, or automatically on pause when "Show on Pause" is enabled):
  - The RSVP reticle viewport smoothly toggles off and the inline chapter context expands in the reader viewport.
  - Chapter context inherits the user's typography settings (font family, font size, line height, theme colors).
  - Headings are styled as clear section headers (`<h2>`, `<h3>`).
  - Active paragraph is scrolled into view, with the current reading chunk highlighted in the accent color.
  - Clicking any word or sentence instantly seeks `player.seek(chunkIndex)` and returns to RSVP reading.
  - Pressing `Space` or `F` immediately resumes RSVP playback.

---

## 4. Hierarchical Left Sidebar Submenus

### Current State
- Sidebar opens on left.
- Clicking "Display & Typography" closes the sidebar and opens a panel on the **right** (`.rsvp-typography-studio { right: 0; }`).
- Clicking "Library" closes the sidebar and opens another drawer on the left.
- Clicking "Full Chapter Context" opens a modal in the **center**.
- Submenus feel disconnected and isolated.

### Proposed Architecture
- All sidepanel drawers dock on the **left** and build directly from the sidebar.
- Refactor `createSidebar`:
  - Main menu:
    - "Reading Hub & Dashboard" -> navigates to Hub View.
    - "Display & Typography" -> drills down into the Typography panel within the same left frame!
    - "Full Chapter Context" -> toggles inline chapter context in the reader.
  - When drilling down into Display & Typography:
    - The left panel header shows: `[< Back to Menu] Display & Typography`.
    - The content area displays the typography controls (font, size, weight slider, theme presets).
    - Clicking `Back` returns to the main sidebar menu.
  - Consistent width (`360px`), matching background (`var(--cds-layer-01)`), and consistent slide animation.

---

## 5. Chunk Size Numeric Input Box

### Current State
`chunkPill` is a button (`3w`) that only cycles 1 to 7 on click:
`wordsPerChunk = wordsPerChunk >= 7 ? 1 : wordsPerChunk + 1`.
There is no direct numeric entry.

### Proposed Architecture
Replace or augment the pill with a numeric input:
- Option A: Click chunk pill to activate inline number input (same pattern as WPM input).
- Option B: A dedicated chunk stepper group: `[ - ] [ input number 1-7 ] [ + ]`.
- Recommended: A compact badge group where clicking the number allows direct numeric editing (input `type="number" min="1" max="7"`), with `Enter`/`blur` clamping between 1 and 7 and immediately triggering `rebuild()`, while keyboard shortcuts `[` and `]` step by ±1.

---

## 6. Highlight Mode Options Menu

### Current State
`modePill` is a button that cycles through `['orp', 'phrase-center', 'bionic', 'hybrid', 'uniform']` on each click. The user has no way of knowing what modes exist without cycling through them.

### Proposed Architecture
- Clicking `modePill` opens a Carbon v11 popover menu (`.rsvp-highlight-menu`):
  - **Basic ORP**: "Anchors on the ORP of the first content word (Default)"
  - **Phrase-Center ORP**: "Centers ORP on the entire chunk width"
  - **Bionic Prefix**: "Bolds the leading 35% of letters in each word"
  - **Hybrid ORP + Bionic**: "Combines ORP reticle pivot with bionic bolding"
  - **Uniform Clean**: "Clean, unembellished uniform text"
- Active mode has an icon / checkmark indicator.
- Clicking an option immediately calls `player.setHighlightMode(mode)`, updates the badge text, and closes the popover.
- Closes on click-outside or `Escape`.

---

## 7. Plan Slicing & Verification Strategy

- **Plan 12-01: Separate Reading Hub & Dashboard View**
  - Files: `src/ui/hub-view.ts`, `src/main.ts`, `src/styles/app.css`, `tests/ui/hub-view.test.ts`
  - Verification: Hub renders KPIs, library, sync, storage; switching between Hub and Reader works cleanly.
- **Plan 12-02: Structured Sample Text & Integrated Reader Chapter Context**
  - Files: `src/data/sample-book.ts`, `src/ui/pause-view.ts`, `src/styles/app.css`, `src/main.ts`, `tests/ui/pause-view.test.ts`, `tests/data/sample-book.test.ts`
  - Verification: Sample text has headings/formatting; chapter context renders inline inside the reader stage with click-to-seek.
- **Plan 12-03: Hierarchical Left Sidebar Submenus & HUD Controls (Chunk Box & Highlight Menu)**
  - Files: `src/ui/sidebar.ts`, `src/ui/typography.ts`, `src/main.ts`, `src/styles/app.css`, `tests/ui/sidebar.test.ts`, `tests/ui/controls.test.ts`
  - Verification: Typography drills down inside left sidebar; chunk size allows direct numeric input; highlight mode shows all 5 options in a popover menu.
