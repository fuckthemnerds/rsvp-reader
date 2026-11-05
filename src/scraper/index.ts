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

import {
  clipFromWebView,
  processWebClip,
  createWebViewClipper,
  type WebViewClipperHandle,
} from './webview-clipper';
import { runReadability, splitIntoParagraphs } from './readability';
import type {
  RawClip,
  ReadabilityResult,
  WebClipParagraph,
  WebClipChapter,
  WebClipBook,
  WebClipError,
  WebClipResult,
} from './types';
import { getBrowserExtensionFiles } from './browser-extension';
import { isTauriEnvironment } from '../storage/driver';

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
export async function ingestAndroidShare(input: {
  text?: string;
  url?: string;
  title?: string;
}): Promise<WebClipResult> {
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
    return {
      ok: false,
      error: { kind: 'empty-clip', reason: 'URL share requires Rust HTTP fetch' },
    };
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

/**
 * Fetch and ingest a URL using native Tauri HTTP if available, or fetch().
 * If the input is raw article text (contains newlines or sentence spaces without a domain),
 * it is directly ingested as a text clip.
 */
export async function fetchAndIngestUrl(url: string): Promise<WebClipResult> {
  const trimmed = url.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: { kind: 'empty-clip', reason: 'URL or text cannot be empty' },
    };
  }

  // Detect direct pasted article text instead of a URL
  if (
    trimmed.includes('\n') ||
    (trimmed.includes(' ') &&
      !/^https?:\/\//i.test(trimmed) &&
      !/^[a-z0-9-]+(\.[a-z0-9-]+)+/i.test(trimmed))
  ) {
    const lines = trimmed
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    const html = lines.map((p) => `<p>${p}</p>`).join('\n');
    return processWebClip({
      html: `<html><body>${html}</body></html>`,
      url: 'pasted:text',
      timestamp: Date.now(),
      route: 'webview',
    });
  }

  const normalizedUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let html: string;
  try {
    if (isTauriEnvironment()) {
      const mod = await import('@tauri-apps/api/core');
      html = await mod.invoke<string>('fetch_url', { url: normalizedUrl });
    } else {
      const response = await fetch(normalizedUrl);
      if (!response.ok) {
        if (response.status === 403) {
          return {
            ok: false,
            error: {
              kind: 'readability-failed',
              reason:
                'Access blocked by website (HTTP 403 Forbidden). The site may block automated readers or require login/CAPTCHA. Tip: You can copy and paste the article text directly into this box to speed-read it!',
            },
          };
        }
        return {
          ok: false,
          error: {
            kind: 'readability-failed',
            reason: `HTTP ${response.status}: ${response.statusText || 'Fetch failed'}`,
          },
        };
      }
      html = await response.text();
    }
  } catch (err) {
    const isBrowser = !isTauriEnvironment();
    const errMsg = String(err);
    if (errMsg.includes('403')) {
      return {
        ok: false,
        error: {
          kind: 'readability-failed',
          reason:
            'Access blocked by website (HTTP 403 Forbidden). The site may block automated readers or require login/CAPTCHA. Tip: You can copy and paste the article text directly into this box to speed-read it!',
        },
      };
    }
    const hint = isBrowser
      ? ' (Cross-origin fetch blocked by browser CORS policy. Please use the Tauri desktop or mobile app to clip external URLs)'
      : '';
    return {
      ok: false,
      error: { kind: 'readability-failed', reason: `Failed to fetch URL: ${errMsg}${hint}` },
    };
  }
  return ingestRustHttp(html, normalizedUrl);
}

/**
 * Check for pending Android Share Intent on app startup or resume.
 */
export async function checkAndroidShareIntent(): Promise<WebClipResult | null> {
  try {
    const mod = await import('@tauri-apps/api/core').catch(() => null);
    if (!mod || typeof mod.invoke !== 'function') return null;
    const textOrUrl = await mod.invoke<string | null>('check_android_intent');
    if (!textOrUrl || textOrUrl.trim().length === 0) return null;
    if (textOrUrl.startsWith('http://') || textOrUrl.startsWith('https://')) {
      return fetchAndIngestUrl(textOrUrl);
    }
    return ingestAndroidShare({ text: textOrUrl });
  } catch {
    return null;
  }
}
