# Phase 3: EPUB metadata + real CFIs — Research

## Summary

foliate-js EPUB exposes `epub.metadata` (title as language map/string, author as contributor array) and sections carry a real `.cfi` (from `resources.cfis[index]`). Current code fabricates both. Fix in `src/ingest/epub.ts`.

## Key findings

- `epub.metadata.title` is either a string or a language-map object (`{ en: "..." }`). Handle both.
- `epub.metadata.author` is an array of contributor objects `{ name, ... }` where `name` is a string or language map. Take first.
- `section.cfi` is a CFI string. Use as the chapter base; fall back to synthetic `/6/${(i+1)*2}` when absent.
- Paragraph locators become `epubcfi(${baseCfi}!/${index+1})`.
- No new deps.

## Risks

- metadata may be missing → fall back to chapter title / 'Unknown'.
- CFI may be undefined in older foliate versions → fallback synthetic.