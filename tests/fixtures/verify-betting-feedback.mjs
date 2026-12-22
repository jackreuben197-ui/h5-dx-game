import assert from 'node:assert/strict';const {chromium}=await import(process.env.MX_PLAYWRIGHT_MODULE||'playwright-core');
const base=process.env.MX_AUDIT_BASE||'http://127.0.0.1:4180';
const b=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--mute-audio']});const p=await b.newPage({viewport:{width:440,height:782},isMobile:true,hasTouch:true});
const near=(a,b,label,t=.15)=>assert.ok(Math.abs(a-b)<t,`${label}: ${a}/${b}`);let cases=0;
try{
 for(const layout of ['balanced','oval','classic'])for(const mode of ['mixed','round'])for(const scale of [90,100,110]){
 await p.goto(`${base}/tests/fixtures/home-screen-audit.html?layout=${layout}&scene=acting-self&betting=${mode}&scale=${scale}&quick=5&seats=8&hero=5`);await p.locator('#audit-stage[data-ready=true]').waitFor();
 const data=await p.evaluate(()=>{const rect=s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,r:r.right,b:r.bottom};};return {top:rect('.mx-seat[data-seat="1"] .mx-avatar'),card:rect('.mx-public-slot .mx-card'),pot:rect('.mx-pot'),pool:rect('.mx-pool-main'),info:rect('.mx-room-info'),fold:rect('.mx-operation-fold'),timer:rect('.mx-operation-fold>.mx-seat-timer'),texture:rect('.mx-operation-fold .mx-seat-timer-texture'),quick:rect('.mx-quick-bet'),hand:rect('.mx-seat-mine .mx-card-slot')};});
 for(const key of ['x','y','w','h'])near(data.timer[key],data.fold[key],`${layout}/${mode}/${scale}: timer ${key}`);
 for(const key of ['x','y','w','h'])near(data.texture[key],data.fold[key],`${layout}/${mode}/${scale}: texture ${key}`);
 if(scale===100){
  // DX retains the fishbase 66/65px opponent frames.
  near(data.top.y,{balanced:81.16,oval:91.11,classic:68.9}[layout],'top avatar');
  near(data.card.y,layout==='classic'?219.5:249.5,'community top');
  near(data.pot.y,layout==='classic'?361:layout==='oval'?173.6:169.6,'pot top');
  near(data.info.y+data.info.h/2,layout==='classic'?334.05:388.05,'info center');
  near(data.hand.y,530.571434,'hand unchanged');near(data.quick.y,438.464938,'quick unchanged');
 }
 cases++;
 if(process.env.MX_BETTING_SCREENSHOT_DIR&&layout==='balanced'&&scale===100)await p.screenshot({path:`${process.env.MX_BETTING_SCREENSHOT_DIR}/${mode}.png`});
 }
 await p.goto(`${base}/tests/fixtures/home-screen-audit.html?layout=balanced&scene=raise&betting=mixed`);await p.locator('#audit-stage[data-ready=true]').waitFor();const r=await p.locator('.mx-raise-range').boundingBox();await p.mouse.click(r.x+r.width/2,r.y+r.height/2);
 const value=p.locator('.mx-raise-value');
 assert.ok(await value.isVisible());
 assert.equal(await value.textContent(),await p.locator('.mx-raise-confirm-value').textContent());
 assert.ok((await value.boundingBox()).x>r.x+r.width,'amount on the right');
 if(process.env.MX_BETTING_SCREENSHOT_DIR)await p.screenshot({path:`${process.env.MX_BETTING_SCREENSHOT_DIR}/raise.png`});
 console.log(`${cases} countdown and center layout cases passed; raise amounts match`);
}finally{await b.close();}
