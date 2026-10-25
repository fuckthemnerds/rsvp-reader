/**
 * Browser extension (Manifest V3) for web clipping — Route 1.
 *
 * Clips `document.body.innerHTML` from the active tab and sends it to the
 * app via `chrome.runtime.sendMessage` (if app is installed) or downloads
 * a JSON file for manual import.
 *
 * Files in this module:
 * - manifest.json
 * - background.js
 * - content.js
 * - popup.html / popup.js
 */

const MANIFEST_V3 = {
  manifest_version: 3,
  name: 'RSVP Reader Clipper',
  version: '1.0.0',
  description: 'Clip displayed web pages to RSVP Reader',
  permissions: ['activeTab', 'scripting', 'downloads', 'runtime'],
  host_permissions: ['<all_urls>'],
  background: {
    service_worker: 'background.js',
  },
  action: {
    default_popup: 'popup.html',
    default_title: 'Clip to RSVP Reader',
  },
  content_scripts: [
    {
      matches: ['<all_urls>'],
      js: ['content.js'],
      run_at: 'document_idle',
    },
  ],
  web_accessible_resources: [
    {
      resources: ['clip.html'],
      matches: ['<all_urls>'],
    },
  ],
};

/** Background service worker */
const BACKGROUND_JS = `/**
 * Background script for RSVP Reader Clipper.
 * Handles clip requests from popup and content script.
 */

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'CLIP_PAGE') {
    clipActiveTab()
      .then((clip) => sendResponse({ ok: true, clip }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true; // async response
  }
});

async function clipActiveTab(): Promise<RawClip> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab.id) throw new Error('No active tab');

  // Inject content script to get live DOM
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: getPageClip,
  });

  return {
    html: result.html,
    url: tab.url ?? '',
    timestamp: Date.now(),
    route: 'extension',
  };
}

function getPageClip(): RawClip {
  return {
    html: document.body?.innerHTML ?? '',
    url: window.location.href,
    timestamp: Date.now(),
    route: 'extension',
  };
}

type RawClip = {
  html: string;
  url: string;
  timestamp: number;
  route: 'extension' | 'webview' | 'android-share' | 'rust-http';
};
`;

/** Content script — runs in page context */
const CONTENT_JS = `/**
 * Content script for RSVP Reader Clipper.
 * Provides getPageClip() callable from background.
 */

// Exposed via chrome.scripting.executeScript
// No persistent listeners needed.
`;

/** Popup HTML */
const POPUP_HTML = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>RSVP Reader Clipper</title>
  <style>
    body { width: 280px; padding: 16px; font-family: system-ui, sans-serif; }
    h1 { font-size: 1rem; margin: 0 0 12px; }
    button { width: 100%; padding: 10px; font-size: 0.9rem; cursor: pointer; }
    .status { margin-top: 12px; font-size: 0.8rem; color: #666; }
    .success { color: #22c55e; }
    .error { color: #ef4444; }
  </style>
</head>
<body>
  <h1>RSVP Reader Clipper</h1>
  <button id="clipBtn">Clip This Page</button>
  <div id="status" class="status"></div>
  <script src="popup.js"></script>
</body>
</html>
`;

/** Popup JS */
const POPUP_JS = `/**
 * Popup script for RSVP Reader Clipper.
 */

document.getElementById('clipBtn').addEventListener('click', async () => {
  const status = document.getElementById('status');
  status.textContent = 'Clipping...';
  status.className = 'status';

  try {
    const response = await chrome.runtime.sendMessage({ type: 'CLIP_PAGE' });
    if (response.ok) {
      // Download as JSON for manual import
      const blob = new Blob([JSON.stringify(response.clip, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'rsvp-clip-' + Date.now() + '.json';
      a.click();
      URL.revokeObjectURL(url);
      status.textContent = 'Clipped! Saved to Downloads.';
      status.className = 'status success';
    } else {
      status.textContent = 'Failed: ' + response.error;
      status.className = 'status error';
    }
  } catch (err) {
    status.textContent = 'Error: ' + err.message;
    status.className = 'status error';
  }
});
`;

export const BROWSER_EXTENSION_FILES = {
  'manifest.json': JSON.stringify(MANIFEST_V3, null, 2),
  'background.js': BACKGROUND_JS,
  'content.js': CONTENT_JS,
  'popup.html': POPUP_HTML,
  'popup.js': POPUP_JS,
};

export function getBrowserExtensionFiles(): Record<string, string> {
  return BROWSER_EXTENSION_FILES;
}
