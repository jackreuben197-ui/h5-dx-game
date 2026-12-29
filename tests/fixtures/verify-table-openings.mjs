import assert from 'node:assert/strict';
import sharp from 'sharp';
const { chromium, devices } = await import(process.env.MX_PLAYWRIGHT_MODULE || 'playwright-core');
const openings = [
  { button: '播放鱿鱼开场', file: 'squid/SquidGame.webp', duration: 1100, width: 2048, pixels: 384 },
  { button: '播放暴击开场', file: 'critical/quanji.webp', duration: 1300, width: 480, pixels: 240 },
];
for (const clip of openings) {
  const meta = await sharp('src/assets/fishbase/effects/' + clip.file, { animated: true }).metadata();
  assert.ok(meta.hasAlpha && meta.pages > 1);
  if (clip.file.startsWith('squid')) {
    assert.deepEqual([meta.width, meta.pageHeight, meta.pages], [384, 132, 22]);
    assert.ok(meta.delay.every(ms => ms === 50));
  }
  assert.equal(meta.loop, 1);
  assert.equal(meta.delay.reduce((sum, ms) => sum + ms, 0), clip.duration);
}
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--mute-audio', '--enable-unsafe-swiftshader'] });
async function verifyCoveredSquid(page, play, image) {
  const starts = () => page.evaluate(() => window.specialEvents.filter(([k,,s]) => k === 1 && s === 1).length);
  const click = selector => page.locator(selector).first().evaluate(el => el.click());
  for (const [trigger, overlay] of [
    ['.mx-nav-button[data-action="report"]', '.mx-report-overlay'],
    ['.mx-nav-button[data-action="replay"]', '.mx-history-overlay'],
    ['.mx-seat:not(.mx-seat-mine) .mx-avatar-hit', '.mx-player-profile-overlay'],
  ]) {
    await play();
    await image.waitFor({ state: 'visible', timeout: 2500 });
    await click(trigger);
    const panel = page.locator(overlay + ':not([hidden])').first();
    await panel.waitFor({ state: 'visible', timeout: 2500 });
    await image.waitFor({ state: 'detached', timeout: 500 });
    const before = await starts();
    await play();
    await panel.evaluate(el => el.click());
    await panel.waitFor({ state: 'hidden', timeout: 1500 });
    assert.equal(await starts(), before, overlay + ' must consume the opening without decoding or replaying it');
    assert.equal(await image.count(), 0);
  }
  await play();
  await image.waitFor({ state: 'visible', timeout: 2500 });
  const before = await starts();
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await image.waitFor({ state: 'detached', timeout: 500 });
  await play();
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.equal(await starts(), before);
  assert.equal(await image.count(), 0);
}
try {
  for (const standalone of [true, false]) {
    const page = await browser.newPage({ ...devices['iPhone 13'], viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(flag => {
      Object.defineProperty(navigator, 'standalone', { value: flag });
      // Keep the audit toolbar out of the visible frame measurement on standalone.
      document.addEventListener('readystatechange', () => {
        const style = document.createElement('style');
        style.textContent = '#audit-controls,#audit-info{display:none!important}';
        document.head.append(style);
      }, { once: true });
      window.openingDraws = 0;
      window.specialEvents = [];
      window.addEventListener('dx:table-diagnostic', ({ detail }) => {
        if (detail.event === 'dx.special') window.specialEvents.push(detail.values);
      });
      const draw = WebGLRenderingContext.prototype.drawElements;
      WebGLRenderingContext.prototype.drawElements = function (...args) {
        if (this.canvas.classList.contains('mx-emoji-canvas')) window.openingDraws++;
        return draw.apply(this, args);
      };
    }, standalone);
    for (const clip of openings) for (const layout of ['balanced', 'classic', 'original', 'oval']) {
      const url = new URL('/tests/fixtures/layout-audit.html', process.env.MX_AUDIT_BASE || 'http://127.0.0.1:5183');
      url.search = new URLSearchParams({ skin: 'fishbase', layout, scene: 'squid-join', seats: 8, width: 390, height: 844 });
      await page.goto(url.href);
      await page.waitForSelector('#audit-stage[data-ready=true]');
      assert.equal(await page.locator('[data-reduced-rendering]').count(), Number(standalone));
      const join = page.locator('.mx-squid-join');
      assert.ok(await join.isVisible());
      assert.match(await join.evaluate(el => getComputedStyle(el).backgroundImage), /fishbase\/seats\/table_bg_jkp_pool/);
      const stand = page.locator('.mx-squid-stand');
      assert.ok(await stand.isVisible());
      assert.match(await stand.evaluate(el => getComputedStyle(el).backgroundImage), /fishbase\/effects\/table\/table_bg_stand_up/);
      assert.equal(await page.locator('.mx-critical-start[src], .mx-squid-start[src], .mx-opening-image').count(), 0);
      const play = () => page.getByText(clip.button, { exact: true }).evaluate(el => el.click());
      await play();
      if (standalone) {
        const image = page.locator('.mx-opening-image');
        await page.waitForSelector(`.mx-opening-image[src*="${clip.file}"]`, { timeout: 5000 });
        if (layout === 'balanced') {
          await play();
          assert.equal(await image.count(), 1);
        }
        await page.waitForFunction(width => document.querySelector('.mx-opening-image')?.naturalWidth === width, clip.pixels);
        const aligned = await image.evaluate((el, width) => {
          const layer = el.parentElement.getBoundingClientRect(), rect = el.getBoundingClientRect();
          const unit = Math.min(layer.width / 1242, layer.height / 2208);
          return Math.abs(rect.width - width * unit) < 1 &&
            Math.abs(rect.left + rect.width / 2 - layer.left - layer.width / 2) < 1 &&
            Math.abs(rect.top + rect.height / 2 - layer.top - layer.height / 2 + 144 * unit) < 1;
        }, clip.width);
        assert.ok(aligned, 'WebP must match Spine anchor and scale');
        await image.waitFor({ state: 'detached', timeout: 4000 });
        const events = await page.evaluate(() => window.specialEvents);
        const kind = clip.file.startsWith('squid') ? 1 : 4;
        const stages = events.filter(row => row[0] === kind && row[1] === 1).map(row => row[2]);
        assert.deepEqual(stages.slice(-5), [1, 2, 3, 4, 7]);
        if (layout === 'balanced') {
          if (kind === 1) {
            assert.deepEqual(stages, [1, 2, 3, 4, 7], 'overlapping triggers must reuse the running WebP');
            await verifyCoveredSquid(page, play, image);
          }
          await play();
          await image.waitFor({ state: 'visible' });
          const playing = await image.elementHandle();
          await page.locator('#audit-controls button').getByText('离桌', { exact: true }).evaluate(el => el.click());
          await page.waitForFunction(el => !el.isConnected && !el.onload && !el.onerror, playing, { timeout: 900 });
          // Removing src on a detached image can register a viewport listener.
          assert.ok((await playing.getAttribute('src'))?.includes(clip.file));
          await playing.dispose();
          assert.deepEqual(await page.evaluate(() => window.specialEvents.slice(-2).map(row => row[2])), [5, 7]);
        }
        assert.equal(await page.locator('canvas.mx-emoji-canvas').count(), 0);
        assert.equal(await page.evaluate(() => window.openingDraws), 0);
      } else {
        await page.waitForFunction(() => window.openingDraws > 0, null, { timeout: 8000 });
        await page.waitForFunction(() => window.specialEvents.some(row => row[1] === 2 && row[2] === 3));
        assert.equal(await page.locator('.mx-opening-image').count(), 0);
      }
      assert.deepEqual(errors, []);
      console.log(clip.button, layout, standalone ? 'standalone WebP' : 'normal Spine', 'OK');
    }
    await page.close();
  }
} finally {
  await browser.close();
}
