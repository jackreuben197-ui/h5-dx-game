import assert from 'node:assert/strict';

const { chromium } = await import(process.env.MX_PLAYWRIGHT_MODULE || 'playwright-core');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--mute-audio'],
});
const base = process.env.MX_AUDIT_BASE || 'http://127.0.0.1:4180';
const baseline = new Map(), errors = [];
let cases = 0;

try {
  for (const broken of [false, true]) {
    const context = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
    context.on('weberror', error => errors.push(error.error().message));
    if (broken) await context.addInitScript(() => {
      // Reproduce WebKit's accepted zoom syntax with unscaled text geometry.
      // Only affect the compatibility probe; the real table must use transform.
      const rect = Element.prototype.getBoundingClientRect;
      Element.prototype.getBoundingClientRect = function () {
        const result = rect.call(this), parent = this.parentElement;
        if (this.tagName === 'SPAN' && parent?.style.left === '-10000px' && parent.style.zoom === '0.25')
          return new DOMRect(result.x, result.y, result.width * 4, result.height * 4);
        return result;
      };
    });
    const page = await context.newPage();
    for (const size of [{ width: 393, height: 852 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(size);
      for (const layout of ['original', 'classic', 'balanced', 'oval']) {
        const url = new URL('/tests/fixtures/home-screen-audit.html', base);
        url.search = new URLSearchParams({ layout, scene: 'figma', seats: 8 }).toString();
        await page.goto(url.href);
        await page.locator('#audit-stage[data-ready=true][data-phase=table]').waitFor();
        await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        });
        const measured = await page.evaluate(() => {
          const stage = document.querySelector('.mx-stage');
          const textSize = selector => {
            const node = [...document.querySelectorAll(selector)].find(element => element.getBoundingClientRect().width > 0 && element.textContent?.trim()), range = document.createRange();
            range.selectNodeContents(node);
            const r = range.getBoundingClientRect();
            return { width: r.width, height: r.height, text: node.textContent };
          };
          const avatar = document.querySelector('.mx-avatar-fallback').getBoundingClientRect();
          return {
            zoom: stage.style.zoom, transform: stage.style.transform,
            textAdjust: getComputedStyle(stage).webkitTextSizeAdjust,
            avatar: [avatar.width, avatar.height],
            pot: textSize('.mx-pot'), name: textSize('.mx-player-name'),
            probesLeft: [...document.querySelectorAll('div')].some(node => node.style.left === '-10000px'),
          };
        });
        const key = `${layout}/${size.width}x${size.height}`;
        assert.equal(measured.probesLeft, false, `${key}: remove the measurement probe`);
        assert.equal(measured.textAdjust, '100%');
        for (const label of ['pot', 'name']) assert.ok(measured[label].width > 0 && measured[label].height > 0, `${key}: ${label} must be visible`);
        if (!broken) {
          assert.notEqual(measured.zoom, '');
          assert.equal(measured.transform, 'none');
          baseline.set(key, measured);
        } else {
          assert.equal(measured.zoom, '', `${key}: do not use zoom with broken text scaling`);
          assert.match(measured.transform, /^scale\(/);
          const expected = baseline.get(key);
          for (const label of ['pot', 'name']) {
            assert.equal(measured[label].text, expected[label].text);
            for (const axis of ['width', 'height'])
              assert.ok(Math.abs(measured[label][axis] - expected[label][axis]) < .75,
                `${key}: ${label} ${axis} ${measured[label][axis]} / ${expected[label][axis]}`);
          }
          measured.avatar.forEach((value, i) => assert.ok(Math.abs(value - expected.avatar[i]) < .1));
        }
        if (layout === 'original' && size.width === 393)
          await page.screenshot({ path: `/tmp/mx-stage-font-${broken ? 'fallback' : 'normal'}.png` });
        cases++;
      }
    }
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log(`Passed ${cases} browser cases: four layouts, portrait/landscape, normal zoom and simulated iOS text scaling failure.`);
} finally {
  await browser.close();
}
