import test from 'node:test';
import assert from 'node:assert/strict';
import {pb, snapshot, record as roomRecord} from './helpers/protocol-fixture.mjs';
import {Standup} from '../.test-build/net/messages/texas/StandUp.js';
import {ProtocolRoomData} from '../.test-build/data/ProtocolRoomData.js';
import {MessageContext} from '../.test-build/net/messages/MessageContext.js';
import {GetMsg} from '../.test-build/net/messages/texas/GetMsg.js';
import {TableChatService} from '../.test-build/logic/TableChatService.js';

test('chat displays server-filtered text, deduplicates echoes and keeps danmu out of history',()=>{
 const d=new ProtocolRoomData(),c=new MessageContext(d,pb);c.session.userID=7;
 const make=(bullet=false)=>({message:'filtered',extra:new TextEncoder().encode(JSON.stringify({code:1000,data:JSON.stringify({user_id:7,type:0,msgType:2,name:'me',message:'original',time:1700000000000,isDanmu:bullet})}))});
 d.chat.setPendingMessage({content:'original'});d.chat.confirmPendingMessage(0);assert.equal(d.chat.messages.length,0);
 GetMsg(make(),c);GetMsg(make(),c);assert.equal(d.chat.messages.length,1);assert.equal(d.chat.messages[0].content,'filtered');assert.equal(d.chat.hasNewMessageAlert,false);
 const bullets=[];d.chat.on('DANMU_ADDED',m=>bullets.push(m));GetMsg(make(true),c);assert.equal(bullets[0].content,'filtered');assert.equal(d.chat.messages.length,1);
});
test('history paging preserves cursor, order, overlap and abort isolation',async()=>{
 const d=new ProtocolRoomData(),c=new MessageContext(d,pb),abort=new AbortController(),calls=[];
 let rows=Array.from({length:20},(_,i)=>({id:40-i,extra:JSON.stringify({code:1000,data:JSON.stringify({user_id:8,type:0,msgType:2,message:`row${40-i}`,time:1700000000000+40-i})})}));
 const http={request:async(path,body)=>{calls.push(body);return {data:rows}}};
 const svc=new TableChatService(d,{roomID:42,matchID:0},c.session,{},pb,http,abort.signal);
 await svc.history();assert.equal(d.chat.oldestHistoryID,21);assert.equal(d.chat.messages[0].content,'row21');
 rows=[rows.at(-1),{id:20,extra:JSON.stringify({code:1000,data:JSON.stringify({user_id:8,message:'older',time:1699999999999})})}];
 await svc.history(true);assert.equal(calls[1].before_id,21);assert.equal(d.chat.messages.length,21);assert.equal(d.chat.messages[0].content,'older');assert.equal(d.chat.hasMoreHistory,false);
 abort.abort();await assert.rejects(svc.history(false,true));assert.equal(d.chat.messages.length,21);
});
test('chat+danmu sends normal then bullet using the existing broadcast protocol',async()=>{
 const d=new ProtocolRoomData(),c=new MessageContext(d,pb),sent=[];c.session.userID=7;
 d.record=roomRecord().toObject();d.record.chatType=2;d.snapshot=snapshot().toObject();
 const client={request:async(code,room,match,body)=>{sent.push({code,...body.toObject()});d.chat.confirmPendingMessage(0);return {status:0}}};
 const svc=new TableChatService(d,{roomID:42,matchID:0},c.session,client,pb,{request:async()=>({data:[]})},new AbortController().signal);
 await svc.send(' hello ',true);assert.deepEqual(sent.map(x=>x.msgType),[pb.Def.BroadcastMsgType.BC_MSG_AVATAR,pb.Def.BroadcastMsgType.BC_MSG_BULLET]);assert.ok(sent.every(x=>x.code===1019&&x.message==='hello'));assert.equal(d.chat.messages.length,0);
});

test('serialized text/bullet types are correct and repeated sends keep distinct original timestamps',async(t)=>{
 t.mock.method(Date,'now',()=>1800000000000);
 const d=new ProtocolRoomData(),c=new MessageContext(d,pb),sent=[];c.session.userID=7;
 d.record=roomRecord().toObject();d.record.chatType=2;d.snapshot=snapshot().toObject();
 const client={request:async(code,room,match,body)=>{
  const wire=pb.ClientMessageBroadcastMsg.deserializeBinary(body.serializeBinary());
  const envelope=JSON.parse(new TextDecoder().decode(wire.getExtra_asU8()));
  sent.push({code,room,match,type:wire.getMsgType(),message:wire.getMessage(),extra:wire.getExtra_asU8(),inner:JSON.parse(envelope.data)});
  d.chat.confirmPendingMessage(0);return {status:0};
 }};
 const svc=new TableChatService(d,{roomID:42,matchID:0},c.session,client,pb,{request:async()=>({data:[]})},new AbortController().signal);
 await svc.send('same',false);
 assert.deepEqual(sent.map(x=>x.type),[3]);
 assert.equal(sent[0].inner.msgType,2);
 assert.equal(sent[0].inner.isDanmu,undefined);
 sent.length=0;
 await svc.send('same',true);await svc.send('same',true);
 assert.deepEqual(sent.map(x=>x.type),[3,2,3,2],'repeated sends produce two complete pairs');
 for(let index=0;index<sent.length;index++){
  const message=sent[index];assert.equal(message.code,1019);assert.equal(message.room,42);assert.equal(message.match,0);
  assert.equal(message.inner.type,0);assert.equal(message.inner.msgType,2);assert.equal(message.inner.user_id,7);
  assert.equal(message.inner.message,'same');assert.equal(message.message,'same');
  if(index%2===0){assert.equal(message.inner.isDanmu,undefined);}
  else {assert.equal(message.inner.isDanmu,true);assert.equal(message.inner.danmuType,1);assert.equal(message.inner.time,sent[index-1].inner.time);}
 }
 assert.notEqual(sent[0].inner.time,sent[2].inner.time,'separate sends in the same clock millisecond must remain distinguishable');
 for(const message of [sent[0],sent[2]])GetMsg({message:message.message,extra:message.extra},c);
 assert.equal(d.chat.messages.length,2,'receiving client must retain both repeated sends');
});


test('chat obeys template permissions, current seat and authoritative room admin',async()=>{
 const d=new ProtocolRoomData(),c=new MessageContext(d,pb),sent=[];
 const svc=new TableChatService(d,{roomID:42,matchID:0},c.session,{request:async(code,room,match,body)=>{sent.push(body.getMsgType());return {status:0}}},pb,{request:async()=>({data:[]})},new AbortController().signal);
 await assert.rejects(svc.send('before room is ready',true));assert.equal(sent.length,0);
 d.record=roomRecord().toObject();d.snapshot=snapshot().toObject();
 d.record.chatType=1;d.snapshot.myInfo.seatId=0;
 assert.equal(d.chat.sendBlockedKey,'UITexasUnSendChat');
 for(const danmu of [false,true])await assert.rejects(svc.send('observer text or quick message',danmu));
 assert.equal(sent.length,0);d.chat.confirmPendingMessage(0);assert.equal(d.chat.needsLatestHistorySync,false,'denied sends must not stage pending messages');
 d.snapshot=snapshot().toObject();
 await svc.send('seated',true);assert.deepEqual(sent.splice(0),[3,2]);
 Standup({seatId:4,bringOut:0},c);
 await assert.rejects(svc.send('stood up with chat still open',true));assert.equal(sent.length,0);
 d.record.chatType=2;
 await svc.send('observers allowed',true);assert.deepEqual(sent.splice(0),[3,2]);
 d.record.chatType=1;d.record.roomAdmin={isAdmin:true};
 await svc.send('room admin observing',true);assert.deepEqual(sent.splice(0),[3,2]);
 d.record.roomAdmin.isAdmin=false;
 await assert.rejects(svc.send('admin permission revoked',true));assert.equal(sent.length,0);
 d.record.chatType=0;d.record.roomAdmin.isAdmin=true;d.snapshot=snapshot().toObject();
 await assert.rejects(svc.send('chat closed for everyone',true));assert.equal(sent.length,0);
});

test('standing up during a text request prevents the following bullet broadcast',async()=>{
 const d=new ProtocolRoomData(),c=new MessageContext(d,pb),sent=[];
 d.record=roomRecord().toObject();d.record.chatType=1;d.snapshot=snapshot().toObject();
 const client={request:async(code,room,match,body)=>{sent.push(body.getMsgType());Standup({seatId:4,bringOut:0},c);return {status:0}}};
 const svc=new TableChatService(d,{roomID:42,matchID:0},c.session,client,pb,{request:async()=>({data:[]})},new AbortController().signal);
 await assert.rejects(svc.send('permission changes while awaiting response',true));assert.deepEqual(sent,[3]);
});
