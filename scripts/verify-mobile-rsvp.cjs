const fs = require('node:fs');
const { chromium } = require('playwright');

(async () => {
  const defaultHelium = '/etc/profiles/per-user/sisyphus/bin/helium';
  const executablePath =
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
    (fs.existsSync(defaultHelium) ? defaultHelium : undefined);

  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox'],
    timeout: 30000,
    ...(executablePath ? { executablePath } : {}),
  });

  const port = process.env.TEST_PORT || '5174';
  const url = `http://localhost:${port}/`;

  const viewports = [
    { name: 'iPhone 12/13/14', width: 390, height: 844 },
    { name: 'Standard Android', width: 360, height: 800 },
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
      await page.waitForTimeout(800);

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

      // 4. Assert all 5 transport buttons exist with computed width >= 44 and height >= 44
      const transportButtons = await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('.rsvp-transport-btn'));
        return btns.map((b) => {
          const rect = b.getBoundingClientRect();
          return {
            action: b.getAttribute('data-action') || '',
            width: rect.width,
            height: rect.height,
          };
        });
      });
      console.log(`Found ${transportButtons.length} transport buttons`);
      if (transportButtons.length !== 5) {
        throw new Error(`Expected 5 transport buttons, got ${transportButtons.length}`);
      }
      for (const btn of transportButtons) {
        console.log(`  Button [${btn.action}]: ${btn.width.toFixed(1)}px x ${btn.height.toFixed(1)}px`);
        if (btn.width < 44 || btn.height < 44) {
          throw new Error(
            `Transport button [${btn.action}] hit target below 44px: ${btn.width}px x ${btn.height}px`
          );
        }
      }

      // 5. Assert WPM slider exists (min="50", max="1500", step="10")
      const sliderAttrs = await page.evaluate(() => {
        const slider = document.querySelector('.wpm-slider');
        if (!slider) return null;
        return {
          min: slider.getAttribute('min'),
          max: slider.getAttribute('max'),
          step: slider.getAttribute('step'),
        };
      });
      if (!sliderAttrs) throw new Error('WPM slider (.wpm-slider) not found');
      if (sliderAttrs.min !== '50' || sliderAttrs.max !== '1500' || sliderAttrs.step !== '10') {
        throw new Error(
          `WPM slider attributes invalid: min=${sliderAttrs.min}, max=${sliderAttrs.max}, step=${sliderAttrs.step}`
        );
      }
      console.log('WPM slider verified: min 50, max 1500, step 10');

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
      await page.click('.rsvp-transport-play');
      await page.waitForTimeout(300);

      const playingState = await page.evaluate(() => {
        const isReading = document.body.classList.contains('is-reading');
        const playBtn = document.querySelector('.rsvp-transport-play');
        const ariaLabel = playBtn ? playBtn.getAttribute('aria-label') : null;
        const cue = document.querySelector('.rsvp-pause-cue');
        const cueDisplay = cue ? window.getComputedStyle(cue).display : 'none';
        return { isReading, ariaLabel, cueDisplay };
      });
      console.log('Playing state:', playingState);
      if (!playingState.isReading) {
        throw new Error('Expected body.is-reading to be true after clicking play button');
      }
      if (playingState.ariaLabel !== 'Pause') {
        throw new Error(`Expected play button aria-label to be 'Pause', got '${playingState.ariaLabel}'`);
      }
      if (playingState.cueDisplay !== 'none') {
        throw new Error(`.rsvp-pause-cue expected to be hidden when playing, got display: ${playingState.cueDisplay}`);
      }

      // 8. Advance frames and sample pivot cell center x across 10 samples (assert variance <= 0.05px)
      const xs = [];
      for (let i = 0; i < 10; i++) {
        const x = await page.evaluate(() => {
          const el = document.querySelector('.rsvp-viewport__cell--pivot');
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return r.left + r.width / 2;
        });
        if (x !== null) xs.push(x);
        await page.waitForTimeout(200);
      }
      console.log('Pivot x samples:', xs.map((v) => v.toFixed(2)));
      const variance = Math.max(...xs) - Math.min(...xs);
      console.log(`Pivot variance: ${variance.toFixed(4)}px`);
      if (variance > 0.05) {
        throw new Error(`Mobile ORP Jitter detected on ${vp.name}! Variance was ${variance}px (limit: 0.05px)`);
      }

      // 9. Tap Pause transport button: assert playback pauses
      await page.click('.rsvp-transport-play');
      await page.waitForTimeout(300);
      const pausedState = await page.evaluate(() => {
        const isReading = document.body.classList.contains('is-reading');
        const playBtn = document.querySelector('.rsvp-transport-play');
        const ariaLabel = playBtn ? playBtn.getAttribute('aria-label') : null;
        const cue = document.querySelector('.rsvp-pause-cue');
        const cueDisplay = cue ? window.getComputedStyle(cue).display : 'none';
        return { isReading, ariaLabel, cueDisplay };
      });
      console.log('Paused state:', pausedState);
      if (pausedState.isReading) {
        throw new Error('Expected playback to pause after clicking pause button');
      }
      if (pausedState.ariaLabel !== 'Play') {
        throw new Error(`Expected button aria-label to be 'Play' when paused, got '${pausedState.ariaLabel}'`);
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
      if (Math.abs(sidebarMetrics.width - sidebarMetrics.innerWidth) > 2) {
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

      // 12. Open Dashboard: assert .rsvp-hub-view displays with scrollWidth <= innerWidth
      await page.keyboard.press('H');
      await page.waitForTimeout(100);
      let hubVisible = await page.evaluate(() => {
        const hub = document.querySelector('.rsvp-hub-view');
        return hub && window.getComputedStyle(hub).display !== 'none';
      });
      if (!hubVisible) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
      }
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
