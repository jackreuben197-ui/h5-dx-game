import assert from 'node:assert/strict';

const { chromium } = await import(process.env.MX_PLAYWRIGHT_MODULE || 'playwright-core');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--mute-audio'],
});
const base = process.env.MX_AUDIT_BASE || 'http://127.0.0.1:4180';
const errors = [];
const context = await browser.newContext({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
const page = await context.newPage();
// The offline host needs no socket; keep concurrent development HMR out of a stroke.
await page.routeWebSocket('**', socket => socket.close());
page.on('pageerror', error => errors.push(error.message));
const cdp = await context.newCDPSession(page);
const history = '.mx-history-overlay';
const report = '.mx-report-overlay';
const excluded = 'button,input,label,select,textarea,a,[role="button"],[role="tab"],.mx-seat,.mx-record-pages,.mx-record-tabs,.mx-report-observer-rail';
let checks = 0;
async function load(layout = 'balanced', scene = 'actions') {
  await page.goto(`${base}/tests/fixtures/home-screen-audit.html?${new URLSearchParams({ layout, scene, seats: 9 })}`);
  await page.locator('#audit-stage[data-ready=true][data-phase=table]').waitFor();
  await page.addStyleTag({ content: '#audit-switch{display:none!important}' });
  await settle();
}
async function settle() {
  await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await Promise.allSettled(document.getAnimations().filter(a =>
      a.effect?.target?.closest?.('.mx-record-overlay') && a.effect.getComputedTiming().iterations !== Infinity
    ).map(a => a.finished));
  });
}
async function point(direction, selector) {
  return page.evaluate(({ direction, selector, excluded }) => {
    const surface = document.querySelector(selector || '.mx-table');
    const panel = (selector ? surface.querySelector('.mx-record-panel') : undefined) || surface;
    const rect = panel.getBoundingClientRect();
    for (const yf of [.35, .5, .65, .25, .75, .15]) {
      for (const xf of direction < 0 ? [.72, .8, .65] : [.28, .2, .35]) {
        const x = rect.x + rect.width * xf, y = rect.y + rect.height * yf;
        const hit = document.elementFromPoint(x, y);
        if (surface.contains(hit) && !hit.closest(excluded)) return { x, y };
      }
    }
    throw Error(`No free gesture surface: ${selector || 'table'}`);
  }, { direction, selector, excluded });
}
async function start(p) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...p, id: 1 }] }); }
async function move(p) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...p, id: 1 }] }); }
async function end() { await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
async function swipe(direction, selector, distance = 110, pause = 0) {
  const p = await point(direction, selector);
  await start(p);
  for (let i = 1; i <= 5; i++) {
    await move({ x: p.x + direction * distance * i / 5, y: p.y });
    await page.waitForTimeout(18);
  }
  if (pause) await page.waitForTimeout(pause);
  await end(); await settle();
}
async function flick(direction, selector) {
  const p = await point(direction, selector);
  // Explicit input timestamps keep a 40ms flick independent of CDP round-trip latency.
  const timestamp = Date.now() / 1000;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', timestamp, touchPoints: [{ ...p, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', timestamp: timestamp + .01, touchPoints: [{ ...p, x: p.x + direction * 15, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', timestamp: timestamp + .03, touchPoints: [{ ...p, x: p.x + direction * 45, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', timestamp: timestamp + .04, touchPoints: [] });
  await settle();
}
async function only(selector) {
  const visible = await page.locator('.mx-history-overlay,.mx-report-overlay,.mx-mtt-report').evaluateAll(nodes =>
    nodes.filter(node => !node.hidden).map(node => node.className));
  assert.equal(visible.length, selector ? 1 : 0, `visible drawers: ${visible}`);
  if (selector) assert.equal(await page.locator(selector).isVisible(), true);
  checks++;
}
try {
  for (const layout of ['original', 'classic', 'balanced', 'oval']) {
    await load(layout);
    await swipe(-1); await only(history);
    // Reversing a single stroke closes this drawer without opening its neighbour.
    await swipe(1, history); await only();
    await swipe(1); await only(report);
    await swipe(-1, report); await only();
    await page.locator('[data-action=replay]').tap(); await settle();
    await swipe(1, history); await only();
    await page.locator('[data-action=report]').tap(); await settle();
    await swipe(-1, report); await only();
  }
  console.log('four layouts: touch opening/closing and button entries passed');
  await load();
  await swipe(-1, undefined, 6, 160); await only();
  await swipe(-1, undefined, 38, 180); await only();
  await flick(-1); await only(history);
  await swipe(1, history, 38, 180); await only(history);
  await flick(1, history); await only();
  console.log('light drags, paused drags and 40ms flicks passed');

  // The panel follows the finger exactly; its Y and dimensions stay fixed.
  const p = await point(-1);
  await start(p); await move({ ...p, x: p.x - 45 });
  const before = await page.locator(`${history} .mx-record-panel`).boundingBox();
  await move({ ...p, x: p.x - 75 });
  const after = await page.locator(`${history} .mx-record-panel`).boundingBox();
  assert.ok(Math.abs(before.x - after.x - 30) < 1);
  for (const key of ['y', 'width', 'height']) assert.ok(Math.abs(before[key] - after[key]) < .1);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await settle(); await only();

  const rapid = await point(-1);
  await start(rapid); await move({ ...rapid, x: rapid.x - 100 }); await end();
  await start(rapid); await move({ ...rapid, x: rapid.x + 80 }); await end();
  await settle(); await only(history);
  await swipe(1, history); await only();
  const multi = await point(-1);
  await start(multi); await move({ ...multi, x: multi.x - 50 });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [
    { ...multi, x: multi.x - 50, id: 1 }, { ...multi, x: multi.x - 80, id: 2 },
  ] });
  await end(); await settle(); await only();

  // Once the gesture chose vertical scrolling it cannot turn into a drawer gesture.
  const v = await point(-1);
  await start(v); await move({ x: v.x - 3, y: v.y - 45 });
  await move({ x: v.x - 130, y: v.y - 50 }); await end(); await settle(); await only();

  await load('balanced', 'history');
  const slider = page.locator(`${history} input[type=range]`);
  const range = await slider.boundingBox();
  assert.ok(range);
  await start({ x: range.x + range.width * .25, y: range.y + range.height / 2 });
  await move({ x: range.x + range.width * .8, y: range.y + range.height / 2 }); await end();
  await settle(); await only(history);
  const scroll = await point(1, history);
  await start(scroll); await move({ x: scroll.x + 3, y: scroll.y - 60 });
  await move({ x: scroll.x + 130, y: scroll.y - 65 }); await end(); await settle(); await only(history);

  // A closing drag must consume the compatibility click before the table can act.
  await swipe(1, history);
  const guarded = await page.locator('.mx-operation-fold').evaluate(button => {
    let triggered = false;
    button.addEventListener('click', () => { triggered = true; }, { once: true });
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
    button.dispatchEvent(event);
    return { triggered, prevented: event.defaultPrevented };
  });
  assert.deepEqual(guarded, { triggered: false, prevented: true });
  // A deliberate new tap still opens the normal entry.
  await page.locator('[data-action=report]').tap(); await settle(); await only(report);
  const tabs = page.locator(`${report} .mx-record-tabs button`);
  if (await tabs.count() > 1) {
    const tab = await tabs.last().boundingBox();
    await start({ x: tab.x + tab.width / 2, y: tab.y + tab.height / 2 });
    await move({ x: tab.x + tab.width / 2 - 100, y: tab.y + tab.height / 2 }); await end();
    await settle(); await only(report);
  }
  const mask = await page.locator(report).evaluate(node => {
    const rect = node.getBoundingClientRect();
    return { x: rect.right - 5, y: rect.bottom / 2 };
  });
  // A stationary edge tap still invokes the existing mask dismissal.
  await page.touchscreen.tap(mask.x, mask.y); await only();
  const edgeCancelled = await page.evaluate(() => {
    const root = document.querySelector('.mx-table');
    const touch = new Touch({ identifier: 7, target: root, clientX: 5, clientY: 300 });
    const event = new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [touch] });
    root.dispatchEvent(event);
    document.dispatchEvent(new TouchEvent('touchcancel'));
    return event.defaultPrevented;
  });
  assert.equal(edgeCancelled, true, 'eligible edge touches cancel browser history navigation before movement');
  console.log('axis lock, multi-touch, rapid strokes, controls, click guard and edge mask tap passed');

  // Other dialogs own their interaction until dismissed.
  await load('balanced', 'settings');
  await swipe(-1, '.mx-personal-settings'); await only();
  await load('balanced', 'mtt-report');
  await swipe(-1, '.mx-mtt-report'); await only();
  await swipe(1); await only('.mx-mtt-report');
  await swipe(-1, '.mx-mtt-report'); await only();

  // Small/landscape surfaces keep the same distance rule and dock geometry.
  for (const size of [{ width: 320, height: 500 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(size); await load();
    await swipe(-1, undefined, size.width * .25); await only(history);
    await swipe(1, history, Math.min(size.width * .25, 180)); await only();
  }
  assert.deepEqual(errors, []);
  console.log(`record gestures: ${checks} drawer-state checks plus finger tracking, rebound, flick, controls, axis lock, click-through, mask and MTT passed`);
} finally { await browser.close(); }
