/**
 * In-app WebView clipper — Route 2.
 *
 * Embeds a WebView (iframe on web, Tauri WebView on desktop/Android) where
 * the user can browse, log in, and click "Feed Displayed Page to RSVP".
 * Modeled on Readest's "From Web Browser" tool.
 */

import type { RawClip, WebClipBook, WebClipResult } from './types';
import { runReadability, splitIntoParagraphs } from './readability';
import type { SourceLocator } from '../engine/types';
import { VIRTUAL_LOCATION_BYTES, virtualLocationCount, bookIdFromMd5 } from '../ingest/types';
import { strToU8 } from 'fflate';

/**
 * Clip the current WebView document.
 *
 * @param webviewDocument - The document inside the WebView/iframe
 * @param url - Current URL
 * @returns Raw clip ready for Readability
 */
export function clipFromWebView(
  webviewDocument: Document,
  url: string,
): RawClip {
  return {
    html: webviewDocument.body?.innerHTML ?? '',
    url,
    timestamp: Date.now(),
    route: 'webview',
  };
}

/**
 * Process a raw clip into a WebClipBook.
 *
 * @param clip - Raw clip from any route
 * @returns WebClipBook ready for the RSVP engine
 */
export async function processWebClip(clip: RawClip): Promise<WebClipResult> {
  try {
    const readability = await runReadability(clip.html, clip.url);
    const paragraphs = splitIntoParagraphs(readability.content);

    if (paragraphs.length === 0) {
      return { ok: false, error: { kind: 'no-content', reason: 'Readability produced no paragraphs' } };
    }

    // Convert to WebClipParagraph with SourceLocator (character offset)
    const webParagraphs = paragraphs.map((p, index) => ({
      text: p.text,
      locator: { kind: 'web-clip', url: clip.url, charOffset: p.charOffset } as SourceLocator,
    }));

    const chapter: WebClipChapter = {
      id: 'chapter-1',
      title: readability.title,
      paragraphs: webParagraphs,
      locator: { kind: 'web-clip', url: clip.url, charOffset: 0 } as SourceLocator,
    };

    const byteSize = strToU8(clip.html).length;
    const md5Hex = await computeMd5(clip.html);

    const book: WebClipBook = {
      id: bookIdFromMd5(md5Hex),
      title: readability.title,
      author: readability.siteName ?? readability.byline ?? '',
      chapters: [chapter],
      paragraphs: webParagraphs,
      format: 'web',
      byteSize,
      virtualLocations: virtualLocationCount(byteSize),
    };

    return { ok: true, book };
  } catch (err) {
    return { ok: false, error: { kind: 'readability-failed', reason: String(err) } };
  }
}

/** Compute MD5 hash of a string (for book ID). */
async function computeMd5(input: string): Promise<string> {
  const data = strToU8(input);
  const hashBuffer = await crypto.subtle.digest('MD5', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** WebView clipper UI component factory. */
export interface WebViewClipperHandle {
  readonly element: HTMLElement;
  readonly onClip: (callback: (clip: RawClip) => void) => void;
  loadUrl(url: string): Promise<void>;
  destroy(): void;
}

export function createWebViewClipper(): WebViewClipperHandle {
  const container = document.createElement('div');
  container.className = 'webview-clipper';
  container.style.cssText = 'width:100%;height:100%;display:flex;flex-direction:column;';

  const toolbar = document.createElement('div');
  toolbar.style.cssText = 'padding:8px;background:#1e1e2e;border-bottom:1px solid #333;display:flex;gap:8px;align-items:center;';

  const urlInput = document.createElement('input');
  urlInput.type = 'url';
  urlInput.placeholder = 'Enter URL and press Enter...';
  urlInput.style.cssText = 'flex:1;padding:8px 12px;border:1px solid #444;border-radius:4px;background:#282828;color:#ebdbb2;font-size:14px;';

  const loadBtn = document.createElement('button');
  loadBtn.textContent = 'Load';
  loadBtn.style.cssText = 'padding:8px 16px;background:#7aa2f7;color:#1e1e2e;border:none;border-radius:4px;cursor:pointer;font-weight:600;';

  const clipBtn = document.createElement('button');
  clipBtn.textContent = 'Feed Displayed Page to RSVP';
  clipBtn.style.cssText = 'padding:8px 16px;background:#268bd2;color:#fdf6e3;border:none;border-radius:4px;cursor:pointer;font-weight:600;margin-left:auto;';

  toolbar.append(urlInput, loadBtn, clipBtn);

  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'flex:1;border:none;background:white;';
  iframe.sandbox = 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox';

  container.append(toolbar, iframe);

  let clipCallback: ((clip: RawClip) => void) | null = null;

  urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadUrl(urlInput.value);
  });
  loadBtn.addEventListener('click', () => loadUrl(urlInput.value));

  clipBtn.addEventListener('click', () => {
    const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
    if (doc) {
      const clip = clipFromWebView(doc, iframe.src);
      clipCallback?.(clip);
    }
    // Cross-origin iframe can't be accessed — fallback: message from page
  });

  async function loadUrl(url: string): Promise<void> {
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      url = 'https://' + url;
    }
    iframe.src = url;
    urlInput.value = url;
  }

  return {
    element: container,
    onClip: (cb) => { clipCallback = cb; },
    loadUrl,
    destroy: () => container.remove(),
  };
}

type WebClipChapter = {
  readonly id: string;
  readonly title: string;
  readonly paragraphs: readonly { readonly text: string; readonly locator: SourceLocator }[];
  readonly locator: SourceLocator;
};