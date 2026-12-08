import assert from 'node:assert/strict';
import sharp from 'sharp';

const { chromium } = await import(process.env.MX_PLAYWRIGHT_MODULE || 'playwright-core');
const base = process.env.MX_AUDIT_BASE || 'http://127.0.0.1:4180';
const h5 = process.env.MX_H5_BASE || 'http://127.0.0.1:5175';
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--mute-audio'],
});
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < .2, `${label}: ${actual} / ${expected}`);
const errors = [];
let checked = 0;

async function settle(page) {
  await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await Promise.all(document.getAnimations().filter(animation =>
      animation.effect?.target instanceof Element && animation.effect.target.closest('.mx-dialog-overlay') &&
      animation.effect.getComputedTiming().iterations !== Infinity
    ).map(animation => animation.finished.catch(() => {})));
  });
}

async function enter(page, layout, scene, size) {
  await page.setViewportSize(size);
  const url = new URL('/tests/fixtures/home-screen-audit.html', base);
  url.search = new URLSearchParams({ layout, scene, seats: 8 }).toString();
  await page.goto(url.href);
  await page.locator('#audit-stage[data-ready=true][data-phase=table]').waitFor();
  await page.addStyleTag({ content: '#audit-switch{display:none!important}:root{' +
    ['top', 'right', 'bottom', 'left'].map(side => `--mx-safe-${side}:${size[side] || 0}px`).join(';') + '}' });
  await settle(page);
}

try {
  // Unlike a normal viewport mock, reproduce iOS screen.height > 100dvh in the real H5 shell.
  const hostContext = await browser.newContext({
    // The independent H5 shell treats a viewport below 90% of screen height as browser chrome.
    viewport: { width: 393, height: 780 }, screen: { width: 393, height: 852 },
    isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
  });
  await hostContext.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  const hostPage = await hostContext.newPage();
  await hostPage.goto(new URL('/#/home', h5).href, { waitUntil: 'domcontentloaded' });
  await hostPage.locator('#mx-table-host > .mx-game').waitFor({ state: 'attached' });
  const host = await hostPage.evaluate(async () => {
    document.documentElement.dataset.cocosActive = '1';
    window.dispatchEvent(new Event('h5:cocos-layout-change'));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    // Use H5's actual legacy GameDiv rule as the reference, without entering a room.
    const cc = document.createElement('div');
    cc.id = 'GameDiv';
    document.body.append(cc);
    const result = {
      standalone: document.documentElement.dataset.iosStandalone,
      viewport: innerHeight,
      screen: screen.height,
      mx: document.querySelector('#mx-table-host').getBoundingClientRect().height,
      body: document.body.getBoundingClientRect().height,
      cc: cc.getBoundingClientRect().height,
    };
    cc.remove();
    return result;
  });
  assert.equal(host.standalone, '1');
  assert.ok(host.viewport < host.screen, 'exercise different screen and viewport heights');
  near(host.cc, 852, 'legacy H5 frame');
  near(host.mx, host.cc, 'MX must use the legacy full-screen height');
  near(host.body, host.cc, 'the body must not shorten the full-screen host');
  console.log('real H5 shell: 780px viewport / 852px screen matches CC host height');
  await hostContext.close();

  const context = await browser.newContext({ isMobile: true, hasTouch: true });
  context.on('weberror', error => errors.push(error.error().message));
  const page = await context.newPage();
  const portrait = { width: 393, height: 852, top: 59, bottom: 34 };
  const cases = [];
  for (const layout of ['original', 'classic', 'balanced', 'oval']) {
    for (const scene of ['report', 'history', 'chat', 'settings', 'bring-wallet', 'insurance-single'])
      cases.push({ layout, scene, size: portrait });
  }
  for (const layout of ['original', 'balanced']) {
    for (const size of [
      { width: 375, height: 500, top: 59, bottom: 34 },
      { width: 852, height: 393, left: 59, right: 59, bottom: 21 },
      { width: 951, height: 543, left: 64, right: 12, bottom: 24 },
      { width: 951, height: 543, left: 12, right: 64, bottom: 24 },
      { width: 382, height: 580, left: 12, right: 64, bottom: 24 },
    ])
      for (const scene of ['report', 'history', 'chat']) cases.push({ layout, scene, size });
  }
  for (const { layout, scene, size } of cases) {
    await enter(page, layout, scene, size);
    const actual = await page.evaluate(({ width, height }) => {
      const visible = [...document.querySelectorAll('.mx-dialog-overlay')].filter(n =>
        !n.hidden && getComputedStyle(n).visibility !== 'hidden' && n.getBoundingClientRect().height > 0);
      const rect = n => {
        const r = n.getBoundingClientRect();
        return [r.x, r.y, r.width, r.height];
      };
      return {
        overlays: visible.map(rect),
        corners: [[2, 2], [width - 2, 2], [2, height - 2], [width - 2, height - 2]].map(([x, y]) =>
          visible.some(n => n.contains(document.elementFromPoint(x, y)))),
        docked: visible.filter(n => n.matches('.mx-record-overlay[data-dock]')).map(n => ({
          dock: n.dataset.dock, rect: rect(n.querySelector('.mx-record-panel')),
          foreground: [...n.querySelectorAll('.mx-record-header, .mx-record-footer, .mx-record-close')]
            .filter(n => n.getBoundingClientRect().height > 0).map(rect),
        })),
      };
    }, size);
    const label = `${layout}/${scene}/${size.width}×${size.height}`;
    assert.ok(actual.overlays.length, label + ': dialog opened');
    for (const rect of actual.overlays) [0, 0, size.width, size.height].forEach((v, i) => near(rect[i], v, label + ': full mask'));
    assert.deepEqual(actual.corners, [true, true, true, true], label + ': safe-area input mask');
    for (const { dock, rect: [x, y, w, h], foreground } of actual.docked) {
      assert.ok(y >= (size.top || 0) - .2, label + ': safe top');
      near(y + h, size.height, label + ': panel reaches screen bottom');
      near(dock === 'left' ? x : x + w, dock === 'left' ? 0 : size.width, label + ': panel reaches screen edge');
      for (const [fx, fy, fw, fh] of foreground) {
        assert.ok(fx >= (size.left || 0) - .2 && fx + fw <= size.width - (size.right || 0) + .2, label + ': foreground clears both side insets');
        assert.ok(fy + fh <= size.height - (size.bottom || 0) + .2, label + ': foreground clears bottom inset');
      }
    }
    if (layout === 'original' && scene === 'report' && size === portrait) {
      // Verify painted opacity in the top safe area, in addition to DOM bounds.
      const masked = await sharp(await page.screenshot()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const unmask = await page.addStyleTag({ content: '.mx-dialog-overlay{--mx-active-mask:transparent!important}' });
      const clear = await sharp(await page.screenshot()).ensureAlpha().raw().toBuffer();
      const offset = (2 * masked.info.width + Math.floor(size.width / 2)) * 4;
      for (let i = 0; i < 3; i++) assert.ok(Math.abs(masked.data[offset + i] - clear[offset + i] * .498) <= 3, 'top safe-area pixels must receive the 50% black mask');
      await unmask.evaluate(n => n.remove());
    }
    checked++;
  }

  // An unoccluded visual viewport may be shorter than H5's surface; it is not a keyboard.
  const keyboardSize = { width: 393, height: 759, top: 59, bottom: 34 };
  await enter(page, 'original', 'chat', keyboardSize);
  await page.addStyleTag({ content: '#audit-stage{height:852px!important;bottom:auto!important}' });
  await settle(page);
  const panelBottom = () => page.locator('.mx-chat-dialog .mx-record-panel').evaluate(n => n.getBoundingClientRect().bottom);
  near(await panelBottom(), 852, 'closed keyboard must not shorten the full-screen chat panel');
  await page.evaluate(() => { window.__H5_KEYBOARD_OPEN__ = true; visualViewport.dispatchEvent(new Event('resize')); });
  near(await panelBottom(), 759, 'open keyboard constrains the chat panel');
  await page.evaluate(() => { window.__H5_KEYBOARD_OPEN__ = false; window.dispatchEvent(new Event('h5:viewport-stable')); });
  near(await panelBottom(), 852, 'keyboard recovery restores the full-screen panel');
  assert.deepEqual(errors, []);
  console.log(`${checked} full-surface dialog cases passed; safe-area mask pixels, panel edges and keyboard recovery verified`);
  await context.close();
} finally {
  await browser.close();
}
