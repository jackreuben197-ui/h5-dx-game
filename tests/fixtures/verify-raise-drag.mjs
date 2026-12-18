import assert from 'node:assert/strict';
const {chromium,webkit}=await import(process.env.MX_PLAYWRIGHT_MODULE||'playwright-core');
const base=process.env.MX_AUDIT_BASE||'http://127.0.0.1:4180';
const engine=process.env.MX_BROWSER==='webkit'?webkit:chromium;
const browser=await engine.launch(engine===chromium?{executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--mute-audio']}:{ });
let cases=0;
try{
 const page=await browser.newPage({viewport:{width:1100,height:1300},isMobile:true,hasTouch:true});
 const touch=engine===chromium?await page.context().newCDPSession(page):undefined;
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 for(const layout of ['original','balanced','oval','classic'])for(const [width,height] of [[320,400],[390,844],[1024,768]]){
  await page.goto(`${base}/tests/fixtures/layout-audit.html?`+new URLSearchParams({layout,scene:'actions',width,height}));
  await page.locator('#audit-stage[data-ready=true]').waitFor();
  await page.evaluate(async(layout)=>{
   const [{ActionControls},{TexasGamePersonalSettings},{makeAuditSnapshot}]=await Promise.all([
    import('/src/assets/style1/table/action-controls.ts'),import('/src/data/TexasGamePersonalSettings.ts'),import('/tests/fixtures/AuditScenarios.ts')]);
   const prefs=new TexasGamePersonalSettings();prefs.updateAppearance({layout});prefs.sliderSubmit='confirm';
   const sent=[],controls=new ActionControls(async(...args)=>{sent.push(args);},()=>{},{open(){},close(){}},undefined,prefs);
   const old=document.querySelector('.mx-operation');controls.root.style.cssText=old.style.cssText;old.replaceWith(controls.root);
   const state=makeAuditSnapshot({layout,scene:'actions',seats:9,hero:1,actor:1,dealer:1,cards:2,scale:100});state.presentation='live';
   controls.render(state);window.dragAudit={controls,prefs,state,sent};
  },layout);
  const open=()=>page.locator('.mx-operation-raise').click();
  const value=()=>page.locator('.mx-raise-range').evaluate(e=>({value:Number(e.value),max:Number(e.max)}));
  const drag=async(from,to,xOffset=0)=>{
   const r=await page.locator('.mx-raise-range').boundingBox();assert.ok(r&&r.height>0);
   const x=r.x+r.width/2+xOffset;
   await page.mouse.move(x,r.y+r.height*(1-from));await page.mouse.down();
   await page.mouse.move(x,r.y+r.height*(1-to),{steps:12});await page.mouse.up();
  };
  await open();
  assert.equal(await page.locator('.mx-raise-range').evaluate(e=>getComputedStyle(e).touchAction),'none');
  if(touch){
   const r=await page.locator('.mx-raise-range').boundingBox();
   const x=r.x+r.width/2;
   await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:r.y+r.height*.98}]});
   for(let step=1;step<=10;step++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:r.y+r.height*(.98-.978*step/10)}]});
   await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   const v=await value();assert.equal(v.value,v.max,`${layout} ${width}: touch drag must reach maximum`);
  }
  await drag(.02,1);let v=await value();assert.equal(v.value,v.max,`${layout} ${width}: top must reach maximum`);
  await drag(.98,0);v=await value();assert.equal(v.value,0);
  // The expanded hit area also accepts a grab beside the visible rail.
  const r=await page.locator('.mx-raise-range').boundingBox();await drag(.01,.7,r.width*.4);
  v=await value();assert.ok(v.value>0&&v.value<v.max);assert.equal(await page.evaluate(()=>dragAudit.sent.length),0);
  await page.locator('.mx-raise-confirm').click();assert.equal(await page.evaluate(()=>dragAudit.sent.length),1);
  await page.evaluate(()=>{const a=dragAudit;a.state={...a.state,handNum:a.state.handNum+1};a.controls.render(a.state);a.prefs.sliderSubmit='release';});
  await open();await drag(.01,1);
  if(layout==='original'){
   assert.equal(await page.evaluate(()=>dragAudit.sent.length),1);
   await page.locator('.mx-raise-confirm').click();
  }
  assert.equal(await page.evaluate(()=>dragAudit.sent.length),2);
  assert.equal(await page.evaluate(()=>dragAudit.sent.at(-1)[0]),'allin');
  cases++;
 }
 assert.deepEqual(errors,[]);console.log(`${cases} layout/viewport drag scenarios passed (${process.env.MX_BROWSER||'chromium'})`);
}finally{await browser.close();}
