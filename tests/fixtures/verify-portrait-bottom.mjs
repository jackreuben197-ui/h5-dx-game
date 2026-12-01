import assert from 'node:assert/strict';
import sharp from 'sharp';
const {chromium}=await import(process.env.MX_PLAYWRIGHT_MODULE||'playwright-core');
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--mute-audio']});
const base=process.env.MX_AUDIT_BASE||'http://127.0.0.1:4180';
const near=(a,b,label)=>assert.ok(Math.abs(a-b)<.12,`${label}: ${a} / ${b}`);
// Existing 440×782 component positions, before extending the content into the safe area.
const design={
 classic:{avatar:[192.5,650,55,55],info:[189.002,704.998,61.996,17.999],cards:[138.75,567.827,162.5,73.333],dealer:[164.115,693.334,23.769,24.322],controls:[66,568.5,308,56],addTime:[0,598.594,56,45.5]},
 balanced:{avatar:[189.935,561.199,60.13,60.13],info:[190.993,706.794,58.015,14.603],cards:[155,627.028,130,58.667],dealer:[153.005,695.968,25.986,26.59],controls:[66,623.266,308,56],addTime:[0,598.609,56,45.5]},
 oval:{avatar:[193,565,54,54],info:[193.95,706.856,52.1,14.543],cards:[155,628.941,130,58.667],dealer:[154.332,692.058,23.337,23.879],controls:[66,618,308,56],addTime:[0,598.594,56,45.5]},
};
const errors=[],measurements=new Map();let cases=0,pixelCases=0;
async function measure(page){return page.evaluate(()=>{
 const rect=n=>{if(!n||!n.getClientRects().length)return null;const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height];};
 const hero=document.querySelector('.mx-seat-mine')||document.querySelector('.mx-seat[data-edge=bottom]');
 const selectors={avatar:'.mx-avatar-fallback',info:'.mx-player-info',cards:'.mx-hole-cards',dealer:'.mx-dealer',win:'.mx-seat-win'};
 const data=Object.fromEntries(Object.entries(selectors).map(([k,s])=>[k,rect(hero.querySelector(s))]));
 for(const [k,s] of Object.entries({chat:'.mx-chat-button',addTime:'.mx-add-time',watch:'.mx-settlement-watch',controls:'.mx-operation',navigation:'.mx-navigation',viewport:'.mx-viewport'}))data[k]=rect(document.querySelector(s));
 data.bet=rect(document.querySelector(`.mx-seat-bets[data-seat="${hero.dataset.seat}"] .mx-seat-bet`));
 data.navigationClickable=[...document.querySelectorAll('.mx-navigation button')].every(n=>{const r=n.getBoundingClientRect();return n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
 return data;
});}
async function checkWinPixels(page,r,label){
 const {data,info}=await sharp(await page.screenshot()).removeAlpha().raw().toBuffer({resolveWithObject:true});
 const purple=(x,y)=>{const i=(Math.floor(y)*info.width+Math.floor(x))*info.channels;return data[i]>80&&data[i]>data[i+1]+15&&data[i+2]>data[i+1]+45;};
 const [x,y,w,h]=r;
 assert.ok(purple(x+w/2,y+1.5)&&purple(x+w/2,y+h-1.5),`${label}: top/bottom of win texture must remain visible over menu`);
 for(const cx of [x+1,x+w-1.5])for(const cy of [y+1,y+h-1.5])assert.equal(purple(cx,cy),false,`${label}: all four rounded corners remain visible`);
 pixelCases++;
}
try{
 const page=await browser.newPage({viewport:{width:440,height:782},isMobile:true,hasTouch:true});
 page.on('pageerror',e=>errors.push(e.message));
 for(const size of [{id:'design',width:440,height:782,top:0,bottom:0},{id:'short',width:393,height:818,top:59,bottom:0},{id:'home',width:393,height:852,top:59,bottom:34},{id:'tall',width:393,height:926,top:59,bottom:34}]){
  await page.setViewportSize({width:size.width,height:size.height});
  for(const layout of ['classic','balanced','oval'])for(const scene of ['actions','no-cards','settlement','settlement-observer','early-win-flop','watch']){
   const key=`${layout}/${scene}`;
   // The pixel checks below sample the purple style1 settlement texture.
   await page.goto(`${base}/tests/fixtures/home-screen-audit.html?${new URLSearchParams({skin:'style1',layout,scene,seats:9,hero:4,dealer:4})}`);
   await page.locator('#audit-stage[data-ready=true][data-phase=table]').waitFor();
   await page.addStyleTag({content:`:root{--mx-safe-top:${size.top}px;--mx-safe-bottom:${size.bottom}px}#audit-switch{display:none!important}`});
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const a=await measure(page),label=`${size.id}/${key}`;
   near(a.navigation[1]+a.navigation[3],size.height,`${label}: menu bottom`);
   near(a.viewport[1]+a.viewport[3],size.height,`${label}: no old menu clipping track`);
   assert.ok(a.navigationClickable,`${label}: navigation hit targets`);
   if(size.id==='design'){
    if(scene==='actions')for(const [k,r] of Object.entries({...design[layout],chat:[24.188,661.016,43.328,60]}))r.forEach((v,i)=>near(a[k][i],v,`${label}: ${k}[${i}]`));
    if(scene==='watch')[380,582.5,60,89.5].forEach((v,i)=>near(a.watch[i],v,`${label}: watch[${i}]`));
   }
   if(size.id==='home'){
    const old=measurements.get(`short/${key}`);
    for(const k of ['avatar','info','cards','dealer','controls','bet','addTime','watch'])if(old[k]&&a[k]){
     near(a[k][1]-old[k][1],34,`${label}: ${k} follows added height`);
     for(const i of [0,2,3])near(a[k][i],old[k][i],`${label}: ${k} keeps x/size`);
    }
    assert.ok(a.chat[1]>old.chat[1]+30,`${label}: chat follows added height`);
   }
   if(size.id==='tall'&&scene!=='settlement-observer'){
    const old=measurements.get(`home/${key}`);
    for(const k of ['avatar','info','cards'])if(old[k]&&a[k]){
     const movement=a[k][1]-old[k][1];
     // The classic profile can switch from the menu clamp to its proportional anchor.
     assert.ok(movement>60&&movement<75,`${label}: ${k} follows height without leaving a large bottom gap (${movement})`);
    }
   }
   if(layout==='classic'&&a.win)await checkWinPixels(page,a.win,label);
   measurements.set(`${size.id}/${key}`,a);cases++;
  }
 }
 assert.deepEqual(errors,[]);
 console.log(`${cases} portrait component cases passed; 440×782 anchors, taller home-screen spacing, hero seat 4 and menu clicks; ${pixelCases} classic result corner checks`);
}finally{await browser.close();}
