import assert from 'node:assert/strict';

const { chromium } = await import(process.env.MX_PLAYWRIGHT_MODULE || 'playwright-core');
const base = process.env.MX_AUDIT_BASE || 'http://127.0.0.1:5183';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
try {
  for (const [layout, width, height] of [
    ['oval', 398, 698], ['balanced', 320, 568], ['oval', 390, 844], ['balanced', 440, 782],
    ['original', 390, 844], ['classic', 375, 812],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
    for (const style of ['classic', 'professional']) {
      const bb = style === 'professional' ? 1 : 0;
      const params = new URLSearchParams({ skin: 'fishbase', scene: 'actions', layout, width, height,
        seats: 8, dealer: 5, bb, scale: bb ? 110 : 100 });
      await page.goto(base + '/tests/fixtures/layout-audit.html?' + params, { waitUntil: 'domcontentloaded' });
      await page.locator('#audit-stage[data-ready=true]').waitFor();
      if (await page.locator('.mx-table').getAttribute('data-chip-style') !== style) {
        await page.evaluate(chipStyle => {
          const key = 'moyu_TABLE_APPEARANCE';
          localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), chipStyle }));
        }, style);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('#audit-stage[data-ready=true]').waitFor();
      }
      const pot = page.locator('.mx-pot');
      const icon = pot.locator(':scope > .mx-pot-chip');
      const label = pot.locator('.mx-pot-value');
      const name = layout + ' ' + width + ' ' + style;
      await icon.waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(await icon.locator('svg').count(), bb, name);
      if (!bb) assert.equal(await icon.getAttribute('data-sprite'), 'raw/ui/chip.png', name);
      assert.equal((await label.textContent()).includes('BB'), !!bb, name);
      const i = await icon.boundingBox(), v = await label.boundingBox();
      assert.ok(i.width > 0 && i.x + i.width < v.x, name);
      if (layout === 'oval' || layout === 'balanced') {
        const seat = page.locator('.mx-seat[data-edge="top"]');
        const bet = seat.locator('.mx-seat-bet[data-fish-top-offset]');
        await bet.waitFor({ state: 'visible', timeout: 5000 });
        const a = await seat.locator('.mx-avatar-hit').boundingBox();
        const b = await bet.boundingBox(), c = await bet.locator('.mx-seat-bet-chip').boundingBox();
        const d = await seat.locator('.mx-dealer').boundingBox();
        assert.ok(Math.min(b.x, c.x) > a.x + a.width * 1.25, name + ' timer clearance');
        assert.ok(Math.abs(b.y + b.height / 2 - a.y - a.height / 2) < 2, name + ' center');
        assert.ok(Math.max(b.y + b.height, c.y + c.height) < Math.min(d.y, (await pot.boundingBox()).y), name);
      } else assert.equal(await page.locator('[data-fish-top-offset]').count(), 0, name);
      console.log('OK', name);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
