import test from 'node:test';
import assert from 'node:assert/strict';
import {pb,FakeTransport,outbound,record,snapshot} from './helpers/protocol-fixture.mjs';
import {MxRoomHost} from '../.test-build/host/MxRoomHost.js';
import {ProtocolRoomData} from '../.test-build/data/ProtocolRoomData.js';
import {MessageContext} from '../.test-build/net/messages/MessageContext.js';
import {PublicReplay} from '../.test-build/net/messages/texas/PublicReplay.js';
import ReportData from '../.test-build/data/TexasGameRoomDataReport.js';
import {HistoryController} from '../.test-build/logic/HistoryController.js';
import {parseHistoryHand} from '../.test-build/logic/HistoryReplayModel.js';
import {HistoryPricing} from '../.test-build/logic/HistoryPricing.js';
import {EnterRoomMapper} from '../.test-build/logic/EnterRoomMapper.js';
import {GlobalConfigStore} from '../.test-build/data/GlobalConfigStore.js';
import {DiamondModel} from '../.test-build/data/DiamondModel.js';
import {canWatchPlayerCards} from '../.test-build/logic/ViewPlayerCardsConfig.js';
const tick=()=>new Promise(r=>setImmediate(r));
function hand(n=24){return {d:[14,29],u:104,s:{rid:1001,mid:0,unique:'room-one',name:'中文牌桌',hand:n,stime:0,etime:0,straddle:false,
 table:{btn:4,sb:{sn:4,bet:10},bb:{sn:5,bet:20},seatcount:9,ante:0,pl:[{sn:4,c:1000,uid:104,name:'自己',avatar:''},{sn:5,c:1000,uid:105,name:'玩家',avatar:''}]},
 procedure:{ante:{pl:[]},preflop:{pl:[{sn:4,act:'bet',act_amt:100,c:900,pot_out:100,ins:0},{sn:5,act:'call',act_amt:100,c:900,pot_out:200,ins:0}]},flop:{pl:[],card:[2,18,36]},turn:{pl:[],card:[45]},river:{pl:[],card:[57],scard:[]}},
 result:[{sn:4,win:100,ins:0,fee:0,card:[14,29],card_type:2,maxcard_idx:[0,1,2,5,6],maxcard_idx2:[],sp_detail:[]},{sn:5,win:-100,ins:0,fee:0,card:[],card_type:0,maxcard_idx:[],maxcard_idx2:[],sp_detail:[]}]}};}
function observer(userRID, online) {
 const p=new pb.Roomer();p.setUserRid(userRID);p.setName(online?'在场观众':'离桌观众');p.setAvatar('avatar.png');p.setIsOnline(online);return p;
}
async function setup(t, combineValue){
 const transport=new FakeTransport(),session=new AbortController(),requests=[],httpCalls=[];
 const host=new MxRoomHost(transport,{runtime:pb,timeoutMs:250,http:{baseUrl:'https://test.invalid/api',fetch:async(url,options)=>{
   httpCalls.push({url:String(url),body:JSON.parse(options.body)});
   const path=new URL(url).pathname;
   const value=path.endsWith('get_round_status')?{records:[{remove:0}]}:path.endsWith('/watch/num')?{pay_times:0}:path.endsWith('user_diamonds_wallet')?{diamonds_wallet:{diamonds:100}}:path.endsWith('/diamond/config')?{data:[]}:path.endsWith('/misc/combine')?combineValue??{}:{};
   return Response.json({code:0,data:typeof value==='function'?await value(httpCalls.at(-1).body):value});
 }}});
 t.after(()=>{session.abort();host.destroy();});
 transport.emit('enterTable',{token:'00000000000000000000000000000000'});transport.emit('syncUser',{randomId:104});
 transport.onSend=(action,payload)=>{
   if(action==='ccStorageOp'){queueMicrotask(()=>transport.emit('ccStorageResult',{requestId:payload.requestId,ok:true,value:null}));return;}
   if(action!=='wsSend')return;
   const p=outbound(payload.data);requests.push(p);
   if(p.code===pb.Code.MSG_R_ROOMS){const res=new pb.ServerMessageRooms();res.setRpcId(pb.ClientMessageRooms.deserializeBinary(p.body).getRpcId());res.setRoomsList([record()]);transport.frame(p.code,0,0,res);}
   else if(p.code===pb.Code.MSG_D_ENTER_ROOM)transport.frame(p.code,1001,0,snapshot());
   else if(p.code===pb.Code.MSG_D_SYNC_ENTER)transport.frame(p.code,1001,0,snapshot(true));
   else if(p.code===pb.Code.MSG_D_ROOMERS){const res=new pb.ServerMessageRoomers(),player=new pb.PlayerSummary();player.setUserRid(104);player.setName('自己');player.setHandNum(10);player.setPoolCount(3);player.setBringInTotal(10000);player.setWin(123);player.setStoreChips(20);player.setIsOnline(true);res.setPlayersList([player]);res.setTotalPot(555);res.setTotalHand(24);transport.frame(p.code,1001,0,res);}
   else if(p.code===pb.Code.MSG_D_OBSERVERS){const res=new pb.ServerMessageObservers();res.setObserversList([observer(901,true),observer(902,false)]);res.setTotal(2);transport.frame(p.code,1001,0,res);}
   else if(p.code===pb.Code.MSG_D_PUBLIC_REPLAY){const request=pb.ClientMessagePublicReplay.deserializeBinary(p.body),res=new pb.ServerMessagePublicReplay();res.setData(new TextEncoder().encode(JSON.stringify(hand(request.getHandNum()))));transport.frame(p.code,1001,0,res);}
 };
 const updates=[];await host.enter({roomID:1001,matchID:0,roomType:0},session.signal,e=>updates.push(e));
 return {host,transport,session,requests,httpCalls,updates,records:host.getRecords()};
}
test('seat player profile uses CC combine API and keeps public info and All-in data read-only',async t=>{
 const c=await setup(t,{user_info_by_rid_resp:[{random_num:105,nick_name:'玩家',remark_name:'朋友'}],user_stats_by_user_rid_resp:[{data:{user_random_id:105,room_data:{total_hand:42,vpip:27},pool_rate:350,allin_data:{active_count:5,active_profit_count:3}}}]});
 const profile=await c.records.playerProfile(105);
 assert.equal(profile.basic.remark_name,'朋友');assert.equal(profile.stats.room_data.total_hand,42);assert.equal(profile.stats.allin_data.active_profit_count,3);
 const calls=c.httpCalls.filter(item=>item.url.endsWith('/misc/combine')&&item.body.api_list?.includes(24));
 const call=calls[0];
 assert.deepEqual(call.body.api_list,[24,25]);assert.ok(call.body.user_stats_by_user_rid_req.user_random_id.includes(105));
 assert.ok(calls.length >= 1);
 assert.equal(c.records.peekPlayerProfile(105),profile);
 assert.equal(call.body.user_stats_by_user_rid_req.room_id,1001);
 assert.equal(c.updates.length,0,'opening public information must not redraw the table');
 const player=c.host.roomData.snapshot.playersList.find(p=>p.seatId===5);
 assert.equal(player.userRid,105);
 const mapped=new EnterRoomMapper(pb).map(c.host.roomData,{roomID:1001,matchID:0,roomType:0},0);
 assert.equal(mapped.players.find(p=>p.seat===5).userRid,105);
});
test('player profile operations preserve CC admin, seating and gift gates',async t=>{
 const c=await setup(t),r=c.records,room=c.host.roomData;
 await assert.rejects(r.managePlayer(105,'stand'),/权限/);
 await assert.rejects(r.setPlayerMuted(105,true),/权限/);
 room.record.roomAdmin={isAdmin:true,userStandUp:1,userLeave:0};room.record.clubId=77;
 await r.managePlayer(105,'stand');
 await assert.rejects(r.managePlayer(105,'leave'),/权限/);
 await r.setPlayerMuted(105,true);
 await r.savePlayerRemark(105,'  好友  ');
 assert.deepEqual(c.httpCalls.at(-1).body,{club_id:77,user_id:105,remark_name:'好友',remark_desc:''});
 assert.ok(c.httpCalls.some(x=>x.url.endsWith('/room/user_stand_up')&&x.body.user_random_id===105));
 assert.ok(c.httpCalls.some(x=>x.url.endsWith('/user/mute')&&x.body.mute===true));
 await assert.rejects(r.savePlayerRemark(104,'自己'),/失效/);
 await r.giftDiamonds(105,50);
 assert.deepEqual(c.httpCalls.at(-1).body,{target_user_id:105,send_type:2,amount:50,room_id:1001});
 room.snapshot.myInfo.seatId=0;
 room.snapshot.playersList=room.snapshot.playersList.filter(p=>p.userRid!==104);
 await assert.rejects(r.giftDiamonds(105,50),/不能赠送/);
 room.snapshot.myInfo.seatId=4;
 room.snapshot.playersList.push({userRid:104,seatId:4});
 c.host.globalConfig.setConfig({channel_package_diamond_free_mode:true});
 await assert.rejects(r.giftDiamonds(105,50),/不能赠送/);
});
test('combine array statistics reach the player profile cache with MTT podium data intact',async t=>{
 const podium={frist_times:3,second_times:2,third_times:1,play_times:17,win_times:6};
 const c=await setup(t,{user_info_by_rid_resp:[{random_num:105,nick_name:'赛事玩家'}],user_stats_by_user_rid_resp:[{user_random_id:105,mtt_room_data:[podium],room_data:[{total_hand:51,vpip:28}]}]});
 const profile=await c.records.playerProfile(105);
 assert.deepEqual(profile.stats.mtt_room_data,podium);
 assert.equal(profile.stats.room_data.total_hand,51);
 assert.equal(c.records.peekPlayerProfile(105),profile);
});
test('reopening a player fetches the latest hand count and shares an outstanding request',async t=>{
 const stats={user_random_id:105,room_data:{total_hand:10}};
 const c=await setup(t,{user_stats_by_user_rid_resp:[stats]});
 const profile=await c.records.playerProfile(105);
 assert.equal(profile.stats.room_data.total_hand,10);
 stats.room_data.total_hand=11;
 const before=c.httpCalls.length;
 const [a,b]=await Promise.all([c.records.playerProfile(105),c.records.playerProfile(105)]);
 assert.equal(c.httpCalls.length,before+1);
 assert.equal(a.stats.room_data.total_hand,11);
 assert.equal(a,b);
});
test('a profile click bypasses a slow entry batch without letting stale data replace the click',async t=>{
 const batch=Promise.withResolvers(), requests=[];
 const c=await setup(t,body=>{
   const ids=body.user_info_by_rid_req?.user_random_id;
   if(!ids?.includes(707))return {};
   requests.push(ids);
   return ids.length>1?batch.promise:{user_info_by_rid_resp:[{random_num:707,nick_name:'新资料'}]};
 });
 const r=c.records, prefetch=r.prefetchPlayers([707,708,707]);
 await r.prefetchPlayers([707,708]);
 const click=r.playerProfile(707);
 assert.equal(r.playerProfile(707),click);
 await tick();
 assert.deepEqual(requests,[[707,708],[707]]);
 const profile=await click;
 assert.equal(profile.basic.nick_name,'新资料');
 batch.resolve({user_info_by_rid_resp:[{random_num:707,nick_name:'旧资料'},{random_num:708,nick_name:'其他玩家'}]});
 await prefetch;
 assert.equal(r.peekPlayerProfile(707),profile);
 assert.equal(r.peekPlayerProfile(708).basic.nick_name,'其他玩家');
});
test('a failed entry batch can be retried',async t=>{
 let attempts=0;
 const c=await setup(t,body=>{
   if(!body.user_info_by_rid_req?.user_random_id.includes(709))return {};
   if(++attempts===1)throw new Error('offline');
   return {user_info_by_rid_resp:[{random_num:709,nick_name:'重试成功'}]};
 });
 await assert.rejects(c.records.prefetchPlayers([709]));
 await c.records.prefetchPlayers([709]);
 assert.equal(attempts,2);
 assert.equal(c.records.peekPlayerProfile(709).basic.nick_name,'重试成功');
});
test('batch profile matching also reads a user id outside the wrapped statistics data',async t=>{
 const c=await setup(t,{user_info_by_rid_resp:[{random_num:104,nick_name:'自己'},{random_num:105,nick_name:'好友'}],user_stats_by_user_rid_resp:[{user_random_id:104,data:{mtt_room_data:[{frist_times:2}]}},{user_random_id:105,data:{mtt_room_data:[{frist_times:9}]}}]});
 assert.equal((await c.records.playerProfile(104)).stats.mtt_room_data.frist_times,2);
 assert.equal((await c.records.playerProfile(105)).stats.mtt_room_data.frist_times,9);
});
test('profile requests keep the current table game, deck, source and currency filters',async t=>{
 const c=await setup(t,{user_stats_by_user_rid_resp:[{user_random_id:105,room_data:{long_vpip_rate:25,short_vpip_rate:null,aggression_factor:1}}]});
 await c.records.playerProfile(105);
 for(const [gameType,pokerType] of [[0,0],[1,0],[2,1],[3,2]]){
  Object.assign(c.records.data.record,{gameType,pokerType,originType:2,goldType:1});
  const profile=await c.records.playerProfile(105);
  assert.deepEqual(c.httpCalls.findLast(call=>call.body.api_list?.includes(25)).body.user_stats_by_user_rid_req,{user_random_id:[105],room_id:1001,game_type:gameType,poker_type:pokerType,origin_type:2,gold_type:1});
  assert.equal(profile.stats.room_data.long_vpip_rate,25);
  assert.equal(profile.stats.room_data.short_vpip_rate,null);
 }
});
test('missing players never inherit another player or unkeyed statistics and clear stale cache',async t=>{
 const response={user_stats_by_user_rid_resp:[{user_random_id:105,room_data:{total_hand:10}}]};
 const c=await setup(t,response);
 assert.equal((await c.records.playerProfile(105)).stats.room_data.total_hand,10);
 response.user_stats_by_user_rid_resp=[{user_random_id:104,room_data:{total_hand:999}},{room_data:{total_hand:888}}];
 assert.equal(await c.records.playerProfile(105),null);
 assert.equal(c.records.peekPlayerProfile(105),undefined);
 response.user_info_by_rid_resp=[{random_num:105,nick_name:'好友'}];
 const profile=await c.records.playerProfile(105);
 assert.equal(profile.basic.nick_name,'好友');assert.equal(profile.stats,undefined);
});
test('Roomers travels through H5 bridge and updates only room-scoped report events',async t=>{
 const c=await setup(t),other=new ProtocolRoomData();let own=0,foreign=0;
 c.host.roomData.report.on(ReportData.PLAYERS_CHANGE,()=>own++);other.report.on(ReportData.PLAYERS_CHANGE,()=>foreign++);
 await Promise.all([c.records.refreshReport(),c.records.refreshReport()]);
 const sent=c.requests.filter(p=>p.code===pb.Code.MSG_D_ROOMERS);assert.equal(sent.length,1);
 const req=pb.ClientMessageRoomers.deserializeBinary(sent[0].body).toObject();assert.equal(req.history,true);assert.equal(req.historyLimit,1000);
 assert.equal(own,1);assert.equal(foreign,0);assert.equal(c.updates.length,0);
 const p=c.records.data.report.players[0];assert.equal(p.poolRate,300);assert.equal(p.win,123);assert.equal(p.storeChips,20);
 assert.equal(c.records.data.report.summary.totalPot,555);
 const data=c.host.roomData;await c.host.sync();assert.equal(c.host.roomData,data);assert.equal(c.host.getRecords(),c.records);assert.equal(data.report.roomersFetched,false);
});
test('report fetches departed spectators from Observers and Roomers never overwrites them',async t=>{
 const c=await setup(t),other=new ProtocolRoomData();let own=0,foreign=0;
 c.records.data.report.on(ReportData.OBSERVERS_CHANGE,()=>own++);other.report.on(ReportData.OBSERVERS_CHANGE,()=>foreign++);
 await Promise.all([c.records.refreshReport(),c.records.refreshReport()]);
 const sent=c.requests.filter(p=>p.code===pb.Code.MSG_D_OBSERVERS);assert.equal(sent.length,1);
 const req=pb.ClientMessageObservers.deserializeBinary(sent[0].body).toObject();
 assert.deepEqual(req,{room:{roomId:1001,matchId:0},offset:0,limit:1000});
 const report=c.records.data.report;
 assert.deepEqual(report.observers.map(p=>[p.userRid,p.isOnline]),[[901,true],[902,false]]);
 assert.equal(own,1);assert.equal(foreign,0);assert.equal(c.updates.length,0);
 const late=new pb.ServerMessageRoomers();late.setObserversList([observer(999,true)]);
 c.transport.frame(pb.Code.MSG_D_ROOMERS,1001,0,late);await tick();
 assert.deepEqual(report.observers.map(p=>p.userRid),[901,902]);assert.equal(own,1);
 // Reopening replaces the full list, including returned viewers and a genuinely empty result.
 const send=c.transport.onSend;let rows=[observer(902,true)];
 c.transport.onSend=(action,payload)=>{
  if(action==='wsSend'&&outbound(payload.data).code===pb.Code.MSG_D_OBSERVERS){const res=new pb.ServerMessageObservers();res.setObserversList(rows);res.setTotal(rows.length);c.transport.frame(pb.Code.MSG_D_OBSERVERS,1001,0,res);}
  else send(action,payload);
 };
 await c.records.refreshReport();assert.deepEqual(report.observers.map(p=>[p.userRid,p.isOnline]),[[902,true]]);
 rows=[];await c.records.refreshReport();assert.deepEqual(report.observers,[]);
});
test('Observers follows server pagination and publishes a complete list only once',async t=>{
 const c=await setup(t),send=c.transport.onSend,offsets=[];let finish;
 const report=c.records.data.report;report.applyObservers([observer(800,false).toObject()]);let changes=0;
 report.on(ReportData.OBSERVERS_CHANGE,()=>changes++);
 c.transport.onSend=(action,payload)=>{
  if(action!=='wsSend'||outbound(payload.data).code!==pb.Code.MSG_D_OBSERVERS){send(action,payload);return;}
  const req=pb.ClientMessageObservers.deserializeBinary(outbound(payload.data).body);offsets.push(req.getOffset());
  const res=new pb.ServerMessageObservers();res.setOffset(req.getOffset());res.setLimit(2);res.setTotal(3);
  res.setObserversList(req.getOffset()===0?[observer(901,true),observer(902,false)]:[observer(903,false)]);
  if(req.getOffset()===0)c.transport.frame(pb.Code.MSG_D_OBSERVERS,1001,0,res);
  else finish=()=>c.transport.frame(pb.Code.MSG_D_OBSERVERS,1001,0,res);
 };
 const pending=c.records.refreshReport();await tick();
 assert.deepEqual(offsets,[0,2]);assert.equal(changes,0);assert.deepEqual(report.observers.map(p=>p.userRid),[800]);
 const duplicate=c.records.refreshReport();assert.equal(duplicate,pending);
 finish();await pending;
 assert.deepEqual(report.observers.map(p=>[p.userRid,p.isOnline]),[[901,true],[902,false],[903,false]]);
 assert.equal(changes,1);assert.equal(c.updates.length,0);
});
test('failed spectator pages preserve the previous list and allow a full retry',async t=>{
 const c=await setup(t),send=c.transport.onSend,offsets=[];let fail=true;
 const report=c.records.data.report;report.applyObservers([observer(800,false).toObject()]);
 c.transport.onSend=(action,payload)=>{
  if(action!=='wsSend'||outbound(payload.data).code!==pb.Code.MSG_D_OBSERVERS){send(action,payload);return;}
  const offset=pb.ClientMessageObservers.deserializeBinary(outbound(payload.data).body).getOffset();offsets.push(offset);
  const res=new pb.ServerMessageObservers();res.setOffset(offset);res.setTotal(2);
  if(offset===1&&fail)res.setStatus(6);else res.setObserversList([observer(901+offset,offset===0)]);
  c.transport.frame(pb.Code.MSG_D_OBSERVERS,1001,0,res);
 };
 await assert.rejects(c.records.refreshReport(),/观众请求失败（6）/);
 assert.deepEqual(report.observers.map(p=>p.userRid),[800]);assert.equal(report.roomersLoading,false);
 fail=false;await c.records.refreshReport();
 assert.deepEqual(offsets,[0,1,0,1]);assert.deepEqual(report.observers.map(p=>p.userRid),[901,902]);
});
test('departing a room discards a pending spectator response',async t=>{
 const c=await setup(t),send=c.transport.onSend;let finish;
 c.transport.onSend=(action,payload)=>{
  if(action!=='wsSend'||outbound(payload.data).code!==pb.Code.MSG_D_OBSERVERS){send(action,payload);return;}
  finish=()=>{const res=new pb.ServerMessageObservers();res.setObserversList([observer(901,false)]);res.setTotal(1);c.transport.frame(pb.Code.MSG_D_OBSERVERS,1001,0,res);};
 };
 const pending=c.records.refreshReport(),rejected=assert.rejects(pending);await tick();
 c.session.abort();finish();await rejected;await tick();
 assert.deepEqual(c.records.data.report.observers,[]);
});
test('history reads latest completed hand, decodes Chinese, reopens cached data and does not redraw table',async t=>{
 const c=await setup(t),controller=new HistoryController(c.records);t.after(()=>controller.destroy());
 controller.open();await tick();await tick();assert.equal(controller.state.page,24);assert.equal(controller.state.loading,false);assert.equal(controller.state.model.players[0].userName,'自己');
 assert.equal(controller.state.collected,true);assert.equal(c.updates.length,0);
 controller.close();controller.open();await tick();assert.equal(controller.state.model.handNum,24,'cache hits emit even for the same current hand');
 assert.equal(c.requests.filter(p=>p.code===pb.Code.MSG_D_PUBLIC_REPLAY).length,1);
 const storage=c.transport.sent.find(p=>p.action==='ccStorageOp'&&p.payload.op==='put');assert.equal(storage.payload.key,'104_1001_24');
 await controller.go(23);assert.equal(controller.state.model.handNum,23);
 await controller.collect();assert.equal(controller.state.collected,false);assert.ok(c.httpCalls.some(c=>c.url.endsWith('/remove_round')));
 assert.equal(c.records.data.replay.getCached(23).collected,false);
 controller.close();controller.open();await tick();await controller.go(23);assert.equal(controller.state.collected,false);
});
test('profile and history share a pending balance read without overwriting newer session data', async t => {
 const {records}=await setup(t);
 let calls=0;
 const pending=Promise.withResolvers();
 records.http.request=()=>{calls++;return pending.promise;};
 const reads=Array.from({length:20},()=>records.diamondBalance());
 assert.equal(calls,1);
 records.session.setDiamonds(777);
 pending.resolve({diamonds_wallet:{diamonds:100}});
 assert.deepEqual(await Promise.all(reads),Array(20).fill(777));
 assert.equal(records.session.diamonds,777);
 records.http.request=async()=>{throw new Error('offline');};
 await assert.rejects(records.diamondBalance(),/offline/);
 records.http.request=async()=>({diamonds_wallet:{diamonds:222}});
 assert.equal(await records.diamondBalance(),222);
});

for(const outcome of ['success','failure','closed']) {
 test('reopen replay across hands only resumes the last visible page after '+outcome,async t=>{
   const {records}=await setup(t);
   const controller=new HistoryController(records);
   t.after(()=>controller.destroy());
   const pending=Promise.withResolvers(), calls=[];
   records.storage.get=async page=>{
     calls.push(page);
     if(page===24) return pending.promise;
     return hand(page);
   };
   controller.open();
   for(const next of [25,26]){
     controller.close();
     records.data.snapshot.handInfo.handNum=next+1;
     controller.open();
   }
   if(outcome==='closed') controller.close();
   assert.deepEqual(calls,[24]);
   if(outcome==='failure') pending.reject(new Error('previous hand failed'));
   else pending.resolve(hand(24));
   await tick();await tick();
   assert.deepEqual(calls,outcome==='closed'?[24]:[24,26]);
   assert.equal(controller.state.loading,false);
   assert.equal(controller.state.error,'');
   assert.equal(controller.state.model?.handNum,outcome==='closed'?undefined:26);
   assert.equal(records.data.replay.pendingHandNum,-1);
   if(outcome==='closed') assert.equal(records.data.replay.current,null);
 });
}
test('PublicReplay ignores wrong hand and safely handles malformed/empty payloads',()=>{
 const data=new ProtocolRoomData(),context=new MessageContext(data,pb);data.replay.pendingHandNum=24;
 PublicReplay({data:Buffer.from(JSON.stringify(hand(23))).toString('base64')},context);assert.equal(data.replay.current,null);assert.equal(data.replay.pendingHandNum,24);
 PublicReplay({data:Buffer.from(JSON.stringify(hand())).toString('base64')},context);assert.equal(data.replay.current.s.hand,24);
 data.replay.pendingHandNum=25;PublicReplay({data:'%%%bad'},context);assert.equal(data.replay.pendingHandNum,-1);assert.equal(data.replay.current,null);
});
test('CC report winner arithmetic includes winning fees, jackpot and insurance exactly once per callback',()=>{
 const data=new ProtocolRoomData();data.snapshot=snapshot().toObject();data.report.applySitDown(104,10000,0,'自己','',4);
 data.report.applyWinnerResult({handNum:25,resultsList:[{seatId:4,win:500,handBet:200,fee:10,jackpotFee:5,insuranceWin:70,insurance:30,ehcsList:[],inPool:true,jawd:0}]},1);
 assert.equal(data.report.players[0].win,325);assert.equal(data.report.players[0].poolRate,1000);assert.equal(data.report.summary.totalPot,500);
 assert.equal(data.report.jackpotRecords[0].contributeTotal,5);
 data.report.applyStandUp(104,10325,'自己','');assert.equal(data.report.players[0].seatId,undefined);assert.equal(data.report.players[0].isOnline,false);
});
test('CC dual-board model allocates fee and hand bets and preserves both max-card index sets',()=>{
 const data=hand();data.s.procedure.river.scard=[58];data.s.result[0].sp_detail=[{is_winner:true,win:150},{is_winner:false,win:0}];data.s.result[0].fee=10;data.s.result[0].maxcard_idx2=[0,1,2,3,5];data.s.result[0].card_type2=3;
 const m=parseHistoryHand(data,104);assert.deepEqual(m.secondPublicCards,[2,18,36,45,58]);assert.deepEqual(m.players[0].winAnte2,[90,-50]);assert.deepEqual(m.players[0].maxCardIndex2,[0,1,2,3,5]);assert.equal(m.players[0].handBet,100);
});
test('CC watch-card permissions use shareTable and room origin, not wallet currency',()=>{
 const g=new GlobalConfigStore(),basic={shareTable:1,originType:3,tribeID:0};
 assert.equal(canWatchPlayerCards(basic,true,g),false);
 g.setConfig({view_player_cards_config:JSON.stringify({audience_scoreboard_club_room:1})});assert.equal(canWatchPlayerCards(basic,true,g),true);assert.equal(canWatchPlayerCards(basic,false,g),false);
 g.setConfig({view_player_cards_config:{audience_tribe_room:2}});assert.equal(canWatchPlayerCards({...basic,shareTable:2},false,g),true);
});
test('CC private UC pricing uses type aliases, capped peek tier, raw SB and active discount',async()=>{
 const g=new GlobalConfigStore();g.setConfig({channel_package_diamond_free_mode:true,private_view_public_cards:{view_type:2,free_count:0}});
 const data=new ProtocolRoomData();data.snapshot=snapshot().toObject();let fetches=0;const d=new DiamondModel(async()=>{fetches++;return [];});
 const now=Math.floor(Date.now()/1000),item={status:1,setting:[{sb:10,price:9,discount:0.5,discount_price:4}],start_time:now-10,end_time:now+100};
 d.setFromH5Sync(30,{52:item});d.setFromH5Sync(31,{0:item});const p=new HistoryPricing(data,g,d);
 assert.equal(await p.getPeekPrice(20),4);assert.equal(await p.getViewPubPrice(3),4);assert.equal(fetches,0);
 item.setting[0].discount=1;assert.equal(await p.getPeekPrice(20),9,'discount_price=0 or 4 must not mean free when discount=1');
});
test('peek/reveal merge only changes the targeted replay and emits new references',()=>{
 const data=new ProtocolRoomData();data.replay.pendingHandNum=24;data.replay.applyReplay(hand());const previous=data.replay.current;let events=0;
 data.replay.on('REPLAY_DATA_CHANGE',()=>events++);data.replay.mergeWatchedHands(24,[{user_rid:105,data:'3,4'}]);
 assert.notEqual(data.replay.current,previous);assert.equal(parseHistoryHand(data.replay.current,104).players[1].handCards[0],3);
 data.replay.mergeViewedPublicCards(24,{pub_cards:'5,6,7'});data.replay.mergeViewedPublicCards(24,{pub_cards:'8'});
 assert.equal(data.replay.current.pub_cards,'5,6,7,8,0');assert.equal(events,3);
 data.clear();assert.equal(data.replay.getCached(24),undefined);assert.equal(data.replay.current,null);
});


test('each room admin action requires its own flag, including while observing',async t=>{
 const c=await setup(t),{records:r}=c,data=c.host.roomData;
 data.snapshot.myInfo.seatId=0;
 data.snapshot.playersList=data.snapshot.playersList.filter(p=>p.userRid!==104);
 const admin=data.record.roomAdmin={isAdmin:true,disbandRoom:0,userStandUp:0,userLeave:0,viewVideo:0};
 const actions={
  disbandRoom:()=>r.disbandRoom(),
  userStandUp:()=>r.managePlayer(105,'stand'),
  userLeave:()=>r.managePlayer(105,'leave'),
 };
 const paths={disbandRoom:'/room/disband',userStandUp:'/room/user_stand_up',userLeave:'/room/user_leave'};
 for(const enabled of ['viewVideo',...Object.keys(actions)]){
  for(const key of ['viewVideo',...Object.keys(actions)])admin[key]=key===enabled?1:0;
  for(const [key,run] of Object.entries(actions)){
   const before=c.httpCalls.length;
   if(key!==enabled){await assert.rejects(run(),/权限/);assert.equal(c.httpCalls.length,before);}
   else {await run();assert.ok(c.httpCalls.at(-1).url.endsWith(paths[key]));assert.deepEqual(c.httpCalls.at(-1).body,key==='disbandRoom'?{room_id:1001}:{room_id:1001,user_random_id:105});}
  }
  const mapped=new EnterRoomMapper(pb).map(data,{roomID:1001,matchID:0,roomType:0},0);
  assert.equal(mapped.menu.canDisband,enabled==='disbandRoom');
 }
 Object.assign(admin,{isAdmin:false,disbandRoom:1,userStandUp:1,userLeave:1,viewVideo:1});
 for(const run of Object.values(actions))await assert.rejects(run(),/权限/);
 for(const key of ['disbandRoom','userStandUp','userLeave','viewVideo'])assert.equal(data.canManageRoom(key),false);
 admin.isAdmin=true;admin.disbandRoom=0;await assert.rejects(r.disbandRoom(),/权限/);
 admin.disbandRoom=1;r.target.matchID=99;await assert.rejects(r.disbandRoom(),/权限/);
});
