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

  const port = process.env.TEST_PORT || '5174';
  const url = `http://localhost:${port}/`;

  const viewports = [
    { name: 'iPhone 12/13/14 (Portrait)', width: 390, height: 844, landscape: false },
    { name: 'Standard Android (Portrait)', width: 360, height: 800, landscape: false },
    { name: 'iPhone Landscape', width: 844, height: 390, landscape: true },
    { name: 'Android Landscape', width: 640, height: 360, landscape: true },
  ];

  try {
    for (const vp of viewports) {
      console.log(`\n========================================`);
      console.log(`Testing Mobile Viewport: ${vp.name} (${vp.width}x${vp.height})`);
      console.log(`========================================`);

      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        isMobile: true,
        hasTouch: true,
      });
      const page = await context.newPage();
      await page.goto(url, { timeout: 30000 });

      await page.waitForFunction(() => {
        const hub = document.querySelector('.rsvp-hub-view.is-active');
        const empty = document.querySelector('.rsvp-hub-empty-state');
        return Boolean(hub && empty && window.getComputedStyle(hub).display !== 'none');
      }, { timeout: 15000 });

      const startupDashboard = await page.evaluate(() => {
        const hub = document.querySelector('.rsvp-hub-view');
        return {
          display: hub ? window.getComputedStyle(hub).display : 'none',
          active: hub ? hub.classList.contains('is-active') : false,
          hasVisualFlow: /visual flow/i.test(document.body.textContent || ''),
          bookCards: document.querySelectorAll('.rsvp-hub-book-card').length,
          hasContinueBtn: document.querySelector('.rsvp-hub-continue-btn') !== null,
          hubScroll: hub ? hub.scrollWidth : 0,
          docScroll: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        };
      });
      if (startupDashboard.display === 'none' || !startupDashboard.active) {
        throw new Error(`Expected Dashboard on initial load for ${vp.name}, got ${JSON.stringify(startupDashboard)}`);
      }
      if (startupDashboard.hasVisualFlow) {
        throw new Error(`Unexpected Visual Flow content on Dashboard for ${vp.name}`);
      }
      if (startupDashboard.bookCards !== 0 || startupDashboard.hasContinueBtn) {
        throw new Error(`Expected empty library and no Continue Reading CTA on startup for ${vp.name}`);
      }
      if (
        startupDashboard.hubScroll > startupDashboard.innerWidth ||
        startupDashboard.docScroll > startupDashboard.innerWidth
      ) {
        throw new Error(`Initial Dashboard overflow on ${vp.name}: ${JSON.stringify(startupDashboard)}`);
      }

      await page.setInputFiles('.rsvp-hub-file-input', {
        name: 'mobile-fixture.txt',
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

      // 1. Assert no horizontal window scrolling
      const docOverflow = await page.evaluate(() => {
        return {
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        };
      });
      console.log(`Document scrollWidth: ${docOverflow.scrollWidth}, innerWidth: ${docOverflow.innerWidth}`);
      if (docOverflow.scrollWidth > docOverflow.innerWidth) {
        throw new Error(
          `Document horizontal overflow detected on ${vp.name}: scrollWidth ${docOverflow.scrollWidth} > innerWidth ${docOverflow.innerWidth}`
        );
      }

      // 2. Assert .stage and .viewport-host do not overflow horizontally
      const stageOverflow = await page.evaluate(() => {
        const stage = document.querySelector('.stage');
        const vhost = document.querySelector('.viewport-host');
        if (!stage || !vhost) return { error: 'elements missing' };
        return {
          stageScroll: stage.scrollWidth,
          stageClient: stage.clientWidth,
          vhostScroll: vhost.scrollWidth,
          vhostClient: vhost.clientWidth,
        };
      });
      if (stageOverflow.error) throw new Error(stageOverflow.error);
      if (stageOverflow.stageScroll > stageOverflow.stageClient) {
        throw new Error(
          `.stage overflow: scrollWidth ${stageOverflow.stageScroll} > clientWidth ${stageOverflow.stageClient}`
        );
      }
      if (stageOverflow.vhostScroll > stageOverflow.vhostClient) {
        throw new Error(
          `.viewport-host overflow: scrollWidth ${stageOverflow.vhostScroll} > clientWidth ${stageOverflow.vhostClient}`
        );
      }
      console.log('Stage and Viewport Host bounds: OK (no horizontal overflow)');

      // 3. Assert pre and post cells do not overflow horizontally
      const cellOverflow = await page.evaluate(() => {
        const pre = document.querySelector('.rsvp-viewport__cell--pre');
        const post = document.querySelector('.rsvp-viewport__cell--post');
        return {
          preOk: pre ? pre.scrollWidth <= pre.clientWidth + 1 : true,
          postOk: post ? post.scrollWidth <= post.clientWidth + 1 : true,
        };
      });
      if (!cellOverflow.preOk || !cellOverflow.postOk) {
        throw new Error('Viewport cells overflowed clientWidth');
      }
      console.log('Pre/Post viewport cell bounds: OK');

      // 4. Transport: exactly prev, next, full-text; all inline in ONE row with the other controls
      const rowInfo = await page.evaluate(() => {
        const sel = ['.wpm-control-group', '.rsvp-chunk-btn', '.rsvp-mode-pill', '[data-action="prev-chunk"]', '[data-action="next-chunk"]', '[data-action="open-context"]'];
        const rects = sel.map((q) => {
          const el = document.querySelector(q);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { q, top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height };
        });
        return {
          rects,
          slider: !!document.querySelector('.wpm-slider'),
          play: !!document.querySelector('.rsvp-transport-play'),
          extra: document.querySelectorAll('.rsvp-transport-btn').length,
          innerWidth: window.innerWidth,
        };
      });
      if (rowInfo.slider) throw new Error('WPM slider should be removed');
      if (rowInfo.play) throw new Error('Play transport button should be removed');
      if (rowInfo.extra !== 3) throw new Error('Expected 3 transport buttons, got ' + rowInfo.extra);
      for (const r of rowInfo.rects) {
        if (!r) throw new Error('A control is missing from the bar');
        if (r.right > rowInfo.innerWidth + 0.5 || r.left < -0.5) {
          throw new Error('Control ' + r.q + ' overflows viewport horizontally: ' + r.left + '..' + r.right);
        }
        const minH = vp.landscape ? 40 : 44;
        if (r.h < minH) throw new Error('Control ' + r.q + ' shorter than ' + minH + 'px: ' + r.h);
      }
      const byQ = Object.fromEntries(rowInfo.rects.map((r) => [r.q, r]));
      const prev = byQ['[data-action="prev-chunk"]'];
      const ctx = byQ['[data-action="open-context"]'];
      const next = byQ['[data-action="next-chunk"]'];
      if (Math.abs(prev.top - ctx.top) > 4 || Math.abs(ctx.top - next.top) > 4) {
        throw new Error('prev / full-text / next are not on one row');
      }
      if (!(prev.right <= ctx.left + 1 && ctx.right <= next.left + 1)) {
        throw new Error('Full-text button must sit between the prev and next arrows');
      }
      if (vp.landscape) {
        const allTops = rowInfo.rects.map((r) => r.top);
        if (Math.max(...allTops) - Math.min(...allTops) > 6) {
          throw new Error('Landscape controls are not on a single inline row: ' + allTops.join(','));
        }
        console.log('Landscape single-row bar: OK');
      } else {
        const settingsTops = ['.wpm-control-group', '.rsvp-chunk-btn', '.rsvp-mode-pill'].map((q) => byQ[q].top);
        if (Math.max(...settingsTops) - Math.min(...settingsTops) > 4) {
          throw new Error('Settings controls are not on a single inline row: ' + settingsTops.join(','));
        }
        if (!(settingsTops[0] < prev.top)) {
          throw new Error('Settings row must be above the arrows row');
        }
        if (ctx.w < prev.w) throw new Error('Full-text button should be at least as wide as an arrow');
        console.log('Two-row bar (settings above, arrows around full-text): OK');
      }

      // 5b. Cue is square, hamburger is sized properly, word font is white, progress bar spans full width, and cue does not overlap text
      const looks = await page.evaluate(() => {
        const cue = document.querySelector('.rsvp-pause-cue');
        const below = document.querySelector('.rsvp-context-lines--below');
        const grid = document.querySelector('.rsvp-viewport__grid');
        const track = document.querySelector('.progress-track');
        const menu = document.querySelector('.rsvp-menu-btn').getBoundingClientRect();
        const host = document.querySelector('.viewport-host');
        const cueRect = cue ? cue.getBoundingClientRect() : null;
        const belowRect = below ? below.getBoundingClientRect() : null;
        const gridRect = grid ? grid.getBoundingClientRect() : null;
        return {
          cueRadius: cue ? getComputedStyle(cue).borderTopLeftRadius : null,
          menuW: menu.width,
          menuH: menu.height,
          hostColor: getComputedStyle(host).color,
          trackW: track ? track.getBoundingClientRect().width : 0,
          innerW: window.innerWidth,
          cueTop: cueRect ? cueRect.top : null,
          belowBottom: belowRect ? belowRect.bottom : null,
          gridBottom: gridRect ? gridRect.bottom : null,
        };
      });
      console.log('Look checks:', looks);
      if (looks.cueRadius !== '0px') throw new Error('Pause cue must be square, radius=' + looks.cueRadius);
      const minMenu = vp.landscape ? 44 : 56;
      if (looks.menuW < minMenu || looks.menuH < minMenu) throw new Error('Hamburger button too small: ' + looks.menuW + 'x' + looks.menuH);
      if (looks.hostColor !== 'rgb(255, 255, 255)') throw new Error('RSVP text should be white, got ' + looks.hostColor);
      if (looks.trackW < looks.innerW - 2) throw new Error('Progress track should span full width: ' + looks.trackW + ' < ' + looks.innerW);
      if (looks.cueTop !== null && looks.gridBottom !== null && looks.cueTop < looks.gridBottom) {
        throw new Error('Pause cue overlaps RSVP text: cueTop=' + looks.cueTop + ' < gridBottom=' + looks.gridBottom);
      }
      if (looks.cueTop !== null && looks.belowBottom !== null && looks.cueTop < looks.belowBottom) {
        throw new Error('Pause cue overlaps context lines: cueTop=' + looks.cueTop + ' < belowBottom=' + looks.belowBottom);
      }

      // 6. Assert .rsvp-pause-cue exists and is visible when paused
      const initialCue = await page.evaluate(() => {
        const cue = document.querySelector('.rsvp-pause-cue');
        if (!cue) return { exists: false, display: 'none' };
        return {
          exists: true,
          display: window.getComputedStyle(cue).display,
        };
      });
      if (!initialCue.exists) throw new Error('.rsvp-pause-cue element not found');
      if (initialCue.display === 'none') {
        throw new Error('.rsvp-pause-cue is expected to be visible when paused');
      }
      console.log('Pause cue visible when paused: OK');

      // 7. Tap Play transport button: assert body.is-reading becomes true and play button changes to pause
      await page.keyboard.press('Space');
      await page.waitForTimeout(300);

      const playingState = await page.evaluate(() => {
        const isReading = document.body.classList.contains('is-reading');
                const cue = document.querySelector('.rsvp-pause-cue');
        const cueDisplay = cue ? window.getComputedStyle(cue).display : 'none';
        return { isReading, cueDisplay };
      });
      console.log('Playing state:', playingState);
      if (!playingState.isReading) {
        throw new Error('Expected body.is-reading to be true after clicking play button');
      }
      if (playingState.cueDisplay !== 'none') {
        throw new Error(`.rsvp-pause-cue expected to be hidden when playing, got display: ${playingState.cueDisplay}`);
      }

      // 7b. While reading, everything except the word is hidden
      await page.waitForTimeout(400);
      const hidden = await page.evaluate(() => {
        const op = (q) => { const e = document.querySelector(q); return e ? parseFloat(getComputedStyle(e).opacity) : 0; };
        return { top: op('.top-bar'), controls: op('.controls-wrapper'), above: op('.rsvp-context-lines--above'), below: op('.rsvp-context-lines--below') };
      });
      console.log('Opacity while reading:', hidden);
      for (const [k, v] of Object.entries(hidden)) {
        if (v > 0.01) throw new Error('Element ' + k + ' should be hidden while reading, opacity=' + v);
      }

      // 8. Advance frames and sample pivot cell center x + fontSize across 10 samples
      const xs = [];
      const fontSizes = [];
      for (let i = 0; i < 10; i++) {
        const sample = await page.evaluate(() => {
          const el = document.querySelector('.rsvp-viewport__cell--pivot');
          const grid = document.querySelector('.rsvp-viewport__grid');
          if (!el || !grid) return null;
          const r = el.getBoundingClientRect();
          return {
            x: r.left + r.width / 2,
            fs: parseFloat(getComputedStyle(grid).fontSize),
          };
        });
        if (sample !== null) {
          xs.push(sample.x);
          fontSizes.push(sample.fs);
        }
        await page.waitForTimeout(200);
      }
      console.log('Pivot x samples:', xs.map((v) => v.toFixed(2)));
      console.log('Font size samples:', fontSizes.map((v) => v.toFixed(1)));
      const variance = Math.max(...xs) - Math.min(...xs);
      const fontVariance = Math.max(...fontSizes) - Math.min(...fontSizes);
      console.log(`Pivot variance: ${variance.toFixed(4)}px, font variance: ${fontVariance.toFixed(2)}px`);
      if (variance > 0.05) {
        throw new Error(`Mobile ORP Jitter detected on ${vp.name}! Variance was ${variance}px (limit: 0.05px)`);
      }
      if (fontVariance > 0.01) {
        throw new Error(`Font size jumped across frames on ${vp.name}! Variance was ${fontVariance}px`);
      }

      // 9. Tap Pause transport button: assert playback pauses
      await page.keyboard.press('Space');
      await page.waitForTimeout(300);
      const pausedState = await page.evaluate(() => {
        const isReading = document.body.classList.contains('is-reading');
                const cue = document.querySelector('.rsvp-pause-cue');
        const cueDisplay = cue ? window.getComputedStyle(cue).display : 'none';
        return { isReading, cueDisplay };
      });
      console.log('Paused state:', pausedState);
      if (pausedState.isReading) {
        throw new Error('Expected playback to pause after clicking pause button');
      }
      if (pausedState.cueDisplay === 'none') {
        throw new Error('.rsvp-pause-cue expected to be visible after pausing');
      }

      // 10. Test Chunk picker: tap .rsvp-chunk-btn, select 4 words, verify label updates to "4 WORDS ▼"
      await page.click('.rsvp-chunk-btn');
      await page.waitForTimeout(150);
      const chunkMenuOpen = await page.evaluate(() => {
        const menu = document.querySelector('.rsvp-chunk-menu');
        return menu ? window.getComputedStyle(menu).display !== 'none' : false;
      });
      if (!chunkMenuOpen) throw new Error('Chunk menu did not open when .rsvp-chunk-btn was clicked');

      await page.click('.rsvp-chunk-item[data-words="4"]');
      await page.waitForTimeout(150);
      const updatedChunkLabel = await page.evaluate(() => {
        return document.querySelector('.rsvp-chunk-btn')?.textContent?.trim();
      });
      console.log('Updated chunk button label:', updatedChunkLabel);
      if (updatedChunkLabel !== '4 WORDS ▼') {
        throw new Error(`Expected chunk button label '4 WORDS ▼', got '${updatedChunkLabel}'`);
      }

      // 11. Open Sidebar (tap hamburger): assert .rsvp-sidebar computed width equals innerWidth (100vw) with no overflow
      await page.click('.rsvp-menu-btn');
      await page.waitForTimeout(300);
      const sidebarMetrics = await page.evaluate(() => {
        const sb = document.querySelector('.rsvp-sidebar');
        if (!sb) return null;
        const rect = sb.getBoundingClientRect();
        return {
          isOpen: sb.classList.contains('is-open'),
          width: Math.round(rect.width),
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
        };
      });
      if (!sidebarMetrics || !sidebarMetrics.isOpen) {
        throw new Error('Sidebar was not open after tapping .rsvp-menu-btn');
      }
      console.log(`Sidebar open width: ${sidebarMetrics.width}px (innerWidth: ${sidebarMetrics.innerWidth}px)`);
      if (vp.width <= 640 && Math.abs(sidebarMetrics.width - sidebarMetrics.innerWidth) > 2) {
        throw new Error(
          `Sidebar width (${sidebarMetrics.width}px) did not expand to full innerWidth (${sidebarMetrics.innerWidth}px)`
        );
      }
      if (sidebarMetrics.scrollWidth > sidebarMetrics.innerWidth) {
        throw new Error(
          `Sidebar caused horizontal window overflow: scrollWidth ${sidebarMetrics.scrollWidth} > innerWidth ${sidebarMetrics.innerWidth}`
        );
      }

      // Close sidebar
      await page.click('.rsvp-sidebar-close');
      await page.waitForTimeout(300);
      const sidebarClosed = await page.evaluate(() => {
        const sb = document.querySelector('.rsvp-sidebar');
        return sb ? !sb.classList.contains('is-open') : true;
      });
      if (!sidebarClosed) throw new Error('Sidebar did not close after clicking .rsvp-sidebar-close');
      console.log('Sidebar full-width and close flow: OK');

      // 11b. Full Text touch selection & Highlight/Note controls
      await page.click('[data-action="open-context"]');
      await page.waitForTimeout(250);
      const ctxTouch = await page.evaluate(() => {
        const scroll = document.querySelector('.rsvp-context-scroll');
        const hlBtn = document.querySelector('.rsvp-context-highlight-btn');
        const noteBtn = document.querySelector('.rsvp-context-note-btn');
        if (!scroll || !hlBtn || !noteBtn) return { error: 'Missing context touch controls' };
        const cs = getComputedStyle(scroll);
        return {
          userSelect: cs.userSelect || cs.webkitUserSelect,
          touchAction: cs.touchAction,
          hlH: hlBtn.getBoundingClientRect().height,
          noteH: noteBtn.getBoundingClientRect().height,
          docScroll: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
        };
      });
      if (ctxTouch.error) throw new Error(ctxTouch.error);
      if (ctxTouch.userSelect !== 'text') throw new Error('Expected user-select: text on .rsvp-context-scroll, got ' + ctxTouch.userSelect);
      if (ctxTouch.touchAction !== 'pan-y') throw new Error('Expected touch-action: pan-y on .rsvp-context-scroll, got ' + ctxTouch.touchAction);
      if (ctxTouch.hlH < 40 || ctxTouch.noteH < 40) throw new Error('Context Highlight/Note buttons shorter than 40px');
      if (ctxTouch.docScroll > ctxTouch.innerW) throw new Error('Context header caused horizontal overflow');

      // Simulate text selection via selectionchange and check toolbar swatch size >= 36px
      await page.evaluate(() => {
        const word = document.querySelector('.rsvp-context-word');
        if (!word) throw new Error('No word span found');
        const range = document.createRange();
        range.selectNodeContents(word);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
      });
      await page.waitForTimeout(100);
      const toolbarMetrics = await page.evaluate(() => {
        const tb = document.querySelector('.rsvp-selection-toolbar');
        const swatch = document.querySelector('.rsvp-color-btn');
        if (!tb || !swatch) return null;
        const sr = swatch.getBoundingClientRect();
        return {
          display: getComputedStyle(tb).display,
          swatchW: sr.width,
          swatchH: sr.height,
        };
      });
      if (!toolbarMetrics || toolbarMetrics.display === 'none') {
        throw new Error('Selection toolbar did not appear on selectionchange');
      }
      if (toolbarMetrics.swatchW < 36 || toolbarMetrics.swatchH < 36) {
        throw new Error(`Touch color swatch too small: ${toolbarMetrics.swatchW}x${toolbarMetrics.swatchH}`);
      }

      // Tap yellow highlight swatch and verify highlight persists
      await page.click('.rsvp-color-yellow');
      await page.waitForTimeout(250);
      const hlCount = await page.evaluate(() => document.querySelectorAll('.rsvp-context-word.rsvp-highlight').length);
      if (hlCount < 1) throw new Error('Expected highlighted word span after tapping yellow swatch');
      await page.click('.rsvp-context-close');
      await page.waitForTimeout(200);
      console.log('Full Text touch selection & highlight controls: OK');

      // 12. Open Dashboard via Escape: assert .rsvp-hub-view displays with scrollWidth <= innerWidth
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const hubMetrics = await page.evaluate(() => {
        const hub = document.querySelector('.rsvp-hub-view');
        if (!hub) return null;
        return {
          display: window.getComputedStyle(hub).display,
          hubScroll: hub.scrollWidth,
          hubClient: hub.clientWidth,
          docScroll: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        };
      });
      if (!hubMetrics || hubMetrics.display === 'none') {
        throw new Error('Hub view was not active after opening Dashboard');
      }
      console.log(`Hub metrics: scrollWidth=${hubMetrics.hubScroll}, clientWidth=${hubMetrics.hubClient}, innerWidth=${hubMetrics.innerWidth}`);
      if (hubMetrics.hubScroll > hubMetrics.innerWidth) {
        throw new Error(
          `Hub view has horizontal overflow on ${vp.name}: scrollWidth ${hubMetrics.hubScroll} > innerWidth ${hubMetrics.innerWidth}`
        );
      }
      if (hubMetrics.docScroll > hubMetrics.innerWidth) {
        throw new Error(
          `Document horizontal overflow when Hub active on ${vp.name}: docScroll ${hubMetrics.docScroll} > innerWidth ${hubMetrics.innerWidth}`
        );
      }

      // Return to reader
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const backInReader = await page.evaluate(() => {
        const hub = document.querySelector('.rsvp-hub-view');
        return !hub || window.getComputedStyle(hub).display === 'none';
      });
      if (!backInReader) throw new Error('Failed to return to reader from Hub view');
      console.log('Dashboard Hub zero-overflow and toggle flow: OK');

      await context.close();
      console.log(`All checks passed for ${vp.name}!`);
    }

    await browser.close();
    console.log('\n======================================================');
    console.log('ALL PLAYWRIGHT MOBILE RESPONSIVE TESTS PASSED SUCCESSFULLY');
    console.log('======================================================\n');
    process.exit(0);
  } catch (err) {
    console.error('\nPLAYWRIGHT MOBILE TEST FAILED:\n', err);
    await browser.close().catch(() => {});
    process.exit(1);
  }
})();
