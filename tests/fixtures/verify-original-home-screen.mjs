import assert from 'node:assert/strict';

const { chromium } = await import(process.env.MX_PLAYWRIGHT_MODULE || 'playwright-core');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--mute-audio'],
});
const base = process.env.MX_AUDIT_BASE || 'http://127.0.0.1:4180';
// CC SeatManager + SeatPositionCaculator: 393×852, safe top 59, eight seats.
// Coordinates are measured from the full screen, including the status-bar area.
const ccAnchors = [
  [196.5, 746.927083333], [40.9375, 545.295340402],
  [40.9375, 416.721400670], [40.9375, 288.147460938],
  [196.5, 136.78125], [352.0625, 288.147460938],
  [352.0625, 416.721400670], [352.0625, 545.295340402],
];
const errors = [];
const baseline = new Map();
let cases = 0;
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < .1, `${label}: ${actual} / ${expected}`);

try {
  for (const mode of ['browser', 'ios', 'media']) {
    const context = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
    context.on('weberror', error => errors.push(error.error().message));
    await context.addInitScript(mode => {
      Object.defineProperty(navigator, 'standalone', { value: mode === 'ios', configurable: true });
      if (mode === 'media') {
        const original = window.matchMedia.bind(window);
        window.matchMedia = query => {
          const result = original(query);
          if (query === '(display-mode: standalone)') Object.defineProperty(result, 'matches', { value: true });
          return result;
        };
      }
    }, mode);
    const page = await context.newPage();
    for (const layout of ['original', 'classic', 'balanced', 'oval']) {
      for (const scene of ['empty', 'actions']) {
        const url = new URL('/tests/fixtures/home-screen-audit.html', base);
        url.search = new URLSearchParams({ layout, scene, seats: 8 }).toString();
        await page.goto(url.href);
        await page.locator('#audit-stage[data-ready=true][data-phase=table]').waitFor();
        // Exercise the same safe-area variables supplied by the H5 bridge.
        await page.addStyleTag({ content: ':root{--mx-safe-top:59px;--mx-safe-bottom:34px}' });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const actual = await page.evaluate(() => {
          const rect = element => {
            const r = element.getBoundingClientRect();
            return [r.x, r.y, r.width, r.height];
          };
          const table = document.querySelector('.mx-table');
          return {
            borderBottom: getComputedStyle(table).borderBottomWidth,
            navigation: rect(document.querySelector('.mx-navigation')),
            viewport: rect(document.querySelector('.mx-viewport')),
            navigationPosition: getComputedStyle(document.querySelector('.mx-navigation')).position,
            navigationHittable: [...document.querySelectorAll('.mx-navigation button')].every(button => {
              const r = button.getBoundingClientRect();
              return button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
            }),
            avatars: [...document.querySelectorAll('.mx-seat')].map(seat => {
              const r = seat.querySelector('.mx-avatar-fallback').getBoundingClientRect();
              return [r.x + r.width / 2, r.y + r.height / 2, r.width, r.height];
            }),
            fonts: [...document.querySelectorAll('.mx-player-name,.mx-stack,.mx-nav-button')].map(n => getComputedStyle(n).fontSize),
          };
        });
        const key = `${layout}/${scene}`;
        assert.equal(actual.navigationHittable, true, `${key}: menu must remain clickable inside the bottom safe area`);
        near(actual.navigation[1]+actual.navigation[3],852,`${key}: menu reaches the screen bottom`);
        if (mode === 'browser') baseline.set(key, actual);
        else {
          const old = baseline.get(key);
          assert.deepEqual(actual.fonts, old.fonts, `${key}: font sizes`);
          for (const [index, avatar] of actual.avatars.entries()) {
            near(avatar[2], old.avatars[index][2], `${key}: avatar width`);
            near(avatar[3], old.avatars[index][3], `${key}: avatar height`);
          }
          assert.deepEqual(actual, old, `${key}: display mode must not change geometry`);
        }
        if (layout === 'original') {
          assert.equal(actual.borderBottom, '0px');
          assert.equal(actual.navigationPosition, 'absolute');
          const navigation = [0, 798, 393, 54];
          actual.navigation.forEach((v, i) => near(v, navigation[i], `${key}: navigation`));
          const viewport = [0, 59, 393, 793];
          actual.viewport.forEach((v, i) => near(v, viewport[i], `${key}: menu must not consume a content track`));
          for (const [index, avatar] of actual.avatars.entries()) {
            near(avatar[0], ccAnchors[index][0], `${key}: seat ${index + 1} x`);
            near(avatar[1], ccAnchors[index][1], `${key}: seat ${index + 1} y`);
          }
        }
        cases++;
      }
    }
    console.log(`${mode}: eight component cases passed`);
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log(`${cases} home-screen/Safari component cases passed; CC anchors, navigation, avatar sizes and fonts verified`);
} finally {
  await browser.close();
}
