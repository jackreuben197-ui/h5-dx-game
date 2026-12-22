import assert from 'node:assert/strict';
import { assertRaisePosition } from './assert-raise-position.mjs';
const { chromium } = await import(process.env.MX_PLAYWRIGHT_MODULE || 'playwright-core');
const base = process.env.MX_AUDIT_BASE || 'http://127.0.0.1:4180';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--mute-audio'] });
try {
  const page = await browser.newPage({ isMobile: true, hasTouch: true });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const slider = page.locator('.mx-raise-range');
  const confirm = page.locator('.mx-raise-confirm');
  const sent = page.locator('#audit-log li').filter({hasText:'本地操作成功'});
  const open = async (layout, betting, submit) => {
    const q = new URLSearchParams({skin:'fishbase', scene:'actions', layout, betting, submit});
    await page.goto(base + '/tests/fixtures/home-screen-audit.html?' + q);
    await page.locator('#audit-stage[data-ready=true][data-phase=table]').waitFor();
    assert.equal(await page.locator('.mx-table').getAttribute('data-betting-layout'), betting);
  };
  let cases = 0;
  for (const [layout,width,height] of [['original',320,400],['classic',390,844],['balanced',440,782],['oval',375,667]]) {
    await page.setViewportSize({width,height});
    for (const betting of ['original','round','mixed']) {
      for (const submit of ['confirm','release']) {
        await open(layout,betting,submit);
        if (submit === 'confirm') await assertRaisePosition(page);
        else await page.locator('.mx-operation-raise').click();
        assert.equal(await confirm.isVisible(),submit === 'confirm');
        const r = await slider.boundingBox();
        assert.ok(r.width >= 59 && r.height > 80 && r.y > 0 && r.y+r.height <= height);
        const x = r.x + r.width / 2;
        const amount = page.locator('.mx-raise-value');
        assert.ok(await amount.isVisible());
        assert.equal(await page.locator('.mx-raise-percent').textContent(),'0%');
        assert.equal(await slider.inputValue(),'0');
        // Tap alone must never submit. Cancelling must not leave the table dimmed.
        await page.mouse.click(x, r.y+r.height*.65);
        assert.equal(await sent.count(),0);
        await page.mouse.move(x,r.y+r.height*.8);
        await page.mouse.down();
        await page.mouse.move(x,r.y+r.height*.3,{steps:3});
        await page.keyboard.press('Escape');
        await page.mouse.up();
        assert.equal(await sent.count(),0);
        assert.equal(await page.locator('.mx-raise-dragging').count(),0);
        await page.locator('.mx-operation-raise').click();
        await page.mouse.move(x+23,r.y+r.height-8);
        await page.mouse.down();
        await page.mouse.move(x+23,r.y+r.height/2,{steps:3});
        assert.equal(await page.locator('.mx-raise-dragging').count(),1);
        assert.equal(await page.locator('.mx-raise-percent').textContent(),'50%');
        const knob = await page.locator('.mx-raise-thumb').boundingBox();
        const percent = await page.locator('.mx-raise-percent').boundingBox();
        assert.ok(Math.abs(knob.width-44)<1 && Math.abs(knob.height-44)<1);
        assert.ok(Math.abs(knob.y+knob.height/2-r.y-r.height/2)<1);
        assert.ok(percent.x+percent.width<knob.x && Math.abs(percent.y+percent.height/2-knob.y-knob.height/2)<1);
        assert.ok((await amount.boundingBox()).x >= r.x+r.width);
        assert.equal(await sent.count(),0);
        if (submit === 'release') await page.mouse.move(x,r.y+1,{steps:3});
        await page.mouse.up();
        if (submit === 'confirm') {
          assert.equal(await sent.count(),0);
          assert.equal(await page.locator('.mx-raise-dragging').count(),0);
          assert.equal(await page.locator('.mx-raise-confirm-value').textContent(),await amount.textContent());
          await confirm.click();
        }
        await sent.first().waitFor({state:'attached'});
        assert.equal(await sent.count(),1);
        assert.equal(await sent.first().textContent(), '本地操作成功：'+(submit==='confirm'?'加注':'全下'));
        assert.equal(await slider.isVisible(),false);
        cases++;
      }
    }
    console.log(layout, cases);
  }
  await page.setViewportSize({width:1280,height:760});
  await open('balanced','original','confirm');
  assert.equal(await page.locator('.mx-table').getAttribute('data-orientation'),'landscape');
  await assertRaisePosition(page);
  assert.equal(await page.locator('.mx-raise-confirm-value').isVisible(),false);
  await slider.press('End');
  assert.ok(await page.locator('.mx-raise-chip').isVisible());
  assert.deepEqual(errors,[]);
  console.log(cases,'DX portrait cases and landscape check passed');
} finally {
  await browser.close();
}
