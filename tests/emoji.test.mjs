import test from 'node:test';
import assert from 'node:assert/strict';
import {pb,FakeTransport,outbound,record,snapshot} from './helpers/protocol-fixture.mjs';
import {MxRoomHost} from '../.test-build/host/MxRoomHost.js';
import {EmojiPropRules} from '../.test-build/logic/EmojiPropRules.js';
import {resolveEmojiResources} from '../.test-build/logic/EmojiResources.js';
import {i18nMgr} from '../.test-build/i18n/i18nMgr.js';
import {TexasGameRoomDataEmoji} from '../.test-build/data/TexasGameRoomDataEmoji.js';
const tick=()=>new Promise(r=>setImmediate(r));
const prop=(overrides={})=>({prop_id:1,prop_type:1,price_id:1,prop_code:'smoke',raw_price:9,pay_price:3,start_time:0,end_time:9999999999,subscription_name:'',prop_amount:0,game_prop_id:0,prop_type_category:1,prop_type_category_name:'分类',prop_type_category_icon:'https://test.invalid/icon.png',lang_config:{default_lang:'zh_CN',resources:[{lang:'zh_CN',animation_url:'https://test.invalid/default.webp',sound_url:'https://test.invalid/default.mp3'}]},...overrides});
async function setup(t, props=[prop()], useProp=()=>Response.json({code:0,data:{}})) {
 const transport=new FakeTransport(),session=new AbortController(),sent=[],http=[];
 const host=new MxRoomHost(transport,{runtime:pb,timeoutMs:500,http:{baseUrl:'https://test.invalid/api',fetch:async(url,options)=>{
  http.push({url:String(url),body:JSON.parse(options.body)});
  if(String(url).endsWith('/user_prop/used'))return useProp();
  return Response.json({code:0,data:String(url).endsWith('/misc/combine')?{get_chat_shop_prop_list_resp:{list:props}}:{}});
 }}});
 t.after(()=>{session.abort();host.destroy()});
 transport.emit('enterTable',{token:'00000000000000000000000000000000'});transport.emit('syncUser',{uid:904,randomId:104,nickname:'中文昵称',avatar:'https://test.invalid/avatar.png',sex:2});
 transport.onSend=(action,payload)=>{
  if(action!=='wsSend')return;
  const p=outbound(payload.data);sent.push(p);
  if(p.code===pb.Code.MSG_R_ROOMS){const res=new pb.ServerMessageRooms();res.setRpcId(pb.ClientMessageRooms.deserializeBinary(p.body).getRpcId());res.setRoomsList([record()]);transport.frame(p.code,0,0,res)}
  if(p.code===pb.Code.MSG_D_ENTER_ROOM)transport.frame(p.code,1001,0,snapshot());
  if(p.code===pb.Code.MSG_D_SYNC_ENTER)transport.frame(p.code,1001,0,snapshot(true));
 };
 const updates=[];await host.enter({roomID:1001,matchID:0,roomType:0},session.signal,u=>updates.push(u));
 const service=host.getEmojis();await service.refresh();
 return {host,transport,session,sent,http,updates,service};
}
function extra(userID,type=710) {return new TextEncoder().encode(JSON.stringify({code:1000,data:JSON.stringify({user_id:userID,type,name:'中文昵称',msgType:1})}));}
function reply(c,status=0){const msg=new pb.ServerMessageBroadcastMsg();msg.setStatus(status);c.transport.frame(pb.Code.MSG_D_BROADCAST_MSG,1001,0,msg)}
function echo(c,userID,room=1001){const msg=new pb.ServerMessageGetMsg();msg.setExtra(extra(userID));c.transport.frame(pb.Code.MSG_S_GET_MSG,room,0,msg)}
test('CC prop mapping preserves discount windows, subscriptions, inventory and all CMS categories',()=>{
 assert.equal(EmojiPropRules.map([prop()],100)[0].payPrice,3);
 assert.equal(EmojiPropRules.map([prop({end_time:99})],100)[0].payPrice,9);
 assert.equal(EmojiPropRules.isPropFree(EmojiPropRules.map([prop({subscription_name:'VIP'})])[0]),true);
 assert.equal(EmojiPropRules.isPropFree(EmojiPropRules.map([prop({prop_amount:1})])[0]),true);
 assert.equal(EmojiPropRules.isPropFree(EmojiPropRules.map([prop({raw_price:0,pay_price:0})])[0]),false,'CC free eligibility is subscription/inventory, not price');
 const list=Array.from({length:7},(_,i)=>Array.from({length:12},(_,j)=>prop({prop_id:i*12+j,prop_type_category:7-i}))).flat();
 const categories=EmojiPropRules.categories(EmojiPropRules.map([...list,prop({prop_code:'unknown'}),prop({prop_type:4})]));
 assert.deepEqual(categories.map(c=>c.id),[1,2,3,4,5,6,7]);assert.equal(categories.reduce((n,c)=>n+c.items.length,0),85);
 assert.ok(categories[0].items.some(item=>item.data.propCode==='unknown'),'CMS additions do not require a local whitelist');
});
test('DX built-in emoji still sends without a CMS prop or extra charge',async t=>{
 const c=await setup(t,[]);
 const pending=c.service.sendPicker(515);await tick();
 const packet=c.sent.find(p=>p.code===pb.Code.MSG_D_BROADCAST_MSG);
 const body=pb.ClientMessageBroadcastMsg.deserializeBinary(packet.body);
 const data=JSON.parse(JSON.parse(new TextDecoder().decode(body.getExtra_asU8())).data);
 assert.equal(body.getConsume(),pb.Def.ConsumeType.CT_NONE);
 assert.equal(data.type,515);assert.equal('propCode' in data,false);
 reply(c);await pending;
});
test('Emoji uses H5 binary bridge, waits for 1019, ignores self echo and scopes 1121 by room',async t=>{
 const c=await setup(t),plays=[];c.service.data.on(TexasGameRoomDataEmoji.EMOJI,e=>plays.push(e));
 const pending=c.service.send(c.service.data.propList[0]);await tick();
 assert.equal(plays.length,0);const sent=c.sent.find(p=>p.code===pb.Code.MSG_D_BROADCAST_MSG);
 assert.equal(sent.roomID,1001);const body=pb.ClientMessageBroadcastMsg.deserializeBinary(sent.body).toObject();
 assert.equal(body.consume,1);assert.equal(body.msgType,pb.Def.BroadcastMsgType.BC_MSG_EMOJI);
 const envelope=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(body.extra),s=>s.charCodeAt(0))));
 const inner=JSON.parse(envelope.data);assert.equal(inner.name,'中文昵称');assert.equal(inner.user_id,104);assert.equal(inner.type,710);assert.equal(inner.target_user_id,0);assert.equal(inner.sex,2);
 echo(c,104);echo(c,904);await tick();assert.equal(plays.length,0);
 reply(c);await pending;assert.deepEqual(plays,[{type:710,propCode:'smoke',userID:104}]);
 reply(c);echo(c,104);echo(c,105,999);await tick();assert.equal(plays.length,1);
 echo(c,105);await tick();assert.deepEqual(plays[1],{type:710,userID:105});assert.equal(c.updates.length,0,'emoji does not republish a whole table snapshot');
 const propCalls=c.http.filter(item=>item.body.api_list?.includes(62));
 assert.equal(propCalls.length,1,'entry prefetch and opening the panel share the prop list');
 assert.deepEqual(propCalls[0].body.get_chat_shop_prop_list_req.prop_types,[1,4]);
});
test('Failed, malformed and unseated emoji messages do not play or send',async t=>{
 const c=await setup(t),plays=[];c.service.data.on(TexasGameRoomDataEmoji.EMOJI,e=>plays.push(e));
 const rejected=assert.rejects(c.service.send(c.service.data.propList[0]),/17/);await tick();reply(c,17);await rejected;assert.equal(plays.length,0);
 const bad=new pb.ServerMessageGetMsg();bad.setExtra(new Uint8Array([255,0]));c.transport.frame(pb.Code.MSG_S_GET_MSG,1001,0,bad);await tick();assert.equal(plays.length,0);
 const pending=c.service.send(c.service.data.propList[0]);await tick();c.host.roomData.snapshot.playersList=c.host.roomData.snapshot.playersList.filter(p=>p.userRid!==104);reply(c);await pending;assert.equal(plays.length,0);
 assert.equal(c.service.canSend(),false);const count=c.sent.length;await assert.rejects(c.service.send(c.service.data.propList[0]));assert.equal(c.sent.length,count);
});
test('CC owned prop consumes inventory once and broadcasts with CT_NONE',async t=>{
 const c=await setup(t,[prop({prop_amount:2,game_prop_id:88})]);const pending=c.service.send(c.service.data.propList[0]);await tick();
 const body=pb.ClientMessageBroadcastMsg.deserializeBinary(c.sent.find(p=>p.code===pb.Code.MSG_D_BROADCAST_MSG).body).toObject();assert.equal(body.consume,pb.Def.ConsumeType.CT_NONE);
 reply(c);await pending;await tick();const consumed=c.http.filter(x=>x.url.endsWith('/user_prop/used'));assert.equal(consumed.length,1);assert.equal(consumed[0].body.prop_id,88);assert.equal(consumed[0].body.quantity,1);
});
test('missing gun configuration sends 608 without local inventory use and respects server rejection',async t=>{
 const c=await setup(t,[]), plays=[];
 let now=0;
 t.mock.method(performance,'now',()=>now);
 c.service.data.on(TexasGameRoomDataEmoji.THROW_PROP,event=>plays.push(event));
 await assert.rejects(c.service.throwProp(105,null,999),/暂不可用/);
 const rejected=assert.rejects(c.service.throwProp(105,null,608),/17/);
 await tick();
 const requests=c.sent.filter(p=>p.code===pb.Code.MSG_D_BROADCAST_MSG);
 assert.equal(requests.length,1);
 const body=pb.ClientMessageBroadcastMsg.deserializeBinary(requests[0].body);
 assert.equal(body.getConsume(),pb.Def.ConsumeType.CT_NONE);
 const envelope=JSON.parse(new TextDecoder().decode(body.getExtra_asU8()));
 assert.equal(JSON.parse(envelope.data).type,608);
 reply(c,17);await rejected;
 assert.equal(plays.length,0);
 assert.equal(c.http.filter(p=>p.url.endsWith('/user_prop/used')).length,0);
 await c.service.throwProp(105,null,608);
 assert.equal(c.sent.filter(p=>p.code===pb.Code.MSG_D_BROADCAST_MSG).length,1);
 now=1000;
 const retry=c.service.throwProp(105,null,608);await tick();reply(c);await retry;
 assert.deepEqual(plays,[{userID:104,targetUserID:105,type:608}]);
});
test('throw cooldown covers all targets and props without queuing requests or consuming extra inventory',async t=>{
 const c=await setup(t,[prop({prop_type:4,prop_code:'tomato_Button',prop_amount:4,game_prop_id:88})]);
 let now=0;
 t.mock.method(performance,'now',()=>now);
 const broadcasts=()=>c.sent.filter(p=>p.code===pb.Code.MSG_D_BROADCAST_MSG).length;
 const plays=[];
 c.service.data.on(TexasGameRoomDataEmoji.THROW_PROP,e=>plays.push(e));
 const first=c.service.throwProp(105,null,600);
 await tick();
 now=150;
 reply(c);await first;await tick();
 now=999;
 await Promise.all([c.service.throwProp(105,null,600),c.service.throwProp(107,null,600),c.service.throwProp(107,null,610)]);
 assert.equal(broadcasts(),1);
 assert.equal(c.http.filter(p=>p.url.endsWith('/user_prop/used')).length,1);
 assert.equal(c.service.data.throwCooldownRemainingMs,1);
 now=1000;
 const second=c.service.throwProp(107,null,610);await tick();
 assert.equal(broadcasts(),2);
 now=2200;
 assert.equal(c.service.data.throwPending,true);
 await c.service.throwProp(105,null,611);
 assert.equal(broadcasts(),2);
 reply(c);await second;await tick();
 assert.equal(c.service.data.throwPending,false);
 assert.equal(c.service.data.throwCooldownRemainingMs,0);
 assert.equal(broadcasts(),2);
 assert.deepEqual(plays.map(e=>[e.targetUserID,e.type]),[[105,600],[107,610]]);
});
test('a configured gun uses its server currency even when the UI opened before the list loaded',async t=>{
 const c=await setup(t,[prop({prop_type:4,prop_code:'boxing_Button',price_id:1})]);
 const send=c.service.throwProp(105,null,608);await tick();
 const packet=c.sent.find(p=>p.code===pb.Code.MSG_D_BROADCAST_MSG);
 assert.equal(pb.ClientMessageBroadcastMsg.deserializeBinary(packet.body).getConsume(),1);
 reply(c);await send;
});
test('throw prop keeps CC eligibility, target and 1019/1121 deduplication',async t=>{
 const c=await setup(t,[prop({prop_id:7,prop_type:4,prop_code:'tomato_Button',prop_amount:1,game_prop_id:88})]);
 const events=[];c.service.data.on(TexasGameRoomDataEmoji.THROW_PROP,e=>events.push(e));
 await assert.rejects(c.service.throwProp(104,c.service.data.propList[0],600),/不能扔/);
 const pending=c.service.throwProp(105,c.service.data.propList[0],600);await tick();
 const message=c.sent.find(p=>p.code===pb.Code.MSG_D_BROADCAST_MSG),body=pb.ClientMessageBroadcastMsg.deserializeBinary(message.body).toObject();
 assert.equal(body.msgType,pb.Def.BroadcastMsgType.BC_MSG_THROW);assert.equal(body.consume,pb.Def.ConsumeType.CT_NONE);
 const envelope=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(body.extra),s=>s.charCodeAt(0))));
 assert.deepEqual(JSON.parse(envelope.data),{name:'中文昵称',target_user_id:105,user_id:104,type:600});
 reply(c);await pending;assert.deepEqual(events,[{type:600,userID:104,targetUserID:105}]);
 const msg=new pb.ServerMessageGetMsg();msg.setExtra(new TextEncoder().encode(JSON.stringify({code:1000,data:JSON.stringify({user_id:104,target_user_id:105,type:600})})));
 c.transport.frame(pb.Code.MSG_S_GET_MSG,1001,0,msg);await tick();assert.equal(events.length,1);
 msg.setExtra(new TextEncoder().encode(JSON.stringify({code:1000,data:JSON.stringify({user_id:105,target_user_id:104,type:600})})));
 c.transport.frame(pb.Code.MSG_S_GET_MSG,1001,0,msg);await tick();assert.deepEqual(events[1],{type:600,userID:105,targetUserID:104});
 assert.equal(c.http.filter(x=>x.url.endsWith('/user_prop/used')).length,1);
});
test('CMS prop availability stays cached through panels, seating and resync until the next room entry',async t=>{
 const tomato=prop({prop_id:7,prop_type:4,prop_code:'tomato_Button'});
 const flower=prop({prop_id:8,prop_type:4,prop_code:'flower_Button'});
 const available=[tomato],c=await setup(t,available);
 const calls=()=>c.http.filter(call=>call.body.api_list?.includes(62)).length;
 assert.equal(calls(),1,'entry prefetch loads props before any panel opens');
 available.splice(0,available.length,flower);
 await Promise.all([c.service.refresh(),c.service.refresh()]);
 const seated=new pb.ServerMessageSeated();seated.setRecvSeatId(4);seated.setChips(1000);
 c.transport.frame(pb.Code.MSG_D_SEATED,1001,0,seated);await tick();
 await c.host.sync();await c.service.refresh();
 assert.deepEqual(c.service.data.propList.map(item=>item.propCode),['tomato_Button']);
 assert.equal(calls(),1,'CMS changes do not apply while the room remains open');
 let session=c.session;
 const reenter=async()=>{
  session.abort();session=new AbortController();const nextSession=session;t.after(()=>nextSession.abort());
  await c.host.enter({roomID:1001,matchID:0,roomType:0},session.signal,()=>{});
  const service=c.host.getEmojis();await service.refresh();return service;
 };
 let service=await reenter();
 assert.deepEqual(service.data.propList.map(item=>item.propCode),['flower_Button']);
 assert.equal(calls(),2,'reentering the same room gets the latest CMS list');
 available.splice(0);await service.refresh();
 assert.equal(service.data.propList.length,1);
 service=await reenter();assert.deepEqual(service.data.propList,[]);assert.equal(calls(),3);
 available.push(tomato);await service.refresh();await service.refresh();
 assert.deepEqual(service.data.propList,[],'a successful empty list is also cached');assert.equal(calls(),3);
 service=await reenter();
 assert.deepEqual(service.data.propList.map(item=>item.propCode),['tomato_Button']);assert.equal(calls(),4);
});
test('owned throw prop updates inventory locally without applying CMS changes or refetching the list',async t=>{
 const available=[prop({prop_id:7,prop_type:4,prop_code:'tomato_Button',prop_amount:2,game_prop_id:88})];
 const c=await setup(t,available),events=[];
 let now=0;
 t.mock.method(performance,'now',()=>now);
 c.service.data.on(TexasGameRoomDataEmoji.PROP_LIST_CHANGE,list=>events.push(list));
 available.splice(0);
 for(const amount of [1,0]){
  const pending=c.service.throwProp(105,c.service.data.propList[0],600);await tick();reply(c);await pending;await tick();
  assert.equal(c.service.data.propList.length,1,'CMS-hidden props stay visible in the current room');
  assert.equal(c.service.data.propList[0].propAmount,amount);
  now+=1000;
 }
 assert.equal(events.length,2,'inventory changes notify the room-local panel');
 assert.equal(c.http.filter(call=>call.body.api_list?.includes(62)).length,1);
 const pending=c.service.throwProp(105,c.service.data.propList[0],600);await tick();reply(c);await pending;
 const sends=c.sent.filter(p=>p.code===pb.Code.MSG_D_BROADCAST_MSG).map(p=>pb.ClientMessageBroadcastMsg.deserializeBinary(p.body).getConsume());
 assert.deepEqual(sends,[pb.Def.ConsumeType.CT_NONE,pb.Def.ConsumeType.CT_NONE,1]);
 assert.equal(c.http.filter(call=>call.url.endsWith('/user_prop/used')).length,2);
});
test('failed inventory consumption keeps the cached quantity and never reloads availability',async t=>{
 const c=await setup(t,[prop({prop_amount:1,game_prop_id:88})],()=>Response.json({code:17,message:'failed'}));
 const pending=c.service.send(c.service.data.propList[0]);await tick();reply(c);await pending;await tick();
 assert.equal(c.service.data.propList[0].propAmount,1);
 assert.equal(c.http.filter(call=>call.body.api_list?.includes(62)).length,1);
});
test('late inventory consumption cannot update props after leaving the room',async t=>{
 let finish;
 const c=await setup(t,[prop({prop_amount:1,game_prop_id:88})],()=>new Promise(resolve=>{finish=resolve}));
 let changes=0;c.service.data.on(TexasGameRoomDataEmoji.PROP_LIST_CHANGE,()=>changes++);
 const pending=c.service.send(c.service.data.propList[0]);await tick();reply(c);await pending;
 c.session.abort();const afterLeave=changes;
 finish(Response.json({code:0,data:{}}));await tick();
 assert.deepEqual(c.service.data.propList,[]);assert.equal(changes,afterLeave);
 assert.equal(c.http.filter(call=>call.body.api_list?.includes(62)).length,1);
});

test('CMS-only emoji rejects missing resources, supports new prop codes and keeps protocol self-echo deduplication',async t=>{
 const c=await setup(t,[prop({prop_id:40,prop_code:'custom-party'}),prop({prop_id:41,lang_config:null})]),plays=[];
 c.service.data.on(TexasGameRoomDataEmoji.EMOJI,e=>plays.push(e));
 assert.deepEqual(EmojiPropRules.categories(c.service.data.propList).flatMap(c=>c.items.map(i=>i.data.propCode)),['custom-party']);
 await assert.rejects(c.service.send(c.service.data.propList[1]),/暂不可用/);
 const pending=c.service.send(c.service.data.propList[0]);await tick();
 const request=pb.ClientMessageBroadcastMsg.deserializeBinary(c.sent.find(p=>p.code===pb.Code.MSG_D_BROADCAST_MSG).body).toObject();
 const inner=JSON.parse(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(request.extra),c=>c.charCodeAt(0)))).data);
 assert.equal(inner.propCode,'custom-party');assert.equal(inner.type,0);assert.equal(inner.msgType,1);
 assert.equal(inner.lang,undefined);assert.equal(inner.language,undefined);
 reply(c);await pending;assert.deepEqual(plays,[{type:0,propCode:'custom-party',userID:104}]);
 const remote=new pb.ServerMessageGetMsg();
 const broadcast=userID=>new TextEncoder().encode(JSON.stringify({code:1000,data:JSON.stringify({...inner,user_id:userID})}));
 remote.setExtra(broadcast(104));c.transport.frame(pb.Code.MSG_S_GET_MSG,1001,0,remote);await tick();assert.equal(plays.length,1);
 remote.setExtra(broadcast(105));c.transport.frame(pb.Code.MSG_S_GET_MSG,1001,0,remote);await tick();
 assert.deepEqual(plays[1],{type:0,propCode:'custom-party',userID:105});
 assert.equal(c.host.roomData.chat.messages.at(-1).emojiPropCode,'custom-party');
});

test('receiver language changes use room-cached CMS resources and independent field fallback without refetch',async t=>{
 const lang_config={default_lang:'zh_CN',resources:[
  {lang:'zh_CN',animation_url:'https://test.invalid/cn.webp',sound_url:'https://test.invalid/cn.mp3'},
  {lang:'es_ES',animation_url:'https://test.invalid/es.webp',sound_url:''},
  {lang:'en_US',animation_url:'',sound_url:'https://test.invalid/en.mp3'},
 ]};
 const c=await setup(t,[prop({lang_config})]),mapped=c.service.data.propList[0];
 t.after(()=>i18nMgr.setLanguage('cn'));
 for(const [language,animation,sound] of [['es-ES','es','cn'],['en_US','cn','en'],['fr','cn','cn']]){
  assert.equal(i18nMgr.setLanguage(language),true);
  const result=resolveEmojiResources(mapped.langConfig,i18nMgr.getResourceLocale());
  assert.equal(result.animationUrls[0],`https://test.invalid/${animation}.webp`);
  assert.equal(result.soundUrl,`https://test.invalid/${sound}.mp3`);
  assert.deepEqual(EmojiPropRules.categories(c.service.data.propList)[0].items[0].resources,result);
  await c.service.refresh();
 }
 assert.equal(c.http.filter(item=>item.body.api_list?.includes(62)).length,1);
});
