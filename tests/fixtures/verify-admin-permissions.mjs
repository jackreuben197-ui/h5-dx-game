import assert from 'node:assert/strict';
const {chromium}=await import(process.env.MX_PLAYWRIGHT_MODULE||'playwright-core');
const browser=await chromium.launch({headless:true,executablePath:process.env.MX_CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--mute-audio']});
// Real table/menu/confirmation and media views, with isolated room and RTC boundaries.
try{
 const page=await browser.newPage({viewport:{width:375,height:812}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/admin-permissions-audit.html',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body style="margin:0"><main id="table" style="position:relative;width:375px;height:812px"></main></body></html>'}));
 await page.goto(new URL('/admin-permissions-audit.html',process.env.MX_AUDIT_BASE||'http://127.0.0.1:4180').href);
 await page.evaluate(async()=>{
  const [{GameClient},{AuditHost},{i18nMgr}]=await Promise.all([import('/src/GameClient.ts'),import('/tests/fixtures/AuditHost.ts'),import('/src/i18n/i18nMgr.ts')]);
  await i18nMgr.initLanguage();i18nMgr.setLanguage('zh_CN');
  const host=new AuditHost({scene:'figma',layout:'balanced',seats:3,hero:1,actor:2,dealer:1,cards:2,long:false,scale:100},()=>{});
  const audit=window.adminPermissionAudit={host,calls:0};
  const enter=host.enter.bind(host);host.enter=async(...args)=>{
   const state=await enter(...args),data=host.features.data;
   data.record.roomAdmin={isAdmin:true,disbandRoom:1};
   state.mySeat=0;state.menu={...state.menu,canDisband:true};
   host.records.disbandRoom=async()=>{if(!data.canManageRoom('disbandRoom'))throw Error('permission denied');audit.calls++;};
   return state;
  };
  const game=audit.game=new GameClient(document.querySelector('#table'),{host,minimumLoadingMs:0,layout:'portrait'});
  await game.enter({roomID:42,matchID:0,roomType:0});
 });
 const menu=page.locator('.mx-menu'),disband=page.locator('[data-menu-action="disbandRoom"]'),confirm=page.locator('.mx-table-confirm');
 await menu.click();await disband.click();await confirm.waitFor({state:'visible'});
 assert.match(await confirm.textContent(),/确定解散牌局/);
 await confirm.locator('.mx-confirm-cancel').click();assert.equal(await page.evaluate(()=>adminPermissionAudit.calls),0);
 await menu.click();await disband.click();await confirm.locator('.mx-confirm-commit').click();
 assert.equal(await page.evaluate(()=>adminPermissionAudit.calls),1);
 for(const [allowed,matchID] of [[false,0],[true,9],[true,0]]){
  await page.evaluate(({allowed,matchID})=>{const {host}=adminPermissionAudit;host.publish({matchID,menu:{...host.state.menu,canDisband:allowed}});},{allowed,matchID});
  await menu.click();assert.equal(await disband.isVisible(),allowed&&matchID===0);await page.keyboard.press('Escape');
 }
 await page.goto(new URL('/admin-permissions-audit.html',process.env.MX_AUDIT_BASE||'http://127.0.0.1:4180').href);
 const mediaResult=await page.evaluate(async()=>{
  const [{TableMedia},{TableMediaView},{ProtocolRoomData},{GlobalConfigStore}]=await Promise.all([
   import('/src/media/TableMedia.ts'),import('/src/assets/style1/table/components/TableMediaView/TableMediaView.ts'),import('/src/data/ProtocolRoomData.ts'),import('/src/data/GlobalConfigStore.ts')]);
  const results=[];
  for(const type of [2,3]){
   const table=document.querySelector('#table');table.innerHTML='<div class="mx-seat" data-seat="2"><div class="mx-seat-identity"><span class="mx-avatar-border"></span></div></div>'+['camera','voice','effect'].map(action=>`<button class="mx-nav-button" data-action="${action}"><span class="mx-nav-icon"></span></button>`).join('');
   const data=new ProtocolRoomData(),abort=new AbortController(),errors=[];let captured=0,videoPlays=0,audioPlays=0;
   data.record={rid:42,antiCheatType:type,antiCheatVideoType:1,roomAdmin:{isAdmin:true,viewVideo:1}};
   data.snapshot={playersList:[{seatId:2,userRid:9}],myInfo:{seatId:0},operatorList:[]};
   const remote={uid:9,hasAudio:true,hasVideo:true};
   const client={remoteUsers:[remote],on(){},removeAllListeners(){},async join(){},async leave(){},async publish(){throw Error('spectator cannot publish');},async subscribe(user,kind){
    user[`${kind}Track`]={isPlaying:false,setVolume(){},getVolumeLevel:()=>0,stop(){this.isPlaying=false;},play(target){this.isPlaying=true;if(kind==='video'){videoPlays++;target.append(document.createElement('video'));}else audioPlays++;}};
   }};
   const media=new TableMedia(data,8,{async request(){return 'offline-token';}},new GlobalConfigStore(),abort.signal,error=>errors.push(error),0);
   media.loadSdk=async()=>({default:{setLogLevel(){},createClient:()=>client,async createMicrophoneAudioTrack(){captured++;throw Error('unexpected capture');},async createCameraVideoTrack(){captured++;throw Error('unexpected capture');}}});
   const view=new TableMediaView(media,table,error=>errors.push(String(error)));table.append(view.root);media.sync();await media.queue;await Promise.all([...media.subscribing.values()]);
   results.push({type,joined:media.joined,captured,videoPlays,audioPlays,videoVisible:!table.querySelector('.mx-avatar-video').hidden,localDisabled:[...table.querySelectorAll('.mx-nav-button')].every(button=>button.disabled),errors});
   abort.abort();await media.queue;view.destroy();
  }
  return results;
 });
 assert.deepEqual(mediaResult,[2,3].map(type=>({type,joined:true,captured:0,videoPlays:type===3?1:0,audioPlays:1,videoVisible:type===3,localDisabled:true,errors:[]})));
 assert.deepEqual(errors,[]);console.log(JSON.stringify({menu:'observer permission gate, cancel/confirm, MTT exclusion',media:mediaResult}));
}finally{await browser.close();}
