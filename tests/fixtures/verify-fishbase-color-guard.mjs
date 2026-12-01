import assert from 'node:assert/strict';

const {chromium} = await import(process.env.MX_PLAYWRIGHT_MODULE || 'playwright-core');
const base = process.env.MX_AUDIT_BASE || 'http://127.0.0.1:5173';
const browser = await chromium.launch({executablePath: process.env.CHROME_PATH});

try {
  for (const [layout, width, height] of [
    ['balanced', 320, 595], ['original', 390, 844], ['classic', 375, 812], ['oval', 440, 782],
  ]) {
    const page = await browser.newPage({viewport: {width, height}, isMobile: true, hasTouch: true});
    const params = new URLSearchParams({scene: 'settings', skin: 'fishbase', layout, width, height});
    await page.goto(base + '/tests/fixtures/layout-audit.html?' + params, {waitUntil:'domcontentloaded'});
    await page.locator('#audit-stage[data-ready=true]').waitFor();
    // The audit toolbar sits above the game; production dedicates this viewport to the table.
    await page.locator('#audit-stage').evaluate(stage => stage.scrollIntoView({block: 'start'}));
    const panel = page.locator('.mx-personal-settings:visible');
    await panel.locator('.mx-settings-solid').tap();
    const picture = panel.locator('.mx-settings-desk[data-desk-id="31"]');
    const options = panel.locator('.mx-settings-appearance-options');
    async function scrollFromPictureToPalette() {
      await picture.tap();
      await page.waitForFunction(() => document.querySelector('.mx-table')?.dataset.felt === 'legacy');
      await options.evaluate(el => { el.scrollTop = el.scrollHeight; });
      assert.ok(await panel.locator('.mx-settings-color-heading').isVisible(), layout + ' color heading hidden on picture');
      assert.ok(await panel.locator('.mx-settings-colors').isVisible(), layout + ' palette hidden on picture');
      const reachable = await panel.locator('.mx-felt-shade').last().evaluate(el => {
        const box = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      });
      assert.ok(reachable, layout + ' last shade unreachable after scrolling');
      assert.equal(await panel.locator('.mx-settings-colors [aria-pressed=true]').count(), 0);
    }
    await scrollFromPictureToPalette();
    const families = panel.locator('.mx-felt-family');
    const shades = panel.locator('.mx-felt-shade');
    assert.equal(await families.count(), 9);
    assert.equal(await shades.count(), 5);
    const swatch = families.nth(2);
    await swatch.tap();
    assert.equal(await shades.nth(2).getAttribute('aria-pressed'), 'true');
    await page.waitForFunction(() => document.querySelector('.mx-table')?.dataset.felt === 'solid');
    await scrollFromPictureToPalette();
    await shades.nth(4).tap();
    await page.waitForFunction(() => document.querySelector('.mx-table')?.style.backgroundColor === 'rgb(70, 174, 96)');
    await families.last().tap();
    assert.equal(await shades.nth(4).getAttribute('aria-pressed'), 'true');
    await page.waitForFunction(() => document.querySelector('.mx-table')?.style.backgroundColor === 'rgb(55, 55, 58)');
    await swatch.tap();
    assert.equal(await swatch.getAttribute('aria-pressed'), 'true');
    await panel.locator('.mx-settings-appearance-options').evaluate(el => { el.scrollTop = el.scrollHeight; });

    const bounds = await panel.boundingBox();
    const palette = await panel.locator('.mx-settings-colors').boundingBox();
    for (const row of [families, shades]) {
      const boxes = await Promise.all((await row.all()).map(button => button.boundingBox()));
      assert.ok(boxes.every(box => box && box.width > 0 && Math.abs(box.y - boxes[0].y) < 1));
      assert.ok(boxes[0].x >= bounds.x && boxes.at(-1).x + boxes.at(-1).width <= bounds.x + bounds.width);
      assert.ok(boxes.at(-1).x + boxes.at(-1).width - boxes[0].x >= palette.width * .93);
    }
    const color = await shades.last().boundingBox();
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
