import assert from 'node:assert/strict';

const { chromium, webkit, devices } = await import(process.env.MX_PLAYWRIGHT_MODULE || 'playwright-core');
const browser = process.env.MX_AUDIT_BROWSER === 'webkit' ? await webkit.launch() : await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--mute-audio', '--enable-unsafe-swiftshader'],
});
const base = process.env.MX_AUDIT_BASE || 'http://127.0.0.1:4180';
const errors = [];
const seatCanvas = 'canvas[data-effect=spine]';
const deskCanvas = 'canvas[data-effect=desk-spine]';
const ready = page => page.locator('#audit-stage[data-ready=true][data-phase=table]').waitFor();
const button = (page, name) => page.getByRole('button', { name, exact: true, includeHidden: true });
const next = (page, count) => button(page, '下一步').evaluate((element, count) => {
  for (let i = 0; i < count; i++) element.click();
}, count);

try {
  for (const mode of [
    { name: 'iOS Home Screen', standalone: true, brokenZoom: false, reduced: true },
    { name: 'iOS Home Screen with broken zoom', standalone: true, brokenZoom: true, reduced: true },
    { name: 'iOS Safari with broken zoom', standalone: false, brokenZoom: true, reduced: true },
    { name: 'regular rendering', desktop: true, standalone: false, brokenZoom: false, reduced: false },
  ]) {
    const context = await browser.newContext({
      ...(mode.desktop ? { viewport: { width: 393, height: 852 } } : devices['iPhone 13']),
      storageState: {
        cookies: [],
        origins: [{ origin: new URL(base).origin, localStorage: [{ name: 'moyu_TEXAS_DESKTYPE', value: '9' }] }],
      },
    });
    context.on('weberror', error => errors.push(`${mode.name}: ${error.error().message}`));
    const spineRequests = [];
    context.on('request', request => {
      if (/\/spine\/(?:desks|win|allin-self|allin-other)\//.test(request.url())) spineRequests.push(request.url());
    });
    await context.addInitScript(({ standalone, brokenZoom }) => {
      Object.defineProperty(navigator, 'standalone', { value: standalone });
      window.dealAnimations = 0;
      window.tableTrace = [];
      window.renderCount = 0;
      window.addEventListener('dx:table-render', () => window.renderCount++);
      window.addEventListener('dx:table-diagnostic', e => window.tableTrace.push(e.detail));
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (...args) {
        if (this.matches('.mx-hole-cards') || (this.matches('.mx-round-flight') && args[0]?.[0]?.transform?.includes('rotate(-12deg)'))) window.dealAnimations++;
        return animate.apply(this, args);
      };
      if (!brokenZoom) return;
      const rect = Element.prototype.getBoundingClientRect;
      Element.prototype.getBoundingClientRect = function () {
        const result = rect.call(this), parent = this.parentElement;
        if (this.tagName === 'SPAN' && parent?.style.left === '-10000px' && parent.style.zoom === '0.25')
          return new DOMRect(result.x, result.y, result.width * 4, result.height * 4);
        return result;
      };
    }, mode);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('crash', () => errors.push(`${mode.name}: page crashed`));
    const url = new URL('/tests/fixtures/home-screen-audit.html?layout=classic&scene=flow-ante&seats=9', base);
    const skin = process.env.MX_AUDIT_SKIN || 'fishbase';
    url.searchParams.set('skin', skin);
    await page.goto(url.href);
    await ready(page);

    const table = page.locator('.mx-table');
    assert.equal(await table.getAttribute('data-reduced-rendering'), mode.reduced ? 'true' : null, mode.name);
    if (mode.brokenZoom) assert.match(await page.locator('.mx-stage').evaluate(node => node.style.transform), /^scale\(/);
    assert.equal(await page.locator('.mx-navigation').evaluate(node => getComputedStyle(node).backdropFilter === 'none'), mode.reduced);
    const ante = await page.locator('.mx-pot').textContent();
    assert.match(ante, /\d/);

    // Legacy felt accepts animated desk choices. A cold entry should use its static image in reduced mode.
    const animatedDeskUrl = new URL(url);
    animatedDeskUrl.searchParams.set('layout', 'original');
    await page.goto(animatedDeskUrl.href);
    await ready(page);
    if (skin === 'style1') {
      const deskImage = await page.evaluate(async () => (await import('/src/assets/style1/table/resources.ts')).resources.desks['9']);
      await page.waitForFunction(url => document.querySelector('.mx-table').style.backgroundImage.includes(url), deskImage);
      if (!mode.reduced) await page.locator(deskCanvas).waitFor();
    } else {
      assert.ok(await table.evaluate(node => node.style.getPropertyValue('--mx-felt-image').includes('url(')));
    }

    await next(page, 6);
    const winner = page.locator('.mx-seat-mine :is(.mx-seat-win-amount, .fish-winner-amount)');
    await winner.waitFor();
    if (skin === 'fishbase') {
      await page.waitForFunction(() => window.tableTrace.some(r => r.event === 'dx.payout' && r.values[0] === 1));
    }
    // DX shows the avatar badge instead of the Spine win effect.
    if (!mode.reduced && skin === 'style1') await page.locator(`${seatCanvas}:not([hidden])`).waitFor();

    await page.evaluate(() => { window.dealAnimations = 0; });
    await next(page, 3);
    assert.equal(await page.locator('.mx-pot').textContent(), ante, mode.name);
    assert.equal(await page.locator('.mx-hole-cards:not([hidden])').count(), 9, mode.name);
    assert.equal(await page.evaluate(() => window.dealAnimations), mode.reduced ? 0 : skin === 'fishbase' ? 18 : 9, mode.name);
    assert.equal(await page.locator('.mx-seat-win:not([hidden])').count(), 0, mode.name);
    assert.equal(await winner.isVisible(), false, mode.name);
    if (mode.reduced) {
      assert.deepEqual(await page.locator('.mx-seat-mine .mx-card').evaluateAll(cards => cards.map(card => Number(card.dataset.cardValue))), [14, 29]);
      assert.equal(await page.locator(`${seatCanvas},${deskCanvas}`).count(), 0, mode.name);
    } else if (skin === 'style1') {
      assert.deepEqual(await page.locator(seatCanvas).evaluate(canvas => [canvas.hidden, canvas.width, canvas.height]), [true, 1, 1]);
      await next(page, 5);
      await page.locator(`${seatCanvas}:not([hidden])`).waitFor();
      await page.locator(`${seatCanvas}[hidden]`).waitFor({ state: 'attached' });
      assert.deepEqual(await page.locator(seatCanvas).evaluate(canvas => [canvas.width, canvas.height]), [1, 1]);
    }

    if (skin === 'fishbase') {
      await page.waitForFunction(status => window.tableTrace.some(r => r.event === 'dx.cards' && r.values[0] === status), mode.reduced ? 2 : 1);
    }
    const metrics = await page.evaluate(() => {
      window.dispatchEvent(new Event('h5:table-sample'));
      return window.tableTrace.at(-1);
    });
    assert.equal(metrics.event, 'dx.sample');
    assert.equal(metrics.values[2], Number(mode.reduced));
    assert.equal(metrics.values.length, 10);
    assert.ok(metrics.values.every(Number.isSafeInteger));
    assert.ok(await page.evaluate(() => window.renderCount > 0));
    const before = await page.evaluate(() => {
      const count = () => window.tableTrace.filter(r => r.event === 'dx.resources').length;
      const original = count();
      window.dispatchEvent(new CustomEvent('h5:table-sample', { detail: { reason: 2, full: false } }));
      const light = count();
      window.dispatchEvent(new CustomEvent('h5:table-sample', { detail: { reason: 2, full: true } }));
      return [light - original, window.tableTrace.filter(r => r.event === 'dx.resources').at(-1).values];
    });
    assert.equal(before[0], 0);
    assert.equal(before[1][0], 2);
    if (skin === 'style1' && !mode.reduced) assert.ok(before[1][6] > 0 && before[1][9] > 0);
    await button(page, '离桌').evaluate(element => element.click());
    await page.locator('.mx-table').waitFor({ state: 'detached' });
    assert.deepEqual(await page.evaluate(() => {
      window.dispatchEvent(new Event('h5:table-sample'));
      return window.tableTrace.filter(r => r.event === 'dx.release').slice(-2);
    }), [{ event: 'dx.release', values: [0] }, { event: 'dx.release', values: [1] }]);
    for (const name of ['dx.resources', 'dx.scene']) {
      const rows = await page.evaluate(name => window.tableTrace.filter(r => r.event === name), name);
      assert.deepEqual(rows.slice(-2).map(r => r.values[0]), [3, 4]);
      assert.ok(rows.every(r => r.values.length === 10 && r.values.every(Number.isSafeInteger)));
      if (name === 'dx.resources') {
        assert.ok(rows.some(r => r.values[2] > 0));
        assert.deepEqual(rows.at(-1).values.slice(7), [0, 0, 0]);
      }
    }
    await button(page, '重新进入').evaluate(element => element.click());
    await ready(page);
    await page.reload();
    await ready(page);
    assert.equal(await page.locator('.mx-hole-cards:not([hidden])').count(), 9, mode.name);
    if (mode.reduced) {
      url.searchParams.set('scene', 'allin');
      await page.goto(url.href);
      await ready(page);
      const allIn = page.locator('.mx-seat-mine .mx-player-action');
      await allIn.waitFor();
      assert.match(await allIn.textContent(), /全下/);
      assert.deepEqual(spineRequests, [], mode.name);
    }
    await context.close();
    console.log(`Passed ${mode.name}: entry, win, nine-seat deal, leave/re-enter and reload.`);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
