# Plan 15.1 Summary: Position Stability & Token-Anchored Chunk Resizing

## Accomplishments
- Implemented `findChunkIndexForToken` and `getTokenIndexForChunk` in `src/engine/chunk.ts`.
- Added unit tests in `tests/chunk.test.ts` verifying that across all chunk size transitions (1w ↔ 2w ↔ 3w ↔ 4w), reading position stays anchored to the exact same word/token.
- Refactored `rebuild` in `src/main.ts` to accept `initialTokenIndex`, computing the target chunk index in the new chunk array.
- Updated `onChunkSizeChange` and keyboard `[` / `]` handlers to preserve the active token index instead of reusing old chunk indices.
- Anchored reading progress restoration and session reading analytics to token index, while maintaining backward compatibility with legacy progress records.

## Verification
- `npm test tests/chunk.test.ts`: all 49 tests pass.
- `npm test && npm run typecheck`: clean, all 490 tests pass.
