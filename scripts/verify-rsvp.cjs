// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

function resolveChromiumExecutablePath() {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  try {
    const bundled = chromium.executablePath();
    if (bundled && fs.existsSync(bundled)) {
      return undefined;
    }
  } catch {
    // Fall back to system binaries on PATH
  }
  const pathEntries = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const bin of ['chromium', 'chromium-browser', 'google-chrome', 'helium']) {
    for (const dir of pathEntries) {
      const candidate = path.join(dir, bin);
      try {
        if (fs.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch {
        // ignore missing candidate
      }
    }
  }
  return undefined;
}

const FIXTURE_TEXT = [
  'Mountain weather shifts rapidly across high ridges, demanding careful preparation from every traveler on the trail. Cold gusts sweep past granite ledges while clear morning light illuminates distant valleys below.',
  'Navigators check topographic contours, compass bearings, and barometer trends before descending into timberline meadows. Steady pacing preserves endurance over steep switchbacks and uneven scree slopes throughout the afternoon.',
  'Near alpine lakes, clear streams wind through mossy boulders and dwarf willows toward the canyon floor. Campers pitch shelter behind windbreak boulders, boil water for warm broth, and organize packs for an early dawn ascent.',
  'Before midnight, quiet constellations stretch across the dark horizon above the silent peaks. Rested hikers wake before sunrise, pack dry gear efficiently, and follow cairns along the western ridge toward the pass.',
  'By midday, sunlit clouds drift eastward over pine forests and winding riverbeds far beneath the summit crest. Every mile covered along the granite spine reinforces steady focus, balanced rhythm, and calm observation.',
].join('\n\n');

(async () => {
  const executablePath = resolveChromiumExecutablePath();

  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox'],
    timeout: 30000,
    ...(executablePath ? { executablePath } : {}),
  });
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await page.goto('http://localhost:5173/', { timeout: 30000 });

  await page.waitForFunction(() => {
    const hub = document.querySelector('.rsvp-hub-view.is-active');
    const empty = document.querySelector('.rsvp-hub-empty-state');
    return Boolean(hub && empty && window.getComputedStyle(hub).display !== 'none');
  }, { timeout: 15000 });

  const initialDashboard = await page.evaluate(() => {
    const hub = document.querySelector('.rsvp-hub-view');
    const topBar = document.querySelector('.top-bar');
    const stage = document.querySelector('.stage');
    const controls = document.querySelector('.controls-wrapper');
    return {
      hubDisplay: hub ? window.getComputedStyle(hub).display : 'none',
      hubActive: hub ? hub.classList.contains('is-active') : false,
      topBarDisplay: topBar ? window.getComputedStyle(topBar).display : 'missing',
      stageDisplay: stage ? window.getComputedStyle(stage).display : 'missing',
      controlsDisplay: controls ? window.getComputedStyle(controls).display : 'missing',
      hasVisualFlow: /visual flow/i.test(document.body.textContent || ''),
      bookCards: document.querySelectorAll('.rsvp-hub-book-card').length,
      hasContinueBtn: document.querySelector('.rsvp-hub-continue-btn') !== null,
    };
  });
  console.log('Initial Dashboard state:', initialDashboard);
  if (initialDashboard.hubDisplay === 'none' || !initialDashboard.hubActive) {
    throw new Error(`Expected app to open on Dashboard, got ${JSON.stringify(initialDashboard)}`);
  }
  if (
    initialDashboard.topBarDisplay !== 'none' ||
    initialDashboard.stageDisplay !== 'none' ||
    initialDashboard.controlsDisplay !== 'none'
  ) {
    throw new Error(`Expected reader UI hidden on initial Dashboard, got ${JSON.stringify(initialDashboard)}`);
  }
  if (initialDashboard.hasVisualFlow) {
    throw new Error('Unexpected Visual Flow sample text found on initial Dashboard');
  }
  if (initialDashboard.bookCards !== 0 || initialDashboard.hasContinueBtn) {
    throw new Error(`Expected empty library and no Continue Reading CTA on startup, got ${JSON.stringify(initialDashboard)}`);
  }

  // Space and Escape on empty Dashboard must neither start reading nor leave Dashboard
  await page.keyboard.press('Space');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  const afterEmptyKeys = await page.evaluate(() => ({
    reading: document.body.classList.contains('is-reading'),
    hubActive: document.querySelector('.rsvp-hub-view')?.classList.contains('is-active') ?? false,
  }));
  if (afterEmptyKeys.reading || !afterEmptyKeys.hubActive) {
    throw new Error(`Expected empty Dashboard to ignore Space/Escape reader transitions, got ${JSON.stringify(afterEmptyKeys)}`);
  }

  // Import a plain-text fixture from Dashboard to enter the reader
  await page.setInputFiles('.rsvp-hub-file-input', {
    name: 'e2e-fixture.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(FIXTURE_TEXT, 'utf8'),
  });
  await page.waitForFunction(() => {
    const hub = document.querySelector('.rsvp-hub-view');
    const pivot = document.querySelector('.rsvp-viewport__cell--pivot');
    return Boolean(
      hub &&
      !hub.classList.contains('is-active') &&
      window.getComputedStyle(hub).display === 'none' &&
      pivot &&
      pivot.textContent &&
      pivot.textContent.trim().length > 0
    );
  }, { timeout: 15000 });
  await page.waitForTimeout(200);

  const initiallyReading = await page.evaluate(() => document.body.classList.contains('is-reading'));
  console.log('Initially reading:', initiallyReading);
  if (initiallyReading) {
    throw new Error('Expected not reading initially');
  }

  await page.keyboard.press('Space');
  await page.waitForTimeout(300);

  const playing = await page.evaluate(() => document.body.classList.contains('is-reading'));
  console.log('After Space reading:', playing);
  if (!playing) {
    throw new Error('Expected reading after Space');
  }

  const xs = [];
  for (let i = 0; i < 10; i += 1) {
    const x = await page.evaluate(() => {
      const el = document.querySelector('.rsvp-viewport__cell--pivot');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return r.left + r.width / 2;
    });
    if (x !== null) xs.push(x);
    await page.waitForTimeout(200);
  }
  console.log('Pivot x samples:', xs.map(v => v.toFixed(2)));
  const variance = Math.max(...xs) - Math.min(...xs);
  console.log('Variance (max-min):', variance.toFixed(4));
  if (variance > 0.05) {
    throw new Error(`Jitter detected! Variance was ${variance}`);
  }

  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(100);
  const wpm = await page.evaluate(() => document.querySelector('.wpm-readout')?.textContent?.trim());
  console.log('After ArrowUp:', wpm);
  if (!wpm?.includes('310')) {
    throw new Error(`Expected 310 WPM after ArrowUp, got ${wpm}`);
  }

  // Pause to test pause view and verify Space pauses playback
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);
  const pausedAfterSpace = await page.evaluate(() => document.body.classList.contains('is-reading'));
  console.log('After second Space reading:', pausedAfterSpace);
  if (pausedAfterSpace) {
    throw new Error('Expected playback paused after second Space press');
  }

  await page.keyboard.press('V');
  await page.waitForTimeout(200);
  const fullPage = await page.evaluate(() => {
    const el = document.querySelector('.rsvp-pause-view');
    return el ? window.getComputedStyle(el).display : 'none';
  });
  console.log('Pause view display:', fullPage);
  if (fullPage === 'none') {
    throw new Error('Pause view was expected to be visible after pressing V');
  }

  await page.keyboard.press('V');
  await page.waitForTimeout(200);

  // Verify H (vim prev-chunk) does NOT open Hub
  await page.keyboard.press('H');
  await page.waitForTimeout(150);
  const hubAfterH = await page.evaluate(() => {
    const hub = document.querySelector('.rsvp-hub-view');
    if (!hub) return { display: 'none', active: false };
    return {
      display: window.getComputedStyle(hub).display,
      active: hub.classList.contains('is-active'),
    };
  });
  if (hubAfterH.display !== 'none' || hubAfterH.active) {
    throw new Error(`Expected H (prev-chunk) not to open Hub view, got ${JSON.stringify(hubAfterH)}`);
  }

  // Test Hub toggle (Escape) and return to reader view
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const hubOpenState = await page.evaluate(() => {
    const hub = document.querySelector('.rsvp-hub-view');
    if (!hub) return { display: 'none', active: false, bookCards: 0, hasContinueBtn: false };
    return {
      display: window.getComputedStyle(hub).display,
      active: hub.classList.contains('is-active'),
      bookCards: document.querySelectorAll('.rsvp-hub-book-card').length,
      hasContinueBtn: document.querySelector('.rsvp-hub-continue-btn') !== null,
    };
  });
  console.log('Hub state after Escape:', hubOpenState);
  if (hubOpenState.display === 'none' || !hubOpenState.active) {
    throw new Error('Expected Hub view to be visible after pressing Escape');
  }
  if (hubOpenState.bookCards !== 1 || !hubOpenState.hasContinueBtn) {
    throw new Error(`Expected 1 book card and Continue Reading CTA on Hub, got ${JSON.stringify(hubOpenState)}`);
  }

  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const hubClosedState = await page.evaluate(() => {
    const hub = document.querySelector('.rsvp-hub-view');
    if (!hub) return { display: 'none', active: false };
    return {
      display: window.getComputedStyle(hub).display,
      active: hub.classList.contains('is-active'),
    };
  });
  if (hubClosedState.display !== 'none' || hubClosedState.active) {
    throw new Error('Expected Hub view to close back to reader after second Escape press');
  }

  await browser.close({ timeout: 10000 });
  console.log('ALL PLAYWRIGHT JITTER & TOGGLE VERIFICATION CHECKS PASSED: Zero jitter and clean Space/pause/Hub toggles confirmed.');
  process.exit(0);
})();
