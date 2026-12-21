import assert from 'node:assert/strict';
const {chromium}=await import(process.env.MX_PLAYWRIGHT_MODULE||'playwright-core');
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--mute-audio']});
const page=await browser.newPage({viewport:{width:440,height:782},isMobile:true,hasTouch:true});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
 await page.goto(`${process.env.MX_AUDIT_BASE||'http://127.0.0.1:4180'}/tests/fixtures/home-screen-audit.html?scene=acting-self`);
 await page.locator('#audit-stage[data-ready=true]').waitFor();
 await page.evaluate(async()=>{
  const [{BuyInController},{BuyInView},{TableConfirmDialog},{partnerMode}]=await Promise.all([
   import('/src/logic/BuyInController.ts'),import('/src/assets/style1/table/components/BuyInView/BuyInView.ts'),
   import('/src/assets/style1/table/components/TableConfirmDialog/TableConfirmDialog.ts'),import('/src/host/PartnerMode.ts')]);
  const stage=document.querySelector('#audit-stage');stage.replaceChildren();stage.classList.add('mx-game');
  const {StringHelper}=await import('/src/logic/StringHelper.ts');
  const state=window.buyinAudit={balance:123456,calls:0,partnerMode,format:StringHelper.GetLongStringLocale};
  const c=new BuyInController({prepare:async()=>({id:++state.calls,mode:'add',seat:4,roomName:'测试',smallBlind:10,min:100,max:1000,step:100,wallets:[{club_id:1,gold:state.balance,club_name:'测试钱包'}],canAuto:false,security:{}})});
  const confirm=new TableConfirmDialog();
  const v=new BuyInView(c,{diamondPurchase:{},config:{global:{isChannelDiamondFreeMode:false}}},confirm);
  v.root.dataset.audit='buyin';v.onFrameResize(440,782);stage.append(v.root,confirm.root);
  const open=document.createElement('button');open.textContent='打开带入';open.id='audit-open-buyin';open.onclick=()=>void c.open(0);stage.append(open);
  state.c=c;state.v=v;
 });
 const overlay=page.locator('[data-audit=buyin]');
 for(const partner of [false,true]){
  await page.evaluate(partner=>{const s=window.buyinAudit;partner?s.partnerMode.set({partnerId:1,hideRecharge:true,hideDiamond:true},()=>{}):s.partnerMode.clear();},partner);
  for(let i=0;i<3;i++){
   await page.evaluate(i=>{window.buyinAudit.balance=123456+i*100000;},i);
   await page.locator('#audit-open-buyin').click();await overlay.waitFor({state:'visible'});
   assert.equal(await overlay.locator('.mx-buyin-panel').getAttribute('data-step'),'amount');
   const expected=await page.evaluate(()=>window.buyinAudit.format(window.buyinAudit.balance));
   assert.ok((await overlay.locator('.mx-buyin-details').innerText()).includes(expected));
   assert.equal(await overlay.locator('.mx-buyin-tabs').isVisible(),!partner);
   if(i===1){await overlay.locator('.mx-buyin-slider').focus();await page.keyboard.press('Escape');}else await overlay.click({position:{x:2,y:2}});
   await overlay.waitFor({state:'hidden'});
  }
 }
 assert.equal(await page.evaluate(()=>window.buyinAudit.calls),6);assert.deepEqual(errors,[]);
 console.log('6 browser reopen/balance cases passed, including partner recharge hiding, backdrop and Escape close');
}finally{await browser.close();}
