import assert from 'node:assert/strict';
const {chromium}=await import(process.env.MX_PLAYWRIGHT_MODULE||'playwright-core');
// Real media view and room lifecycle; fake only the RTC boundary. No microphone or server access.
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--mute-audio']});
try{
 const page=await browser.newPage({viewport:{width:393,height:852},isMobile:true,hasTouch:true});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/voice-load-audit.html',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body><main id="table"></main></body></html>'}));
 await page.goto(new URL('/voice-load-audit.html',process.env.MX_AUDIT_BASE||'http://127.0.0.1:4180').href);
 const result=await page.evaluate(async()=>{
  const [{TableMedia},{TableMediaView},{ProtocolRoomData},{GlobalConfigStore},{i18nMgr}]=await Promise.all([
   import('/src/media/TableMedia.ts'),import('/src/assets/style1/table/components/TableMediaView/TableMediaView.ts'),
   import('/src/data/ProtocolRoomData.ts'),import('/src/data/GlobalConfigStore.ts'),import('/src/i18n/i18nMgr.ts')]);
  const table=document.querySelector('#table');
  table.innerHTML=Array.from({length:9},(_,i)=>`<div class="mx-seat" data-seat="${i+1}"><div class="mx-seat-identity"><span class="mx-avatar-border"></span></div></div>`).join('')+['camera','voice','effect'].map(action=>`<button class="mx-nav-button" data-action="${action}"><span class="mx-nav-icon"></span></button>`).join('');
  const data=new ProtocolRoomData(),abort=new AbortController(),errors=[];
  data.record={rid:42,antiCheatType:2};
  data.snapshot={playersList:Array.from({length:9},(_,i)=>({seatId:i+1,userRid:i+1})),myInfo:{seatId:1},operatorList:[]};
  const levels=new Map();let volumeTick,volumeWrites=0,subscribeCalls=0,plays=0;
  const users=data.snapshot.playersList.slice(1).map(player=>({uid:player.userRid,hasAudio:true,audioTrack:{
   isPlaying:true,setVolume(){volumeWrites++;},play(){plays++;this.isPlaying=true;},stop(){},getVolumeLevel(){return levels.get(player.userRid)??0;}
  }}));
  const listeners=new Map(),languages=[];
  const client={remoteUsers:users,on(name,fn){listeners.set(name,fn);},removeAllListeners(){listeners.clear();},async join(){},async leave(){},async publish(){},async unpublish(){},async subscribe(){subscribeCalls++;},async unsubscribe(){}};
  const media=new TableMedia(data,1,{async request(url,body){
   if(url==='/api/user/send_info')languages.push(body);
   return 'offline-audit-token';
  }},new GlobalConfigStore(),abort.signal,error=>errors.push(error),0);
  media.loadSdk=async()=>({default:{setLogLevel(){},createClient:()=>client}});
  const view=new TableMediaView(media,table,error=>errors.push(String(error)));table.append(view.root);
  const interval=window.setInterval;window.setInterval=callback=>{volumeTick=callback;return -991;};
  try{media.sync();await media.queue;}finally{window.setInterval=interval;}
  await new Promise(resolve=>setTimeout(resolve,0));
  async function measure(run){
   const mutations=[],observer=new MutationObserver(records=>mutations.push(...records));observer.observe(table,{subtree:true,attributes:true,childList:true,characterData:true});
   let created=0;const create=document.createElement.bind(document);document.createElement=(...args)=>{created++;return create(...args);};
   const labels=i18nMgr.labels.size,start=performance.now();
   try{await run();}finally{document.createElement=create;}
   mutations.push(...observer.takeRecords());observer.disconnect();
   return {milliseconds:performance.now()-start,createdElements:created,registeredLabels:i18nMgr.labels.size-labels,mutations:mutations.length,
    childListMutations:mutations.filter(entry=>entry.type==='childList').length};
  }
  const talking=await measure(()=>{for(let i=0;i<1000;i++){levels.clear();levels.set(i%2+2,.9);volumeTick();}});
  await new Promise(resolve=>setTimeout(resolve,0));
  const repeatedVolumeStart=volumeWrites;
  const unchanged=await measure(async()=>{for(let i=0;i<100;i++){media.sync();await Promise.all([...media.subscribing.values()]);}});
  await new Promise(resolve=>setTimeout(resolve,0));
  const afterUnchanged={volumeWrites:volumeWrites-repeatedVolumeStart,subscribeCalls,plays};
  const controls=view.remoteControls.map(control=>[control.icon,control.label]);
  await media.toggleRemote('audio');await media.toggleRemote('audio');
  const retainedControls=view.remoteControls.every((control,i)=>control.icon===controls[i][0]&&control.label===controls[i][1]);
  const labelCount=i18nMgr.labels.size;
  const layer=table.querySelector('.mx-voice-subtitle-layer');
  const send=(uid,sender=4293888813)=>listeners.get('stream-message')(sender,new TextEncoder().encode(JSON.stringify({
   uid,sentenceId:1,data_type:'translate',source_lang:'en-US',translations:{'zh-CN':'译文'+uid}
  })));
  const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
  send(1);send(2,4293888803);await tick();
  const ignored=layer.hidden && !media.subtitleHistory.length;
  send(2);send(3);send(4);await tick();
  const visible=Array.from(layer.querySelectorAll('.mx-voice-subtitle-text'),el=>el.textContent);
  const history=layer.querySelector('.mx-voice-history-toggle');
  const more=history.textContent;
  history.click();
  const rows=layer.querySelectorAll('.mx-voice-subtitle-history-row').length;
  const subtitleTicks=await measure(()=>{for(let i=0;i<100;i++){levels.clear();levels.set(i%2+2,.9);volumeTick();}});
  const cc=layer.querySelector('.mx-voice-cc-toggle');
  cc.click();
  const hidden=layer.querySelector('.mx-voice-subtitle-stack').hidden && layer.querySelector('.mx-voice-subtitle-history').hidden;
  cc.click();
  const resumed=!layer.hidden && !layer.querySelector('.mx-voice-subtitle-stack').hidden;
  view.destroy();abort.abort();await media.queue;
  const released=!layer.isConnected && !media.subtitleHistory.length && !media.activeSubtitles.length && !listeners.size;
  return {talking,unchanged,afterUnchanged,labelCount,retainedControls,errors,languages,subtitleTicks,
   subtitles:{ignored,visible,more,rows,hidden,resumed,released}};
 });
 for(const run of [result.talking,result.unchanged]){
  assert.equal(run.createdElements,0);assert.equal(run.registeredLabels,0);assert.equal(run.childListMutations,0);
 }
 assert.ok(result.talking.mutations<=2000,'a speaker change only switches the old and new indicators');
 assert.equal(result.unchanged.mutations,0,'unchanged room state must not repaint media controls');
 assert.deepEqual(result.afterUnchanged,{volumeWrites:0,subscribeCalls:0,plays:0});
 assert.equal(result.retainedControls,true);assert.equal(result.labelCount,2);
 assert.deepEqual(result.languages,[{client_language:'zh-CN',room_id:42,match_id:0}]);
 assert.deepEqual(result.subtitles,{ignored:true,visible:['译文4','译文3'],more:'+1',rows:3,hidden:true,resumed:true,released:true});
 assert.equal(result.subtitleTicks.childListMutations,0);
 assert.equal(result.subtitleTicks.createdElements,0);
 assert.deepEqual(result.errors,[]);assert.deepEqual(errors,[]);
 console.log(JSON.stringify({...result,pageErrors:errors},null,2));
}finally{await browser.close();}
