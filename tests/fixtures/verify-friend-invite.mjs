const {chromium}=await import(process.env.MX_PLAYWRIGHT_MODULE||'playwright-core');
import assert from 'node:assert/strict';
const base=process.env.MX_AUDIT_BASE||'http://127.0.0.1:4180';
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--mute-audio']});
const context=await browser.newContext({permissions:['clipboard-read','clipboard-write']});
const page=await context.newPage();page.setDefaultTimeout(10000);
await page.addInitScript(()=>{navigator.clipboard.writeText=async text=>{window.copiedText=text;};});const results=[];
try{
for(const size of [{width:393,height:852},{width:320,height:500},{width:844,height:390}]){
 await page.setViewportSize(size);
 for(const layout of ['original','classic','balanced','oval']){
 await page.goto(`${base}/tests/fixtures/home-screen-audit.html?layout=${layout}&scene=friend-invite&seats=9`);
 await page.locator('#audit-stage[data-ready=true][data-phase=table]').waitFor();
 await page.evaluate(async()=>{document.querySelector('#audit-switch').remove();await Promise.race([document.fonts.ready,new Promise(r=>setTimeout(r,1000))]);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
 const b=page.locator('.mx-friend-invite');await b.waitFor({state:'visible'});
 assert.equal(await b.textContent(),'邀请码：0263815');
 const rect=await b.boundingBox();assert.ok(rect.y>=0&&rect.x>=0&&rect.x+rect.width<=size.width&&rect.y+rect.height<=size.height);
 const overlaps=await b.evaluate(el=>{const r=el.getBoundingClientRect();return [...document.querySelectorAll('.mx-avatar,.mx-avatar-fallback,.mx-player-name,.mx-board,.mx-pot,.mx-pool,.mx-room-info,.mx-chat-support,.mx-table-tools')].filter(n=>{const q=n.getBoundingClientRect(),s=getComputedStyle(n);return q.width&&q.height&&s.display!=='none'&&s.visibility!=='hidden'&&Math.min(r.right,q.right)-Math.max(r.left,q.left)>1&&Math.min(r.bottom,q.bottom)-Math.max(r.top,q.top)>1;}).map(n=>n.className)});
 assert.deepEqual(overlaps,[],`${layout} ${size.width}: invitation overlaps table content`);results.push({layout,size,rect});
 for(const position of [{x:2,y:rect.height/2},{x:rect.width/2,y:rect.height/2},{x:rect.width-2,y:rect.height/2}]){
 await page.mouse.click(rect.x+position.x,rect.y+position.y);assert.equal(await page.evaluate(()=>window.copiedText),'0263815');await page.locator('.mx-table-toast').filter({hasText:'复制成功'}).waitFor({state:'visible'});
 }
 assert.equal(await page.locator('.mx-jackpot-start').isVisible(),false);

 }
}
// Exercise the fallback when the async Clipboard API rejects.
await page.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error('unavailable')};document.execCommand=command=>{window.fallbackCopied=command;return true;};});
await page.locator('.mx-friend-invite').evaluate(n=>n.click());
await page.waitForFunction(()=>window.fallbackCopied==='copy');
await page.locator('.mx-table-toast').filter({hasText:'复制成功'}).waitFor({state:'visible'});
for(const layout of ['original','classic','balanced','oval']){
 await page.goto(`${base}/tests/fixtures/home-screen-audit.html?layout=${layout}&scene=jackpot&seats=9`);
 await page.locator('#audit-stage[data-ready=true][data-phase=table]').waitFor();
 await page.locator('.mx-jackpot-pool:not(.mx-friend-invite)').waitFor({state:'visible'});
 assert.equal(await page.locator('.mx-friend-invite').count(),0);
}
console.log(`${results.length} layout/viewport cases, 36 whole-pill clicks, clipboard fallback and 4 ordinary Jackpot layouts passed`);
}finally{await browser.close()}
