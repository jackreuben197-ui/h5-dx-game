import assert from 'node:assert/strict';const {chromium}=await import(process.env.MX_PLAYWRIGHT_MODULE||'playwright-core');
const base=process.env.MX_AUDIT_BASE||'http://127.0.0.1:4180';const b=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--mute-audio']});const p=await b.newPage({viewport:{width:440,height:782},isMobile:true,hasTouch:true});let n=0;
try{for(const mode of ['mixed','round'])for(const layout of ['original','classic','balanced','oval']){
await p.goto(`${base}/tests/fixtures/home-screen-audit.html?layout=${layout}&scene=media-voice&betting=${mode}&seats=8&hero=1`);await p.locator('#audit-stage[data-ready=true]').waitFor();
const m=await p.evaluate(()=>{
 const r=e=>{if(!e)return null;const a=e.getBoundingClientRect();return{x:a.x,y:a.y,w:a.width,h:a.height,r:a.right,b:a.bottom,cx:a.x+a.width/2,cy:a.y+a.height/2}};
 return{pot:r(document.querySelector('.mx-pot')),seats:[...document.querySelectorAll('.mx-seat')].map(e=>{
  const d=e.querySelector('.mx-dealer'),cover=e.querySelector('.mx-fold-cover');d.hidden=false;cover.hidden=false;
  const dr=r(d),cr=r(cover),left=Math.max(dr.x,cr.x),right=Math.min(dr.r,cr.r),top=Math.max(dr.y,cr.y),bottom=Math.min(dr.b,cr.b);
  let aboveCover=true;
  if(right>left&&bottom>top){
   // Include noninteractive artwork in hit testing to inspect the actual paint order.
   d.style.pointerEvents='auto';cover.style.pointerEvents='auto';
   const painted=document.elementsFromPoint((left+right)/2,(top+bottom)/2);
   aboveCover=painted.includes(d)&&(!painted.includes(cover)||painted.indexOf(d)<painted.indexOf(cover));
   d.style.removeProperty('pointer-events');cover.style.removeProperty('pointer-events');
  }
  return{id:e.dataset.seat,mine:e.classList.contains('mx-seat-mine'),avatar:r(e.querySelector('.mx-avatar-fallback')),d:dr,info:r(e.querySelector('.mx-player-info')),voice:r(e.querySelector('.mx-avatar-mic')),back:[...e.querySelectorAll('.mx-small-cards .mx-card-slot')].map(r),z:getComputedStyle(d).zIndex,aboveCover};
 })};
});
const overlap=(a,b)=>a&&b&&a.x<b.r-.1&&a.r>b.x+.1&&a.y<b.b-.1&&a.b>b.y+.1;
for(const s of m.seats){assert.ok(!overlap(s.d,s.info),`${layout}: dealer/stack seat ${s.id}`);assert.ok(!overlap(s.d,s.voice),`${layout}: dealer/voice seat ${s.id}`);for(const back of s.back)assert.ok(!overlap(s.d,back),`${layout}: dealer/back seat ${s.id}`);assert.ok(Number(s.z)>=12,`${layout}: dealer above identity seat ${s.id}`);assert.ok(s.aboveCover,`${layout}: dealer above fold cover seat ${s.id}`);}
if(layout==='oval'){const top=m.seats.find(s=>!s.mine&&s.avatar.cx>150&&s.avatar.cx<290);assert.ok(!overlap(top.d,m.pot),'oval top D/pot');}
if(process.env.MX_BETTING_SCREENSHOT_DIR)await p.screenshot({path:`${process.env.MX_BETTING_SCREENSHOT_DIR}/markers-${layout}-${mode}.png`});n++;
await p.goto(`${base}/tests/fixtures/home-screen-audit.html?layout=${layout}&scene=jackpot&betting=${mode}&seats=8&hero=1`);await p.locator('#audit-stage[data-ready=true]').waitFor();const jackpot=p.locator('.mx-jackpot-pool');await jackpot.waitFor({state:'visible'});await p.waitForTimeout(2200);const j=await jackpot.boundingBox(),pot=await p.locator('.mx-pot').boundingBox();assert.ok(j.y+j.height<pot.y-1,`${layout}: jackpot/pot ${j.y+j.height}/${pot.y}`);n++;
}console.log(`${n} marker/media and Jackpot cases passed`);}finally{await b.close();}
