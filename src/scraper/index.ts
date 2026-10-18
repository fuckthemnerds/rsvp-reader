/**
 * Unified web clip dispatcher.
 *
 * Routes clips from all four intake methods through Readability:
 * 1. Browser extension (manifest v3) — clips live DOM from active tab
 * 2. In-app WebView clipper — user browses in embedded iframe
 * 3. Android Share Intent — receives text/plain from other apps
 * 4. Rust HTTP fetch — native HTTP via Tauri invoke
 *
 * All routes produce a RawClip → runReadability → WebClipBook.
 */

import { clipFromWebView, processWebClip, createWebViewClipper, type WebViewClipperHandle } from './webview-clipper';
import { runReadability, splitIntoParagraphs } from './readability';
import type { RawClip, ReadabilityResult, WebClipParagraph, WebClipChapter, WebClipBook, WebClipError, WebClipResult } from './types';
import { getBrowserExtensionFiles } from './browser-extension';

// Re-export types
export type {
  RawClip,
  ReadabilityResult,
  WebClipParagraph,
  WebClipChapter,
  WebClipBook,
  WebClipError,
  WebClipResult,
} from './types';
export { type WebViewClipperHandle } from './webview-clipper';

export { clipFromWebView, processWebClip, createWebViewClipper } from './webview-clipper';
export { runReadability, splitIntoParagraphs } from './readability';
export { getBrowserExtensionFiles } from './browser-extension';

/**
 * Process a clip from any route (extension, webview, android-share, rust-http).
 * This is the single entry point for web clip ingestion.
 */
export async function ingestWebClip(clip: RawClip): Promise<WebClipResult> {
  return processWebClip(clip);
}

/**
 * Process a clip from the Android Share Intent (route 3).
 * The Android side sends plain text or a URL via Tauri invoke.
 */
export async function ingestAndroidShare(
  input: { text?: string; url?: string; title?: string },
): Promise<WebClipResult> {
  if (input.text && input.text.trim().length > 0) {
    // Direct text share — wrap as minimal HTML
    const clip: RawClip = {
      html: `<html><body>${input.text.trim()}</body></html>`,
      url: input.url ?? 'android-share:text',
      timestamp: Date.now(),
      route: 'android-share',
    };
    return processWebClip(clip);
  }
  if (input.url) {
    // URL share — fetch via Rust HTTP (route 4)
    // This will be handled by the Rust invoke handler
    return { ok: false, error: { kind: 'empty-clip', reason: 'URL share requires Rust HTTP fetch' } };
  }
  return { ok: false, error: { kind: 'empty-clip', reason: 'No text or URL in share intent' } };
}

/**
 * Process a clip from the Rust HTTP fetch (route 4).
 * Called from Tauri invoke handler after native fetch.
 */
export async function ingestRustHttp(html: string, url: string): Promise<WebClipResult> {
  const clip: RawClip = {
    html,
    url,
    timestamp: Date.now(),
    route: 'rust-http',
  };
  return processWebClip(clip);
}