import assert from 'node:assert/strict';const {chromium}=await import(process.env.MX_PLAYWRIGHT_MODULE||'playwright-core');
const base=process.env.MX_AUDIT_BASE||'http://127.0.0.1:4180';
const b=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--mute-audio']});const p=await b.newPage({viewport:{width:440,height:782},isMobile:true,hasTouch:true});
const near=(a,b,label)=>assert.ok(Math.abs(a-b)<.12,`${label}: ${a}/${b}`);let n=0;
try{for(const layout of ['original','classic','balanced','oval'])for(const mode of ['mixed','round'])for(const scale of layout==='original'?[100]:[90,100,110]){
const factor=scale/100;
await p.goto(`${base}/tests/fixtures/home-screen-audit.html?scale=${scale}&layout=${layout}&scene=actions&betting=${mode}&quick=5`);await p.locator('#audit-stage[data-ready=true]').waitFor();
const m=await p.evaluate(()=>{const rect=s=>{const e=document.querySelector(s),r=e.getBoundingClientRect(),c=getComputedStyle(e);return {x:r.x,y:r.y,w:r.width,h:r.height,font:parseFloat(c.fontSize),radius:c.borderRadius,image:c.backgroundImage};};return {avatar:rect('.mx-seat-mine .mx-avatar'),fold:rect('.mx-operation-fold'),raise:rect('.mx-operation-raise'),call:rect('.mx-operation-call'),quick:rect('.mx-quick-bet'),surface:rect('.mx-quick-design-surface'),card:rect('.mx-seat-mine .mx-card-slot'),info:rect('.mx-seat-mine .mx-player-info')};});
near(m.avatar.x,82.149929,layout+' avatar x');near(m.avatar.y,527.459694,layout+' avatar y');near(m.avatar.w,59.745403,layout+' avatar size');
near(m.raise.x,220-32.362095*factor,'raise x');near(m.raise.y,647.572849-32.362095*factor,'raise y');near(m.raise.w,64.72419*factor,'raise size');
near(m.fold.w,(mode==='mixed'?69.702972:64.72419)*factor,'fold width');near(m.fold.h,(mode==='mixed'?54.766621:64.72419)*factor,'fold height');near(m.fold.font,14.93635*factor,'fold font');
near(m.card.x,165.855728,'card x');near(m.card.y,530.571434,'card y');near(m.card.w,52.277225,'card width');near(m.card.h,73.437057,'card height');
near(m.quick.y,436.596893+32.362095-30.49505*factor,'shortcut y');
assert.match(m.surface.image,/linear-gradient\(/);near(m.surface.w,42.31966*factor,'quick source width');n++;
}
console.log(`${n} Figma reference geometry comparisons passed`);
}finally{await b.close();}
