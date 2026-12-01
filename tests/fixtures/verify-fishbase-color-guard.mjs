import assert from 'node:assert/strict';

const {chromium} = await import(process.env.MX_PLAYWRIGHT_MODULE || 'playwright-core');
const base = process.env.MX_AUDIT_BASE || 'http://127.0.0.1:5173';
const browser = await chromium.launch({executablePath: process.env.CHROME_PATH});

try {
  for (const [layout, width, height] of [
    ['balanced', 337, 595], ['original', 390, 844], ['classic', 375, 812], ['oval', 440, 782],
  ]) {
    const page = await browser.newPage({viewport: {width, height}, isMobile: true, hasTouch: true});
    const params = new URLSearchParams({scene: 'settings', skin: 'fishbase', layout, width, height});
    await page.goto(base + '/tests/fixtures/layout-audit.html?' + params);
    await page.locator('#audit-stage[data-ready=true]').waitFor();
    const panel = page.locator('.mx-personal-settings:visible');
    await panel.locator('.mx-settings-solid').tap();
    const swatch = panel.locator('.mx-settings-colors button').nth(2);
    await swatch.tap();
    assert.equal(await swatch.getAttribute('aria-pressed'), 'true');
    await panel.locator('.mx-settings-appearance-options').evaluate(el => { el.scrollTop = el.scrollHeight; });

    const bounds = await panel.boundingBox();
    const color = await swatch.boundingBox();
    const bottom = bounds.y + bounds.height;
    const gap = bottom - color.y - color.height;
    assert.ok(gap >= 24, layout + ' color palette has only ' + gap + 'px below it');
    for (const x of [.18, .5, .82]) {
      await page.touchscreen.tap(bounds.x + bounds.width * x, bottom - 10);
      assert.ok(await panel.isVisible(), layout + ' closed on an inside tap');
      assert.equal(await swatch.getAttribute('aria-pressed'), 'true');
    }
    await page.touchscreen.tap(bounds.x + bounds.width / 2, bottom + 5);
    await panel.waitFor({state: 'hidden'});
    console.log(layout, width, height, 'gap', gap.toFixed(1) + 'px');
    await page.close();
  }
} finally {
  await browser.close();
}
