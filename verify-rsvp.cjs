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
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await page.goto('http://localhost:5173/', { timeout: 30000 });
  await page.waitForTimeout(800);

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

  // Test Hub toggle (H) and return to reader view
  await page.keyboard.press('H');
  await page.waitForTimeout(200);
  const hubActive = await page.evaluate(() => document.querySelector('.rsvp-hub-view') !== null);
  console.log('Hub active after H:', hubActive);
  if (!hubActive) {
    throw new Error('Expected Hub view to be open after pressing H');
  }
  await page.keyboard.press('H');
  await page.waitForTimeout(200);

  await browser.close({ timeout: 10000 });
  console.log('ALL PHASE 18 VERIFICATION CHECKS PASSED: Zero jitter and clean Space/pause/Hub toggles confirmed.');
  process.exit(0);
})();
