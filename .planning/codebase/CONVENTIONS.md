# Coding Conventions

**Analysis Date:** 2026-10-25

## Naming Patterns

**Files:**
- `kebab-case.ts` for multi-word modules (`pause-view.ts`, `library-drawer.ts`, `webview-clipper.ts`)
- Single-word lowercase for single-concept modules (`chunk.ts`, `orp.ts`, `cadence.ts`)
- `*.test.ts` under `tests/` (engine) or `tests/ingest/` (jsdom env)

**Functions:**
- `camelCase`, verbs for actions (`tokenizeParagraphs`, `buildChunks`, `resolvePivot`, `frameDurationMs`)
- Factory functions `createX` / `attachX` (`createPlayer`, `createViewport`, `attachTouchControls`)
- Predicates prefixed with `is`/`has` (`isScannedPage`, `isRenderable`, `hasCjk`)

**Variables:**
- `camelCase`; module-level constants `UPPER_SNAKE_CASE` (`MAX_CHUNK_CHARS`, `WPM_MIN`, `DEFAULT_WPM`, `SYNC_STATE_MAX_BYTES`, `VIRTUAL_LOCATION_BYTES`)
- `readonly` on all data interfaces and `Object.freeze` for shared constants (`DEFAULT_CADENCE_PARAMS`)

**Types:**
- `PascalCase` interfaces/types (`Token`, `Chunk`, `PlayerState`, `SyncState`)
- Discriminated unions for results (`IngestResult`, `SyncResult`, `WebClipResult`, `IngestError`)
- `readonly` modifier on every interface field; arrays typed `readonly T[]`

## Code Style

**Formatting:**
- No Prettier config present (verified: no `.prettierrc`, no `prettier` dependency). Formatting is by author discipline; indentation is 2 spaces.
- TypeScript `isolatedModules` + `verbatimModuleSyntax` enforced by `tsc`.

**Linting:**
- No ESLint/Biome config present (verified: no `.eslintrc*`, `eslint.config.*`, `biome.json`). Do not invent a linter.
- Enforced instead: `tsc --noEmit` (strict), commitlint, Vitest.

**TypeScript strictness (the load-bearing convention):**
- `noUncheckedIndexedAccess` is ON. Every array index returns `T | undefined`; code guards explicitly:
  - `const unit = units[i]; if (unit === undefined) continue;` (`src/engine/tokenize.ts`)
  - `const last = tokens[tokens.length - 1]; if (last === undefined) ...` (`src/engine/cadence.ts`)
  - `chunks[chunkIndex]` guarded in `currentChunk()` (`src/engine/player.ts`)
- `exactOptionalPropertyTypes` is ON. Optional props are not assignable to `undefined` implicitly; factories use `??` defaults (`options.wpm === undefined ? DEFAULT_WPM : clampWpm(options.wpm)`).
- `verbatimModuleSyntax` is ON. Type-only imports use `import type`:
  - `import type { Player, PlayerState } from './engine/player';`
  - `import { tokenizeParagraphs } from './engine/tokenize';` (value) vs `import type { Chunk } from './engine/types';`
- `noImplicitOverride` is ON for class methods (`src/sync/engine.ts` `SyncEngine`).
- `noFallthroughCasesInSwitch` is ON; switch statements handle all cases or throw.

**Import organization:**
- Order observed: external packages first, then relative modules; type-only imports grouped with `import type`.
- Path aliases: none. All imports are relative (`../engine/types`, `./chunk`).
- Barrel files: `src/ingest/index.ts`, `src/scraper/index.ts`, `src/sync/index.ts` re-export public API; engine has no barrel (direct module imports).

## Import Organization

**Order:**
1. Side-effect imports (`import './styles/app.css'`)
2. External packages (`import DOMPurify from 'dompurify'`)
3. Internal value imports (`import { buildChunks } from './engine/chunk'`)
4. Internal type imports (`import type { Chunk } from './engine/types'`)

**Path Aliases:**
- None. Relative paths only.

## Error Handling

**Patterns:**
- Discriminated results for expected failures: `{ ok: true, ... } | { ok: false, error }` (`IngestResult`, `SyncResult`, `WebClipResult`). Callers branch on `.ok`.
- Thrown `RangeError`/`Error` for invariant violations and invalid input: `clampWpm`, `stepWpm`, `baseDurationMs`, `assertChunkSize`, `setHighlightMode`.
- Engine never throws during playback (timer callbacks): guards degrade to zero-length frames (`isRenderable`).
- Empty/destroyed guards return early: `if (destroyed || isEmpty) return;` (player).
- UI catches and `alert()`s: `handleFileImport`, library drawer clip/restore.
- Swallowed catches are explicit and commented: `catch { // fallback to sample paragraphs }` (`src/main.ts`), `catch { // ignore }` (analytics/localStorage).

## Logging

**Framework:** `console` (TS side); Tauri `tauri-plugin-log` (Info) on native side.

**Patterns:**
- Errors surfaced via `alert()` to the user; no structured logging, no request IDs.
- Native Rust uses `log::LevelFilter::Info` (`src-tauri/src/lib.rs`).

## Comments

**When to Comment:**
- Module-level doc comments explain *why* (anti-jitter rationale, cadence model, tokenizer limitations).
- Inline comments explain non-obvious decisions and invariants, especially `noUncheckedIndexedAccess` guards.
- `TODO`/`FIXME`/`HACK`/`XXX`: none found in `src/` (grep returned nothing). Stubs are documented in comments (e.g. `renderPageToCanvas` "Implementation lives in the worker").

**JSDoc/TSDoc:**
- Extensive JSDoc on exported functions with `@param`/`@returns`/`@throws`. Internal helpers less documented.

## Function Design

**Size:** Engine functions are small and pure; UI factories are large (typography.ts ~459 lines, main.ts ~632 lines).

**Parameters:** Options objects for factories (`PlayerOptions`, `ViewportOptions`, `TouchControllerOptions`, `LibraryDrawerOptions`); positional for pure math (`frameDurationMs(chunk, wpm, frame, params)`).

**Return Values:** Discriminated results for I/O; `readonly` data for engine; handle interfaces for UI factories.

## Module Design

**Exports:** Named exports only; no default exports except DOMPurify (external). Engine modules export functions + types.

**Barrel Files:** `src/ingest/index.ts`, `src/scraper/index.ts`, `src/sync/index.ts` aggregate. Engine is consumed module-by-module.

**State:** No module-level mutable state in engine. UI factories close over local state; `dbInstance` and OCR `cache` are module-level singletons by design.

---
*Convention analysis: 2026-10-25*
