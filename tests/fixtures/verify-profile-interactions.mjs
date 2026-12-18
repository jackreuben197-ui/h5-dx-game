const skin = process.env.MX_AUDIT_SKIN || 'style1';
const base = process.env.MX_AUDIT_URL || 'http://127.0.0.1:5173';
import {mkdir} from 'node:fs/promises';
const out = process.env.MX_OUTPUT_DIR || 'docs/qa/product-2026-11-19';
await mkdir(out,{recursive:true});
import assert from 'node:assert/strict';const {chromium}=await import(process.env.MX_PLAYWRIGHT_MODULE||'playwright-core');const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});let passed=0;
async function checkFishbaseControls(panel, {mute = false, audio = true, video = true} = {}) {
  const buttons = panel.locator('.mx-player-media button');
  const styles = await panel.locator('.mx-player-profile-controls button').evaluateAll(async nodes => {
    await Promise.all(nodes.flatMap(node => node.getAnimations({subtree:true}).map(a => a.finished)));
    return nodes.map(node => {
      const css = getComputedStyle(node);
      return {kind:node.dataset.profileToggle, bg:css.backgroundColor, image:css.backgroundImage,
        color:css.color, radius:css.borderRadius, height:node.getBoundingClientRect().height};
    });
  });
  assert.equal(styles.length, 5);
  assert.deepEqual(styles.slice(2).map(s => s.kind), ['mute', 'audio', 'video']);
  for (const style of styles) {
    const active = style.kind ? {mute, audio, video}[style.kind] : true;
    assert.equal(style.bg, active ? 'rgb(250, 43, 75)' : 'rgba(40, 44, 52, 0.82)', style.kind);
    assert.equal(style.color, active ? 'rgb(255, 255, 255)' : 'rgb(212, 215, 222)');
    assert.equal(style.image, 'none');
    assert.equal(style.radius, styles[0].radius);
    assert.equal(style.height, styles[0].height);
  }
  const icons = buttons.locator('img');
  assert.equal(await icons.count(), 2);
  await icons.evaluateAll(nodes => Promise.all(nodes.map(icon => icon.decode())));
}
try{const p=await browser.newPage({viewport:{width:900,height:1000}});for(const width of [320,375]){const open=async()=>{await p.goto(`${base}/tests/fixtures/layout-audit.html?skin=${encodeURIComponent(skin)}&scene=profile-admin&layout=classic&actor=2&width=${width}&height=812`);await p.locator('#audit-stage[data-ready=true]').waitFor();await p.locator('.mx-player-profile-prop').first().waitFor();};await open();const panel=p.locator('.mx-player-profile-overlay');assert.equal(await panel.locator('.mx-player-profile-prop-cost').count(),12);passed++;
const mediaButtons = panel.locator('.mx-player-media button');
assert.equal(await mediaButtons.count(), 2);
if (skin === 'fishbase') await checkFishbaseControls(panel);
for (const [index, button] of (await mediaButtons.all()).entries()) {
  const before = await button.innerText();
  await button.click();
  await panel.getByRole('button', {name:before, exact:true}).waitFor({state:'hidden'});
  assert.notEqual(await button.innerText(), before);
  if (skin === 'fishbase') await checkFishbaseControls(panel, {audio:false, video:index === 0});
  passed++;
}
await panel.locator('.mx-player-profile-remark').click();await panel.locator('input').fill('离线验收备注');await panel.locator('input').press('Enter');await p.waitForFunction(()=>document.querySelector('.mx-player-profile-remark')?.textContent?.includes('离线验收备注'));passed++;
await panel.locator('.mx-record-footer button').nth(2).click();await panel.locator('.mx-player-profile-gift-choice').first().click();await p.waitForFunction(()=>document.querySelector('.mx-player-profile-overlay').hidden);assert.match(await p.locator('#audit-log').innerText(),/本地赠钻/);passed++;
await open();await panel.getByRole('button',{name:'禁言',exact:true}).click();await panel.getByRole('button',{name:'取消禁言',exact:true}).waitFor();passed++;
if (skin === 'fishbase') {
  await checkFishbaseControls(panel, {mute:true});
  await panel.getByRole('button',{name:'取消禁言',exact:true}).click();
  await panel.getByRole('button',{name:'禁言',exact:true}).waitFor();
  await checkFishbaseControls(panel);
  await mediaButtons.first().click();
  await checkFishbaseControls(panel, {audio:false});
  await mediaButtons.first().click();
  await checkFishbaseControls(panel);
  passed++;
}
const frame=await panel.locator('.mx-record-panel').boundingBox(),stage=await p.locator('#audit-stage').boundingBox();assert.ok(frame.x>=stage.x&&frame.x+frame.width<=stage.x+stage.width&&frame.y>=stage.y&&frame.y+frame.height<=stage.y+stage.height);passed++;
await p.locator('#audit-stage').screenshot({path:`${out}/profile-interaction-${width}.png`});}}
finally{await browser.close();}console.log(passed+' 项资料交互检查通过');
