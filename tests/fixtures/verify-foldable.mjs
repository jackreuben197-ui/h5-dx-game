import assert from 'node:assert/strict';

const { chromium } = await import(process.env.MX_PLAYWRIGHT_MODULE || 'playwright-core');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--mute-audio'],
});
const base = process.env.MX_AUDIT_BASE || 'http://127.0.0.1:4180';
const layouts=(process.env.MX_AUDIT_LAYOUTS || 'original,classic,balanced,oval').split(',');
const context = await browser.newContext({ isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
const page = await context.newPage();
const reference = await context.newPage();
const errors = [];
context.on('weberror', error => errors.push(error.error().message));

async function size(page, width, height) {
  await page.setViewportSize({ width, height });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
async function enter(page, layout, scene = 'actions', submit = 'confirm') {
  const url = new URL('/tests/fixtures/home-screen-audit.html', base);
  url.search = new URLSearchParams({ orientation: 'auto', layout, scene, submit, seats: 9 }).toString();
  await page.goto(url.href);
  await page.locator('#audit-stage[data-ready=true][data-phase=table]').waitFor();
}
async function snapshot(page) {
  return page.evaluate(() => {
    const rect = n => {
      const { x, y, width, height } = n.getBoundingClientRect();
      return [x, y, width, height];
    };
    const nodes = document.querySelectorAll('.mx-avatar-fallback, .mx-seat-mine .mx-card-slot, .mx-board .mx-card, .mx-pot, .mx-operation-fold, .mx-operation-call, .mx-operation-raise, .mx-quick-bet, .mx-navigation');
    const buttons = document.querySelectorAll('.mx-operation-row button:not([hidden]), .mx-quick-bet');
    return {
      orientation: document.querySelector('.mx-table').dataset.orientation,
      hand: document.querySelector('#audit-stage').dataset.hand,
      cards: [...document.querySelectorAll('.mx-seat-mine .mx-card')].map(n => n.dataset.cardValue),
      rects: [...nodes].map(rect),
      hittable: [...buttons].every(n => {
        const [x,y,w,h] = rect(n);
        return w > 0 && h > 0 && n.contains(document.elementFromPoint(x+w/2, y+h/2));
      }),
    };
  });
}
const outer = [382, 580], inner = [951, 585];
const sequence = [outer, inner, [669, 867], [669, 902], [720, 720], [512, 700], [320, 500], [594, 368], [382, 618], outer];
try {
  for (const layout of layouts) {
    await size(page, ...outer);
    await enter(page, layout);
    const originalSeat = await page.locator('.mx-seat-mine').elementHandle();
    const originalCard = await page.locator('.mx-seat-mine .mx-card-slot').first().elementHandle();
    for (const [width,height] of sequence) {
      await size(page, width, height);
      await size(reference, width, height);
      await enter(reference, layout);
      const actual = await snapshot(page), expected = await snapshot(reference);
      const label = `${layout} ${width}×${height}`;
      assert.equal(actual.orientation, width > height ? 'landscape' : 'portrait', label);
      assert.equal(actual.hand, expected.hand, label);
      assert.deepEqual(actual.cards, expected.cards, label);
      assert.equal(actual.hittable, true, label + ' action hit targets');
      assert.ok(await originalSeat.evaluate(n => n.isConnected) && await originalCard.evaluate(n => n.isConnected), label + ' player continuity');
      assert.equal(actual.rects.length, expected.rects.length, label);
      for (const [i,r] of actual.rects.entries())
        assert.ok(r.every((v,j) => Math.abs(v-expected.rects[i][j]) <= 1), `${label} rect ${i}: ${r} / ${expected.rects[i]}`);
    }
    console.log(layout + ' round trip matches fresh layouts');
  }

  await enter(page, 'balanced', 'auto');
  // A live update before resize distinguishes a layout change from a reconnect.
  await page.getByRole('button', {name:'下一位庄家', includeHidden:true}).evaluate(n => n.click());
  const autoFold = page.locator('.mx-auto-fold');
  await autoFold.tap();
  for (const frame of [inner, outer]) {
    await size(page, ...frame);
    assert.equal(await autoFold.getAttribute('aria-pressed'), 'true');
  }
  await page.getByRole('button', {name:'重连快照', includeHidden:true}).evaluate(n => n.click());
  assert.equal(await autoFold.getAttribute('aria-pressed'), 'false');

  await enter(page, 'classic', 'raise');
  const slider = page.locator('.mx-raise-range');
  await slider.fill('120');
  for (const frame of [inner, outer]) {
    await size(page, ...frame);
    assert.equal(await slider.inputValue(), '120');
    assert.equal(await page.locator('.mx-raise-confirm').isVisible(), true);
  }

  // Release mode must ignore a drag that began with the track in its old position,
  // even if a wider frame still uses the same height-limited scale.
  await size(page, ...inner);
  await enter(page, 'balanced', 'raise', 'release');
  const track = await slider.boundingBox();
  await page.mouse.move(track.x+track.width/2, track.y+track.height*.9);
  await page.mouse.down();
  await page.mouse.move(track.x+track.width/2, track.y+track.height*.5, { steps: 4 });
  assert.ok(Number(await slider.inputValue()) > 0, 'drag changed the pending amount');
  await size(page, 1000, inner[1]);
  await page.mouse.up();
  assert.equal(await page.locator('.mx-operation').getAttribute('data-mode'), 'raise');
  assert.equal(await page.locator('#audit-log').getByText(/本地操作成功/).count(), 0);

  await page.getByRole('button', { name:'离桌', exact:true, includeHidden:true }).evaluate(n => n.click());
  await page.waitForFunction(() => document.querySelector('#audit-stage').dataset.phase === 'hidden');
  await size(page, ...outer);
  await page.getByRole('button', { name:'重新进入', includeHidden:true }).evaluate(n => n.click());
  await page.waitForFunction(() => document.querySelector('.mx-table')?.dataset.orientation === 'portrait');
  assert.equal(await page.locator('.mx-seat').count(), 9);

  await enter(page, 'oval', 'chat');
  const draft = page.locator('.mx-chat-input');
  await draft.fill('切屏中');
  for (const frame of [inner, outer]) {
    await size(page, ...frame);
    assert.equal(await draft.inputValue(), '切屏中');
    const r = await draft.boundingBox();
    assert.ok(r && r.y >= 0 && r.y+r.height <= frame[1]+1);
  }

  await enter(page, 'balanced');
  const cdp = await context.newCDPSession(page);
  for (const [frame,insets] of [[outer,{top:42,bottom:16,left:0,right:0}], [inner,{top:0,bottom:20,left:40,right:12}], [outer,{top:0,bottom:0,left:0,right:0}]]) {
    await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets});
    await size(page, ...frame);
    const viewport = await page.locator('.mx-viewport').boundingBox();
    assert.equal(viewport.x, insets.left);
    assert.equal(viewport.y, insets.top);
    assert.equal(viewport.width, frame[0]-insets.left-insets.right);
    const nav = await page.locator('.mx-navigation').boundingBox();
    // Portrait menus extend to the screen edge; landscape retains its safe inset.
    const menuBottom=frame[1]-(frame[0]>frame[1]?insets.bottom:0);
    assert.ok(Math.abs(nav.y+nav.height-menuBottom)<1);
    assert.ok((await snapshot(page)).hittable);
  }
  if (process.env.MX_H5_AUDIT_BASE) {
    await page.goto(process.env.MX_H5_AUDIT_BASE);
    await page.locator('#mx-table-host > .mx-game').waitFor({state:'attached'});
    // Exercise the shell's real visibility handler without entering an online room.
    await page.evaluate(() => {
      window.H5Bridge.onMessgeRecv('h5Hide', {}, 1, '', Date.now(), 'cc');
      const probe = document.createElement('div');
      probe.id = 'audit-host-hit';
      probe.style.cssText = 'position:absolute;inset:0;pointer-events:auto';
      document.querySelector('#mx-table-host').append(probe);
    });
    for (const [width,height] of [outer, [594,368], inner, [669,867], outer]) {
      await size(page, width, height);
      const rect = await page.locator('#mx-table-host').boundingBox();
      assert.deepEqual(rect, {x:0,y:0,width,height});
      // A teleported login overlay may sit above the probe. It must still be
      // in the hit-test stack on both edges, outside the lobby's 480px frame.
      assert.ok(await page.evaluate(() => [1,innerWidth-2].every(x =>
        document.elementsFromPoint(x,innerHeight/2).includes(document.querySelector('#audit-host-hit')))));
    }
    console.log('H5 host bounds and both outer edges passed');
  }
  assert.deepEqual(errors, []);
  console.log('Preselection, raise amount, chat draft and safe-area transitions passed');
} finally {
  await browser.close();
}
