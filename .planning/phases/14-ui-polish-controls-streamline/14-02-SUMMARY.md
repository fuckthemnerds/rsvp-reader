---
phase: 14-ui-polish-controls-streamline
plan: 02
completed_at: 2026-10-26T21:13:00Z
duration_minutes: 11
---

# Summary: Chunk Size Popover Picker (1-4 Words), Streamlined ORP Modes & Dashboard 'H' Shortcut

## Results
- 2 tasks completed
- All 487 tests passed across 31 test files
- Strict TypeScript clean (`tsc --noEmit`)
- Production build clean (`vite build`)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Implement chunk size popover picker (1-4 words) and ensure screen fit | 36eca18 | ✅ |
| 2 | Streamline highlight modes to ORP & Bionic+ORP and map 'H' to Dashboard | 176e9b4 | ✅ |

## Deviations Applied
1. [In-scope adjustment] `tests/player.test.ts` and `tests/viewport.test.ts` updated to align with the new universal phrase-center ORP geometry contract across highlight modes.

## Files Changed
- `src/ui/controls.ts` - Replaced `+`/`-` stepper with `createChunkPicker` popover menu (1, 2, 3, 4 words), active checkmarks, and singular/plural button readout; streamlined `HIGHLIGHT_MODE_DEFS` to ORP and Bionic + ORP.
- `src/styles/app.css` - Bounded `.viewport-host` with `max-width: 100vw; box-sizing: border-box; overflow: hidden;`; added `.rsvp-chunk-container`, `.rsvp-chunk-btn`, `.rsvp-chunk-menu`, and `.rsvp-chunk-item` styling matching Carbon v11 design language.
- `src/engine/orp.ts` - Updated `resolvePivot` so all modes balance using `phraseCenterPivotIndex(chars, chunk.charLength)` (single-word chunks on word ORP, multi-word chunks on optical phrase center); removed obsolete `anchoredPivotIndex`.
- `src/main.ts` - Mapped `h` and `H` keys directly to unconditionally toggle the Reading Hub & Dashboard; clamped `]` step shortcut to 4 words max.
- `tests/ui/controls.test.ts` - Added component tests for `createChunkPicker` popover menu (1-4 words), active checkmark indicator, button label formatting, Escape/outside click dismissal, `[`/`]` stepping, and streamlined 2-mode highlight menu.
- `tests/orp.test.ts` - Updated `resolvePivot` tests to verify phrase-center ORP geometry across single-word and multi-word chunks in ORP, bionic, hybrid, and uniform modes.
- `tests/ui/viewport.test.ts` - Added tests for phrase-center ORP pivot rendering on single-word and multi-word chunks in `orp` and `bionic` modes.
- `tests/player.test.ts` & `tests/viewport.test.ts` - Aligned multi-word pivot expectations with phrase-center balancing contract.

## Verification
- `npm test -- tests/ui/controls.test.ts`: ✅ 18/18 tests passed
- `npm test -- tests/orp.test.ts tests/ui/controls.test.ts tests/ui/viewport.test.ts`: ✅ 71/71 tests passed
- `npx tsc --noEmit`: ✅ Strict TypeScript clean with 0 errors
- `npm run build`: ✅ Production build succeeded
- `npm test`: ✅ All 487 tests passed across 31 test files
