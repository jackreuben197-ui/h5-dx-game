import assert from 'node:assert/strict';
import sharp from 'sharp';

const {chromium} = await import(process.env.MX_PLAYWRIGHT_MODULE || 'playwright-core');
const base = process.env.MX_AUDIT_BASE || 'http://127.0.0.1:4180';
const browser = await chromium.launch({executablePath: process.env.CHROME_PATH});
const hero = '.mx-seat-mine .mx-hole-cards .mx-card';
const click = (page, name) => page.getByRole('button', {name, exact:true, includeHidden:true}).evaluate(b => b.click());

// A visible DOM node with an unloaded CSS background was the original failure.
async function checkFaces(page, upgraded) {
  const cards = page.locator(hero);
  assert.deepEqual(await cards.evaluateAll(nodes => nodes.map(n => n.dataset.cardValue)), ['14','29']);
  for (const card of await cards.all()) {
    assert.equal(await card.evaluate(n => getComputedStyle(n).backgroundImage.includes('blob:')), upgraded);
    const {channels} = await sharp(await card.screenshot()).stats();
    assert.ok(channels.slice(0,3).every(c => c.mean > 150), 'Expected a visible white face on the green table');
  }
}

try {
  for (const mode of ['normal','slow','retry','failed','corrupt','timeout']) {
    const deck = ['retry','corrupt'].includes(mode) ? 1 : 0;
    const page = await browser.newPage({viewport:{width:360,height:688}, isMobile:true, hasTouch:true});
    const errors = [], requests = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(type => {
      localStorage.setItem('moyu_TEXAS_POKERCARDTYPE', String(type));
      window.events = [];
      window.addEventListener('dx:table-diagnostic', e => window.events.push(e.detail));
      window.flips = [];
      const animate = Element.prototype.animate;
      Element.prototype.animate = function(frames, options) {
        if (this.matches('.mx-round-flight > .mx-card') && frames[0]?.transform?.startsWith('scaleX'))
          window.flips.push(options.duration);
        return animate.apply(this, arguments);
      };
    }, deck + 1);
    let resume;
    const gate = new Promise(resolve => { resume = resolve; });
    await page.route('**/deck-*.png*', async route => {
      requests.push(route.request().url());
      if (mode === 'failed' || (mode === 'retry' && requests.length === 1)) return route.abort();
      if (mode === 'corrupt') return route.fulfill({contentType:'image/png', body:'broken'});
      if (mode === 'timeout') return;
      if (mode === 'slow') await gate;
      await route.continue();
    });
    try {
      await page.goto(base + '/tests/fixtures/home-screen-audit.html?scene=delay-see&skin=fishbase&layout=balanced&betting=mixed&seats=8&felt=%23079d80',
        {waitUntil:'commit'});
      await page.waitForSelector('#audit-stage[data-ready=true][data-phase=table]', {timeout:60000});
      assert.ok(requests.length, 'Missing entry preload');
      const loaded = () => page.waitForFunction(() => window.events.some(e => e.event==='dx.load' && e.values[0]===3));
      if (mode !== 'slow' && mode !== 'timeout') await loaded();
      assert.deepEqual(await page.locator(hero).evaluateAll(nodes => nodes.map(n => n.dataset.cardValue)), ['0','0']);
      assert.equal(await page.locator('.mx-hand-visibility').isVisible(), false);
      await click(page, '下一步');
      await page.waitForFunction(() => window.flips.length === 4 && !document.querySelector('.mx-round-flight'));
      assert.deepEqual(await page.evaluate(() => window.flips), [110,110,110,110]);
      await checkFaces(page, mode === 'normal' || mode === 'retry');
      resume();
      await loaded();
      if (mode === 'slow') await checkFaces(page, true);
      if (mode === 'timeout') await checkFaces(page, false);
      const events = await page.evaluate(() => window.events.filter(e => e.event==='dx.asset').map(e => e.values));
      const expected = {slow:[8,4],retry:[7,2],failed:[6,2],corrupt:[6,3],timeout:[6,1]}[mode];
      assert.deepEqual(events, expected ? [expected] : []);
      assert.equal(requests.length, mode === 'normal' || mode === 'slow' ? 1 : 2);
      assert.ok(requests.every(url => url.endsWith('/deck-' + deck + '.png')));
      if (mode === 'normal') {
        await page.locator('.mx-menu').click();
        await page.locator('.mx-menu-item[data-menu-action="UITexas_Setting"]').click();
        await page.locator('.mx-settings-deck[aria-label="2"]').click();
        await page.waitForSelector('.mx-game[data-faces-1] .mx-seat-mine .mx-card[data-sprite^="raw/cards1/"]');
        await page.keyboard.press('Escape');
        await checkFaces(page, true);
        assert.equal(requests.length, 2);
      }
      if (mode === 'failed') {
        await page.waitForTimeout(15000);
        await checkFaces(page, false);
        assert.equal(requests.length, 2);
      }
      await click(page, '离桌');
      assert.equal(await page.locator('[data-faces-0],[data-faces-1]').count(), 0);
      assert.deepEqual(errors, []);
      console.log(mode, 'passed', requests.length, events);
    } finally { resume(); await page.close(); }
  }
} finally { await browser.close(); }
