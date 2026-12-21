import assert from 'node:assert/strict';
const {chromium}=await import(process.env.MX_PLAYWRIGHT_MODULE||'playwright-core');
const base=process.env.MX_AUDIT_BASE||'http://127.0.0.1:4180';
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--mute-audio']});
const page=await browser.newPage({viewport:{width:440,height:782},isMobile:true,hasTouch:true});
const errors=[];page.on('pageerror',e=>errors.push(e.message));let cases=0;
const measure=()=>page.evaluate(()=>{
 const rect=n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,cx:r.x+r.width/2,cy:r.y+r.height/2,b:r.bottom,r:r.right};};
 const read=s=>rect(document.querySelector(s));
 const hand=[...document.querySelectorAll('.mx-seat-mine .mx-card-slot')].map(rect);
 const buttons=['fold','raise','call'].map(v=>{const e=document.querySelector('.mx-operation-'+v),r=rect(e);return {...r,hit:e.contains(document.elementFromPoint(r.cx,r.cy)),radius:getComputedStyle(e).borderRadius};});
 return {hand,buttons,avatar:read('.mx-seat-mine .mx-avatar'),quick:[...document.querySelectorAll('.mx-quick-bet')].map(rect),nav:read('.mx-navigation')};
});
try{
 for(const [width,height] of [[440,782],[375,500],[320,400]])for(const layout of ['original','classic','balanced','oval'])for(const mode of ['mixed','round'])for(const scale of layout==='original'?[100]:[90,100,110]){
  await page.setViewportSize({width,height});
  const url=`${base}/tests/fixtures/home-screen-audit.html?layout=${layout}&scene=actions&betting=${mode}&scale=${scale}`;
  const results=[];
  for(const quick of [3,5]){
   await page.goto(url+`&quick=${quick}`);await page.locator('#audit-stage[data-ready=true][data-phase=table]').waitFor();
   const m=await measure();results.push(m);const label=`${layout}/${mode}/${width}/${scale}/${quick}`;
   assert.equal(m.quick.length,quick,label);
   assert.ok(m.quick.every(r=>Math.abs(r.cy-m.quick[0].cy)<.2),label+' horizontal shortcuts');
   assert.ok(m.buttons.every(r=>r.hit&&r.b<m.nav.y),label+' action hit targets');
   assert.ok(m.hand[0].x>m.avatar.r,label+' avatar outside hand');
   assert.ok(m.hand.every(r=>r.b<m.buttons[1].y),label+' cards above raise');
   cases++;
  }
  assert.deepEqual(results[0].buttons,results[1].buttons,'3/5 actions stable');assert.deepEqual(results[0].avatar,results[1].avatar);
  for(let i=0;i<3;i++)assert.ok(Math.abs(results[0].quick[i].cx-results[1].quick[i+1].cx)<.1,'middle three slots');
 }
 console.log(JSON.stringify({cases,errors}));assert.deepEqual(errors,[]);
 await page.setViewportSize({width:440,height:782});await page.goto(`${base}/tests/fixtures/home-screen-audit.html?layout=balanced&scene=actions&betting=mixed&quick=5`);await page.locator('#audit-stage[data-ready=true]').waitFor();
 const raise=page.locator('.mx-operation-raise'),before=await raise.boundingBox();await raise.click();const confirm=await page.locator('.mx-raise-confirm').boundingBox();for(const k of ['x','y','width','height'])assert.ok(Math.abs(before[k]-confirm[k])<.2,'confirmation follows raise');

 await page.keyboard.press('Escape');
 await page.goto(`${base}/tests/fixtures/home-screen-audit.html?layout=balanced&scene=settings-quick&betting=mixed`);
 await page.locator('#audit-stage[data-ready=true]').waitFor();
 for(const [name,mode] of [['全圆布局','round'],['原始布局','original'],['方圆布局','mixed']]){
  const button=page.getByRole('button',{name,exact:true});await button.click();
  assert.equal(await page.locator('.mx-table').getAttribute('data-betting-layout'),mode);
  assert.equal(await button.getAttribute('aria-pressed'),'true');
 }
}finally{await browser.close();}
