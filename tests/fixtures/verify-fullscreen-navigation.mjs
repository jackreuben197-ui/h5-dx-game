import assert from 'node:assert/strict';

const { chromium } = await import(process.env.MX_PLAYWRIGHT_MODULE || 'playwright-core');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--mute-audio'],
});
const base = process.env.MX_AUDIT_BASE || 'http://127.0.0.1:4180';
const errors = [];
const near = (a, b, label) => assert.ok(Math.abs(a - b) < .2, `${label}: ${a} / ${b}`);
const settle = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
let checked = 0;

async function measure(page) {
  await settle(page);
  return page.evaluate(() => {
    const rect = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
    return {
      surface: rect('.mx-table'), frame: rect('.mx-table-frame'), nav: rect('.mx-navigation'),
      orientation: document.querySelector('.mx-table').dataset.orientation,
      viewport: innerHeight,
      buttons: [...document.querySelectorAll('.mx-navigation button')].map(button => {
        const r = button.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= innerHeight + .2 &&
          button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }),
    };
  });
}

function visible(actual, height, count, label) {
  near(actual.frame.bottom, height, `${label}: content bottom`);
  assert.ok(actual.nav.bottom <= height + .2, `${label}: navigation fits the viewport`);
  assert.equal(actual.buttons.length, count, `${label}: room menu configuration`);
  assert.ok(actual.buttons.every(Boolean), `${label}: every navigation button is visible and hittable`);
  checked++;
}

try {
  for (const mode of ['ios', 'media', 'browser']) {
    const context = await browser.newContext({
      viewport: { width: 393, height: 852 }, screen: { width: 393, height: 852 },
      isMobile: true, hasTouch: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 Version/26.1 Mobile/15E148 Safari/604.1',
    });
    context.on('weberror', error => errors.push(error.error().message));
    await context.addInitScript(mode => {
      Object.defineProperty(navigator, 'standalone', { value: mode === 'ios' });
      if (mode === 'media') {
        const original = matchMedia.bind(window);
        window.matchMedia = query => {
          const result = original(query);
          if (query === '(display-mode: standalone)') Object.defineProperty(result, 'matches', { value: true });
          return result;
        };
      }
    }, mode);
    const page = await context.newPage();
    for (const layout of ['original', 'classic', 'balanced', 'oval']) {
      for (const [scene, count] of [['actions', 3], ['media-voice', 4], ['media-video', 6]]) {
        await page.setViewportSize({ width: 393, height: 852 });
        const url = new URL('/tests/fixtures/home-screen-audit.html', base);
        url.search = new URLSearchParams({ layout, scene, seats: 8 }).toString();
        await page.goto(url.href);
        await page.locator('#audit-stage[data-ready=true][data-phase=table]').waitFor();
        await page.addStyleTag({ content: '#audit-stage{height:852px!important;bottom:auto!important}#audit-switch{display:none!important}:root{--mx-safe-top:59px;--mx-safe-bottom:34px}' });
        visible(await measure(page), 852, count, `${mode}/${layout}/${scene}/full`);
        if (mode === 'browser') continue;

        // The host still supplies screen.height, but an opaque iOS status bar
        // reduces the actual web window by 59px. No host ResizeObserver fires.
        await page.evaluate(() => {
          window.navBefore = document.querySelector('.mx-navigation');
          window.handBefore = document.querySelector('.mx-seat-mine .mx-hole-cards');
          document.documentElement.style.setProperty('--mx-safe-top', '0px');
        });
        await page.setViewportSize({ width: 393, height: 793 });
        let actual = await measure(page);
        visible(actual, 793, count, `${mode}/${layout}/${scene}/opaque-status`);
        near(actual.surface.height, 852, 'full-screen background and dialog surface stay intact');
        assert.equal(await page.evaluate(() => window.navBefore === document.querySelector('.mx-navigation') &&
          window.handBefore === document.querySelector('.mx-seat-mine .mx-hole-cards')), true, 'resize preserves current menu and hand nodes');
        if (mode === 'ios' && layout === 'original' && scene === 'actions')
          await page.screenshot({ path: '/tmp/mx-fullscreen-nav-after.png' });

        // Freeze the layout while the keyboard occludes it, then recover when
        // H5 releases its keyboard flag without resizing the screen-height host.
        await page.evaluate(() => { window.__H5_KEYBOARD_OPEN__ = true; });
        await page.setViewportSize({ width: 393, height: 500 });
        actual = await measure(page);
        near(actual.frame.bottom, 793, 'keyboard must not compress the table');
        await page.evaluate(() => { window.__H5_KEYBOARD_OPEN__ = false; window.__H5_KEYBOARD_CLOSING__ = true; });
        await page.setViewportSize({ width: 393, height: 793 });
        await page.evaluate(() => { window.__H5_KEYBOARD_CLOSING__ = false; dispatchEvent(new Event('h5:viewport-stable')); });
        visible(await measure(page), 793, count, `${mode}/${layout}/${scene}/keyboard-restored`);

        await page.setViewportSize({ width: 393, height: 852 });
        await page.evaluate(() => dispatchEvent(new Event('pageshow')));
        visible(await measure(page), 852, count, `${mode}/${layout}/${scene}/fullscreen-restored`);

        // Actual visible content, rather than the oversized background, decides
        // orientation in a window close to square (including foldable screens).
        await page.setViewportSize({ width: 820, height: 793 });
        actual = await measure(page);
        visible(actual, 793, count, `${mode}/${layout}/${scene}/landscape`);
        assert.equal(actual.orientation, 'landscape');
      }
    }
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log(`${checked} navigation cases passed; four layouts, 3/4/6-button menus, clipping, keyboard recovery and rotation verified`);
} finally {
  await browser.close();
}
