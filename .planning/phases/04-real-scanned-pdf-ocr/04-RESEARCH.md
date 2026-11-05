# Phase 4: Real scanned-PDF OCR — Research

## Summary

`renderPageToCanvas` in `src/ingest/ocr.ts` was a 1x1 stub. Implement real 300-DPI render using PDF.js page.render. Cache already keyed `${md5}:${page}`. Scanned path in pdf.ts already routes through normalizer.

## Key findings

- PDF.js page: `getViewport({scale})`, `render({canvasContext, viewport}).promise`.
- scale = targetDpi / 72 (300/72 ≈ 4.1667).
- Use OffscreenCanvas when available (worker), else HTMLCanvasElement.
- render is async → make renderPageToCanvas async; update caller in pdf.ts to await.
- No new deps (pdfjs-dist already).

## Risks

- jsdom lacks getContext; tests mock the page and render, don't exercise real canvas. Real rendering verified on browser/worker runtime.EOF
echo done
