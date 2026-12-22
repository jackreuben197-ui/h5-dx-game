import assert from 'node:assert/strict';

const {chromium} = await import(process.env.MX_PLAYWRIGHT_MODULE || 'playwright-core');
const base = process.env.MX_AUDIT_BASE || 'http://127.0.0.1:4180';
const browser = await chromium.launch({executablePath: process.env.CHROME_PATH});
const fold = 'rgba(253, 50, 74, 0.8)';
const action = 'rgba(91, 186, 242, 0.7)';
const selected = 'rgb(250, 43, 75)';

try {
  const page = await browser.newPage({viewport: {width: 440, height: 782}, isMobile: true, hasTouch: true});
  const open = async (scene, mode) => {
    const params = new URLSearchParams({skin: 'fishbase', layout: 'balanced', scene, betting: mode});
    await page.goto(base + '/tests/fixtures/home-screen-audit.html?' + params);
    await page.locator('#audit-stage[data-ready=true][data-phase=table]').waitFor();
    assert.equal(await page.locator('.mx-table').getAttribute('data-betting-layout'), mode);
  };
  const paint = locator => locator.evaluate(el => {
    const style = getComputedStyle(el);
    return [style.backgroundColor, style.backgroundImage];
  });
  await open('actions', 'original');
  for (const key of ['fold', 'raise', 'call']) {
    const [, image] = await paint(page.locator('.mx-operation-' + key));
    assert.ok(image.includes('table_bg_action_' + key + '.png'), 'original ' + key);
  }
  for (const mode of ['round', 'mixed']) {
    await open('actions', mode);
    for (const key of ['fold', 'raise', 'call', 'check', 'allin']) {
      assert.deepEqual(await paint(page.locator('.mx-operation-' + key)),
        [key === 'fold' ? fold : action, 'none'], mode + ' ' + key);
    }
    await page.locator('.mx-operation-raise').click();
    await page.locator('.mx-raise-confirm').waitFor();
    const [, gradient] = await paint(page.locator('.mx-raise-confirm'));
    assert.ok(gradient.includes('linear-gradient') && gradient.includes('rgb(255, 204, 57)'), 'DX gold confirm');
    await open('auto', mode);
    const autoFold = page.locator('.mx-auto-fold');
    await autoFold.click();
    assert.equal(await autoFold.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await paint(autoFold), [fold, 'none']);
    assert.deepEqual(await paint(page.locator('.mx-auto-check')), [action, 'none']);
  }
  await open('settings-quick', 'mixed');
  for (const mode of ['original', 'round', 'mixed']) {
    const option = page.locator('.mx-betting-layout-option[data-betting-layout=' + mode + ']');
    await option.click();
    assert.equal(await option.getAttribute('aria-pressed'), 'true');
    assert.equal(await option.evaluate(el => getComputedStyle(el).borderTopColor), selected);
    assert.equal(await option.locator('.mx-betting-layout-radio').evaluate(
      el => getComputedStyle(el, '::after').backgroundColor), selected);
    for (const key of ['fold', 'raise', 'call']) {
      assert.deepEqual(await paint(option.locator('.mx-bp-' + key)), [key === 'fold' ? fold : action, 'none']);
    }
  }
  console.log('DX betting colors passed for original, round, mixed, automatic actions and settings.');
} finally {
  await browser.close();
}
