import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.MX_PLAYWRIGHT_MODULE||'playwright-core');
const base=process.env.MX_AUDIT_URL||'http://127.0.0.1:4179';
const output='docs/qa/player-profile-stats';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.MX_CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--mute-audio']});
const errors=[];let checks=0;
try{
 const page=await browser.newPage({viewport:{width:1500,height:1200}});
 if(process.env.MX_I18N_RUNTIME)await page.addInitScript({path:process.env.MX_I18N_RUNTIME});
 page.on('pageerror',error=>errors.push(error.message));
 const load=async(width,height,locale='zh_CN',scene='profile-admin')=>{
  await page.goto(`${base}/tests/fixtures/layout-audit.html?`+new URLSearchParams({scene,layout:'classic',actor:'2',width:String(width),height:String(height),locale,orientation:width>height?'auto':'portrait'}));
  await page.locator('#audit-stage[data-ready=true]').waitFor();
  await page.locator('.mx-player-profile-stat').first().waitFor();
 };
 const expected=['12','98','1 小时','45%','—','20%','3.0','31%','4.5%','60%','33.3%','0%'];
 for(const [width,height,locale]of [[320,500,'zh_CN'],[375,812,'zh_CN'],[440,782,'zh_CN'],[1440,1024,'zh_CN'],[375,812,'zh_TW'],[320,500,'en'],[375,812,'en'],[320,500,'pt']]){
  await load(width,height,locale);
  const panel=page.locator('.mx-player-profile-overlay');
  const duration=locale==='zh_CN'?'1 小时':locale==='zh_TW'?'1 小時':locale==='en'?'1 Hours':'1 Horas';
  assert.deepEqual(await panel.locator('.mx-player-profile-stat strong').allTextContents(),expected.map((value,index)=>index===2?duration:value));
  if(locale==='zh_CN')assert.deepEqual(await panel.locator('.mx-player-profile-stat span').allTextContents(),['总局数','总手数','总时长','长牌入池率','短牌入池率','翻前加注率','AF','入池胜率','本桌入池率','弃牌率','摊牌率','摊牌胜率']);
  if(process.env.MX_I18N_RUNTIME)assert.equal(await page.evaluate(()=>window.__H5_CC_I18N__?.get('UIPlayerInfo_LongVpipRate')),await panel.locator('.mx-player-profile-stat span').nth(3).textContent());
  const geometry=await panel.evaluate(root=>{
   const grid=root.querySelector('.mx-player-profile-grid'),panel=root.querySelector('.mx-record-panel');
   const bounds=panel.getBoundingClientRect(),stage=document.querySelector('#audit-stage').getBoundingClientRect();
   const invalid=[...grid.children].flatMap((cell,index)=>{
    const value=cell.querySelector('strong').getBoundingClientRect(),label=cell.querySelector('span').getBoundingClientRect(),box=cell.getBoundingClientRect();
    return label.top<value.bottom-1||value.left<box.left-1||value.right>box.right+1||label.bottom>box.bottom+1||label.left<box.left-1||label.right>box.right+1?[index]:[];
   });
   return {rows:getComputedStyle(grid).gridTemplateRows.split(' ').length,columns:getComputedStyle(grid).gridTemplateColumns.split(' ').length,invalid,fits:bounds.top>=stage.top-1&&bounds.bottom<=stage.bottom+1&&bounds.left>=stage.left-1&&bounds.right<=stage.right+1};
  });
  assert.equal(geometry.rows,4);assert.equal(geometry.columns,3);assert.deepEqual(geometry.invalid,[],`${width} ${locale}: labels and values must fit their cells`);assert.equal(geometry.fits,true);
  if(width===375&&locale==='zh_CN'||width===320&&['en','pt'].includes(locale))await page.locator('#audit-stage').screenshot({path:`${output}/${width}-${locale}.png`});
  await panel.locator('.mx-record-footer button').nth(1).click();assert.equal(await panel.locator('.mx-player-profile-radar').count(),1);
  await panel.locator('.mx-record-footer button').nth(2).click();assert.equal(await panel.locator('.mx-player-profile-gift-choice').count(),6);
  checks++;
 }
 await load(375,812,'zh_CN','mtt-profile');
 assert.equal(await page.locator('.mx-player-profile-stat').count(),5);
 assert.equal(await page.locator('.mx-player-profile-grid').evaluate(grid=>getComputedStyle(grid).gridTemplateRows.split(' ').length),2);
 checks++;

 // Exercise real refresh/lifecycle code with isolated responses, including a missing refresh row.
 await load(375,812,'zh_CN','profile');
 await page.clock.install();
 await page.evaluate(async()=>{
  document.querySelector('.mx-player-profile-overlay .mx-record-close').click();
  const {PlayerInfoView}=await import('/src/assets/style1/table/components/PlayerInfoView/PlayerInfoView.ts');
  const state={profile:{stats:{room_total_hand:1,pool_rate:0,room_data:{total_game_cnt:0,total_hand:0,user_play_duration_total:0,long_vpip_rate:0,short_vpip_rate:0,preflop_raise_rate:0,aggression_factor:0,wins:0,fold_rate:0,showdown_rate:0,showdown_win_rate:0}}},calls:0};
  const records={target:{},data:{snapshot:{playersList:[]}},userRID:1,config:{global:{isChannelDiamondFreeMode:true}},async playerProfile(){state.calls++;return state.profile;}};
  const view=new PlayerInfoView(records);view.root.id='profile-stats-harness';document.querySelector('#audit-stage .mx-table').append(view.root);view.onFrameResize(375,812);
  window.profileStatsHarness={view,state};await view.open({userRid:2,seat:2,name:'统计测试'});
 });
 const harness=page.locator('#profile-stats-harness');
 assert.deepEqual(await harness.locator('.mx-player-profile-stat strong').allTextContents(),['0','0','0 分钟','0%','0%','0%','0.0','0%','0%','0%','0%','0%']);
 for(const [seconds,expected]of [[1,'1 分钟'],[720,'12 分钟'],[7680,'2 小时']]){
  await page.evaluate(async seconds=>{const {view,state}=window.profileStatsHarness;state.profile.stats.room_data.user_play_duration_total=seconds;await view.open({userRid:2,seat:2,name:'统计测试'});},seconds);
  assert.equal(await harness.locator('.mx-player-profile-stat strong').nth(2).textContent(),expected);
 }
 const callsBeforeRefresh=await page.evaluate(()=>window.profileStatsHarness.state.calls);
 await page.evaluate(()=>window.profileStatsHarness.state.profile=null);
 await page.clock.fastForward(10000);
 await page.waitForFunction(()=>[...document.querySelectorAll('#profile-stats-harness .mx-player-profile-stat strong')].every(node=>node.textContent==='—'));
 assert.equal(await page.evaluate(()=>window.profileStatsHarness.state.calls),callsBeforeRefresh+1);
 await page.evaluate(()=>window.profileStatsHarness.view.close());
 await page.clock.fastForward(30000);
 assert.equal(await page.evaluate(()=>window.profileStatsHarness.state.calls),callsBeforeRefresh+1,'closing cancels polling');
 await page.evaluate(()=>window.profileStatsHarness.view.destroy());
 checks++;
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
console.log(`${checks} player profile browser scenarios passed`);
