const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({
    executablePath: '/etc/profiles/per-user/sisyphus/bin/helium',
    headless: true,
    args: ['--no-sandbox'],
    timeout: 30000
  });
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await page.goto('http://localhost:5173/', { timeout: 30000 });
  await page.waitForTimeout(800);

  const paused = await page.evaluate(() => {
    const btn = document.querySelector('.play-toggle');
    return btn ? btn.textContent?.trim() : null;
  });
  console.log('Initial button:', paused);
  if (!paused?.includes('Play')) {
    throw new Error(`Expected Play button initially, got ${paused}`);
  }

  await page.keyboard.press('Space');
  await page.waitForTimeout(300);

  const playing = await page.evaluate(() => {
    const btn = document.querySelector('.play-toggle');
    return btn ? btn.textContent?.trim() : null;
  });
  console.log('After Space:', playing);
  if (!playing?.includes('Pause')) {
    throw new Error(`Expected Pause button after playing, got ${playing}`);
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
  if (variance > 0.0001) {
    throw new Error(`Jitter detected! Variance was ${variance}`);
  }

  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(100);
  const wpm = await page.evaluate(() => document.querySelector('.wpm-readout')?.textContent?.trim());
  console.log('After ArrowUp:', wpm);
  if (!wpm?.includes('310')) {
    throw new Error(`Expected 310 WPM after ArrowUp, got ${wpm}`);
  }

  await page.keyboard.press('H');
  await page.waitForTimeout(100);

  // Pause to test pause view
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);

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

  await browser.close({ timeout: 10000 });
  console.log('ALL PHASE 3 VERIFICATION CHECKS PASSED: Zero jitter and clean pause view toggle confirmed.');
  process.exit(0);
})();
