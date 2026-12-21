import assert from 'node:assert/strict';

const {chromium}=await import(process.env.MX_PLAYWRIGHT_MODULE||'playwright-core');
const browser=await chromium.launch({
  executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args:['--mute-audio'],
});
const base=process.env.MX_AUDIT_BASE||'http://127.0.0.1:4180';
const errors=[];
let geometryCases=0,behaviorCases=0;
const overlaps=(a,b)=>a.x<b.x+b.width-.1&&a.x+a.width>b.x+.1&&a.y<b.y+b.height-.1&&a.y+a.height>b.y+.1;
const tick=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const invoke=(page,name)=>page.getByRole('button',{name,exact:true,includeHidden:true}).evaluate(button=>button.click());
async function load(page,layout,scene='actions',extra={}){
  await page.goto(`${base}/tests/fixtures/home-screen-audit.html?${new URLSearchParams({layout,scene,seats:9,...extra})}`);
  await page.locator('#audit-stage[data-ready=true][data-phase=table]').waitFor();
  await page.addStyleTag({content:'#audit-switch{display:none!important}'});
  await tick(page);
}
async function hand(page){
  return page.locator('.mx-seat-mine .mx-card-slot>.mx-card').evaluateAll(cards=>cards.map(card=>({
    value:Number(card.dataset.cardValue),label:card.getAttribute('aria-label'),
    rect:card.getBoundingClientRect().toJSON(),
  })));
}
try{
  const page=await browser.newPage({viewport:{width:440,height:782},isMobile:true,hasTouch:true});
  page.on('pageerror',e=>errors.push(e.message));
  const sizes=[[320,400],[320,500],[375,667],[440,440],[440,782],[393,852],[768,1024],[844,390],[1440,1024]];
  for(const layout of ['original','classic','balanced','oval'])for(const [index,[width,height]] of sizes.entries()){
    await page.setViewportSize({width,height});
    const placements={};
    for(const scene of ['actions','watch']){
      const label=`${layout}/${width}x${height}/${scene}`;
      await load(page,layout,scene,{hero:[1,4,9][index%3],cards:index%2?6:2,scale:110,long:1});
      if(width===393)await page.addStyleTag({content:':root{--mx-safe-top:59px;--mx-safe-bottom:34px}'});
      await tick(page);
      const measurements=await page.evaluate(()=>{
        const rect=node=>node.getBoundingClientRect().toJSON();
        const button=document.querySelector('.mx-hand-visibility');
        const selector='.mx-avatar-fallback,.mx-player-info,.mx-player-name,.mx-seat-win,.mx-card-slot,.mx-player-action,.mx-dealer';
        return {button:rect(button),hittable:button.contains(document.elementFromPoint(rect(button).x+rect(button).width/2,rect(button).y+rect(button).height/2)),
          obstacles:[...document.querySelectorAll(`.mx-seat :is(${selector}),.mx-settlement-watch,.mx-navigation`)]
            .filter(node=>node.getClientRects().length).map(node=>({name:`${node.closest('.mx-seat')?.dataset.seat??'table'}:${node.className}`,rect:rect(node)}))};
      });
      assert.ok(measurements.hittable,`${label}: switch hit target`);
      for(const obstacle of measurements.obstacles)assert.ok(!overlaps(measurements.button,obstacle.rect),`${label}: overlaps ${obstacle.name}`);
      placements[scene]=measurements.button;
      const fronts=await hand(page);
      const opponents=await page.locator('.mx-seat:not(.mx-seat-mine) .mx-card').evaluateAll(nodes=>nodes.map(n=>n.dataset.cardValue));
      assert.equal(await page.locator('.mx-hand-visibility').textContent(),'盖住手牌',`${label}: default`);
      await page.locator('.mx-hand-visibility').click();
      const backs=await hand(page);
      assert.ok(backs.every(card=>card.value===0&&card.label==='牌背'),`${label}: backs and accessible labels`);
      assert.deepEqual(backs.map(card=>card.rect),fronts.map(card=>card.rect),`${label}: card geometry`);
      assert.equal(await page.locator('.mx-hand-visibility').textContent(),'打开手牌');
      await page.locator('.mx-hand-visibility').click();
      assert.deepEqual(await hand(page),fronts,`${label}: restored cards`);
      assert.deepEqual(await page.locator('.mx-seat:not(.mx-seat-mine) .mx-card').evaluateAll(nodes=>nodes.map(n=>n.dataset.cardValue)),opponents,`${label}: opponents unchanged`);
      geometryCases++;
    }
    assert.ok(placements.actions.y>placements.watch.y,`${layout}/${width}x${height}: switch is lower without purchases`);
  }
  for(const layout of ['original','classic','balanced','oval']){
    await page.setViewportSize({width:440,height:782});
    await load(page,layout,'folded',{hero:4,actor:4});
    const toggle=page.locator('.mx-hand-visibility');
    const fronts=await hand(page);
    for(let i=0;i<3;i++){
      await toggle.click();await invoke(page,'重连快照');await tick(page);
      assert.equal(await toggle.getAttribute('aria-pressed'),'true');
      assert.ok((await hand(page)).every(card=>card.value===0));
      await toggle.click();assert.deepEqual(await hand(page),fronts);
    }
    await page.locator('.mx-seat-mine .mx-card-slot').first().click();
    assert.equal(await page.locator('.mx-seat-mine .mx-card-selected').count(),1);
    await toggle.click();
    await invoke(page,'读取座位');
    assert.equal(await page.locator('[data-audit-field=cards]').inputValue(),'14,29','covering preserves the actual hand');
    await page.locator('.mx-seat-mine .mx-card-slot').last().click();
    assert.equal(await page.locator('.mx-seat-mine .mx-card-selected').count(),0);
    await page.setViewportSize({width:844,height:390});await tick(page);
    assert.ok((await hand(page)).every(card=>card.value===0));
    await page.setViewportSize({width:440,height:782});await tick(page);
    await toggle.click();
    assert.equal(await page.locator('.mx-seat-mine .mx-card-selected').count(),1,'covered clicks preserve showdown selection');
    const edit=async cards=>{
      await page.locator('[data-audit-field=cards]').evaluate((input,value)=>{input.value=value;},cards);
      await invoke(page,'应用玩家元素');await tick(page);
    };
    await edit('14,0');assert.equal(await toggle.isVisible(),true);
    await toggle.click();assert.ok((await hand(page)).every(card=>card.value===0));
    await toggle.click();assert.deepEqual((await hand(page)).map(card=>card.value),[14,0]);
    await edit('0,0');assert.equal(await toggle.isVisible(),false);
    await edit('');assert.equal(await toggle.isVisible(),false);
    await edit('14,29');assert.equal(await toggle.textContent(),'盖住手牌');
    await toggle.click();await invoke(page,'重置发牌');
    assert.equal(await toggle.getAttribute('aria-pressed'),'false','new hand starts face up');
    await toggle.click();
    await page.waitForTimeout(1000);
    assert.ok((await hand(page)).every(card=>card.value===0),'pending deal cannot uncover cards');
    await page.locator('#audit-controls').getByRole('button',{name:'站起',exact:true,includeHidden:true}).evaluate(button=>button.click());await tick(page);
    assert.equal(await toggle.isVisible(),false,'observer has no hand switch');
    behaviorCases++;
  }
  // DX settlement: after dealing both remaining cards only the peek button remains.
  for(const [width,height,dealer,betting] of [[398,694,3,'round'],[398,694,8,'round'],[367,640,3,'mixed']]){
    await page.setViewportSize({width,height});
    await load(page,'classic','watch',{skin:'fishbase',seats:8,hero:1,dealer,betting});
    const toggle=page.locator('.mx-hand-visibility');
    const watch=page.locator('.mx-settlement-watch');
    const reveal=watch.locator('button').filter({hasText:'发发看'});
    const peek=watch.locator('button').filter({hasText:'偷偷看'});
    for(const remaining of [2,1,0]){
      await tick(page);
      const d=await toggle.boundingBox();
      assert.ok(Math.abs(d.x+d.width-width)<1,'DX hand switch stays on the right edge');
      assert.equal(await watch.locator('button:visible').count(),remaining);
      const obstacles=await page.locator('.mx-seat[data-seat="8"] :is(.mx-player-info,.mx-dealer):visible,.mx-navigation').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
      if(remaining){
        const w=await watch.boundingBox();
        assert.ok(Math.abs(w.x+w.width-width)<1 && d.y+d.height<w.y,'right-side controls are separate');
        assert.ok(obstacles.every(b=>!overlaps(b,w)),'purchase group clears dealer, balance and navigation');
      }
      assert.ok(obstacles.every(b=>!overlaps(b,d)),'switch clears dealer, balance and navigation');
      await toggle.click();
      assert.equal(await toggle.textContent(),'打开手牌');
      await toggle.click();
      assert.equal(await toggle.textContent(),'盖住手牌');
      if(remaining===2){await reveal.click();await tick(page);await reveal.click();}
      if(remaining===1)await peek.click();
      geometryCases++;
    }
  }
  assert.deepEqual(errors,[]);
  console.log(`${geometryCases} hand visibility geometry/round-trip cases and ${behaviorCases} lifecycle/animation/selection cases passed`);
}finally{await browser.close();}
