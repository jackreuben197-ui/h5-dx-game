// Run against a local DX web-mobile production bundle. Never contacts real APIs.
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
const { chromium } = await import(process.env.H5_PLAYWRIGHT_MODULE || 'playwright-core');
const base = new URL(process.env.H5_AUDIT_BASE || 'http://127.0.0.1:5196');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(base.hostname));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
try {
  for (const scenario of ['css', 'script', 'dependency', 'mount', 'ready']) {
    const context = await browser.newContext({ serviceWorkers:'block', viewport:{ width:390, height:844 } });
    await context.routeWebSocket('**/*', wire => wire.close());
    let body, build;
    await context.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.pathname.endsWith('/oss/upload/log')) {
        body = req.postDataBuffer();
        return route.fulfill({ json:{ code:0, data:'https://example.invalid/fixture.gz' } });
      }
      if (url.pathname.endsWith('/misc/report/feedback_question'))
        return route.fulfill({ json:{ code:0, data:{} } });
      if (url.origin !== base.origin || url.pathname.startsWith('/api/')) return route.abort();
      if (url.pathname.endsWith('/config.json')) {
        // Intentionally allow DX to fail before H5 restores its account.
        await new Promise(resolve => setTimeout(resolve, 450));
        return route.fulfill({json:{ isTest:false, baseApi:base.origin + '/api' }});
      }
      const match = url.pathname.match(/\/mx-client\/([0-9a-f]{16})\//);
      if (match) {
        build = match[1];
        const script = url.pathname.endsWith('/mx-game.js');
        if ((scenario === 'css' && url.pathname.endsWith('.css')) || (scenario === 'script' && script)
            || (scenario === 'dependency' && url.pathname.includes('/chunks/host-entry-')))
          return route.fulfill({status:404, body:'private-server-error'});
        if (scenario === 'mount' && script)
          return route.fulfill({ contentType:'application/javascript',
            body:'export function mountMxGame(){throw new Error("private-initialization-error")}' });
      }
      return route.continue();
    });
    await context.addInitScript(() => {
      localStorage.setItem('dzpk_h5_TOKEN', JSON.stringify('private-token'));
      localStorage.setItem('dzpk_h5_LOGIN_DATA', JSON.stringify({
        loginUserId:'testSceneUser', sessionToken:'private-token', isGuestAccount:false,
      }));
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const startup = scenario === 'ready'
      ? page.waitForFunction.bind(page, () => window.__CC_READY__ === true)
      : null;
    const failure = startup ? null : page.waitForEvent('console', msg => msg.text().includes('MX startup failed'));
    await page.goto(new URL('/?theme=dark#/mine/message-board', base).href, {waitUntil:'domcontentloaded'});
    if (startup) await startup();
    else await failure;
    await page.locator('.board-input').fill('private-message');
    await page.locator('.board-page .submit-btn').click();
    await page.waitForFunction(() => !document.querySelector('.board-input').value);
    assert.ok(body);
    const raw = gunzipSync(body.subarray(body.indexOf('\r\n\r\n')+4, body.lastIndexOf('\r\n--'))).toString();
    assert.doesNotMatch(raw, /private-|testSceneUser|https?:|mx-client\//);
    const rows = raw.trim().split('\n').map(line => JSON.parse(line));
    const samples = event => rows.filter(row => row.event === event).map(row => row.values);
    const [[hi, lo, count]] = samples('scene.start');
    assert.equal([hi,lo].map(n => n.toString(16).padStart(8, '0')).join(''), build);
    assert.ok(count > 0);
    const failed = samples('scene.failed');
    const bridge = samples('scene.bridge');
    assert.equal(bridge[0][0], 0);
    if (scenario === 'ready') {
      assert.equal(failed.length, 0);
      assert.deepEqual(samples('scene.step').map(v => v[0]), [2,3,4,5]);
      assert.equal(bridge.length, 2);
      assert.ok([1,2].includes(bridge[1][0]));
    } else {
      assert.equal(bridge.length, 1);
      assert.equal(failed.length, 1);
      assert.equal(failed[0][0], {css:1, script:2, dependency:2, mount:4}[scenario]);
      const scripts = rows.filter(row => row.event === 'scene.script');
      if (scenario === 'dependency' || scenario === 'script') {
        assert.equal(scripts[0].asset, 'mx-game.js');
        assert.equal(scripts[0].values[1], scenario === 'script' ? 404 : 200);
        assert.ok(scripts.length <= 4);
        if (scenario === 'dependency') {
          assert.ok(scripts.some(s => /^chunks\/host-entry-[\w-]+\.js$/.test(s.asset) && s.values[1] === 404),
            JSON.stringify(scripts));
        }
      } else assert.equal(scripts.length, 0);
      assert.ok(failed[0][2] >= 0 && failed[0][3] >= failed[0][2]);
      if (scenario === 'css') assert.ok(failed[0][4] >= 0);
    }
    console.log('OK', scenario, 'bridge', bridge, 'failed', failed);
    await context.close();
  }
} finally { await browser.close(); }
