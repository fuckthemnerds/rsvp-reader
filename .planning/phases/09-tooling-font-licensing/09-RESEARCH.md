# Phase 9: Tooling + font licensing — Research

## Summary

- ESLint/Prettier not configured (QA-01, PLAT-05).
- Rust hash_file_md5 reads whole file → must stream first 10 MB (QA-03).
- iA Writer Quattro licensing unverified (UI-01).

## Key findings

- Add eslint + prettier config + npm scripts.
- Rust: stream hash via BufReader read up to 10 MB.
- Font: verify license; replace or remove.

## Risks

- none
