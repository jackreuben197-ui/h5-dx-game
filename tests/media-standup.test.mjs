import test from 'node:test';
import assert from 'node:assert/strict';
import { MxRoomHost } from '../.test-build/host/MxRoomHost.js';
import { TableMedia } from '../.test-build/media/TableMedia.js';
import { pb, FakeTransport, outbound, record, snapshot } from './helpers/protocol-fixture.mjs';

async function setup(t,seated=true){
 const transport=new FakeTransport(),abort=new AbortController(),updates=[],requests=[];
 t.mock.method(console,'warn',()=>{});
 const client={remoteUsers:[],on(){},removeAllListeners(){},async join(){},async leave(){}};
 t.mock.method(TableMedia.prototype,'loadSdk',async()=>({default:{setLogLevel(){},createClient:()=>client}}));
 const host=new MxRoomHost(transport,{runtime:pb,timeoutMs:200,http:{baseURL:'https://test.invalid/api',fetch:async()=>Response.json({code:0,data:{user:{un_id:104}}})}});
 t.mock.method(host,'warmRoomPanels',()=>{});
 t.after(()=>{abort.abort();host.destroy();});
 transport.emit('enterTable',{token:'00000000000000000000000000000000'});
 transport.emit('syncUser',{randomId:104});
 let reply;
 transport.onSend=(action,payload)=>{
  if(action!=='wsSend')return;
  const packet=outbound(payload.data);requests.push(packet);
  if(packet.code===pb.Code.MSG_R_ROOMS){
   const result=new pb.ServerMessageRooms(),room=record();room.setAntiCheatType(2);
   result.setRpcId(pb.ClientMessageRooms.deserializeBinary(packet.body).getRpcId());result.setRoomsList([room]);
   transport.frame(packet.code,0,0,result);
  }else if(packet.code===pb.Code.MSG_D_ENTER_ROOM){
   const initial=snapshot();
   if(!seated){initial.getMyInfo().setSeatId(0);initial.setPlayersList(initial.getPlayersList().filter(player=>player.getSeatId()!==4));}
   transport.frame(packet.code,1001,0,initial);
  }else if(packet.code===pb.Code.MSG_D_STANDUP_ACTIVE){
   reply=(pending=true,status=0)=>{
    const result=new pb.ServerMessageStandupActive();result.setWillStandup(pending);result.setStatus(status);
    transport.frame(packet.code,1001,0,result);
   };
  }
 };
 const target={roomID:1001,matchID:0,roomType:0};
 await host.enter(target,abort.signal,event=>updates.push(event));
 const media=host.roomData.media;await media.queue;
 return {host,media,transport,abort,target,updates,requests,reply:(...args)=>reply(...args),
  get standups(){return requests.filter(packet=>packet.code===pb.Code.MSG_D_STANDUP_ACTIVE);},
  get toasts(){return transport.sent.filter(message=>message.action==='showToast').map(message=>message.payload.message);}};
}

test('revoked microphone sends standup during sitdown completion, respects pending hand and retains room membership',async t=>{
 const f=await setup(t);
 f.host.current.seatingBusy=true;
 f.media.microphoneUnavailable('permission-denied');await f.media.queue;
 assert.equal(f.standups.length,1,'safety standup must not be rejected by the completing sitdown');
 const request=pb.ClientMessageStandupActive.deserializeBinary(f.standups[0].body);
 assert.equal(request.getCancelStandup(),false);assert.equal(request.getManualChangeRoom(),false);
 f.reply(true);await f.host.current.standupTask;
 f.host.current.seatingBusy=false;
 assert.equal(f.host.roomData.snapshot.myInfo.willStandup,true);
 assert.equal(f.host.roomData.snapshot.myInfo.seatId,4);
 assert.equal(await f.host.standup(f.target,f.abort.signal),true);
 assert.equal(f.standups.length,1,'a pending standup must not be sent again');
 const broadcast=new pb.ServerMessageStandup();broadcast.setSeatId(4);
 f.transport.frame(pb.Code.MSG_S_STANDUP,1001,0,broadcast);await f.media.queue;
 assert.equal(f.host.roomData.snapshot.myInfo.seatId,0);
 assert.equal(f.host.current.ready,true);assert.equal(f.abort.signal.aborted,false);
 assert.ok(f.updates.every(update=>update.type!=='closed'));
 assert.ok(f.toasts.some(message=>/麦克风权限已关闭/.test(message)));
 assert.ok(f.requests.every(packet=>packet.code!==pb.Code.MSG_D_LEAVE_ROOM));
});

test('manual and microphone-triggered standup share the same in-flight protocol request',async t=>{
 const f=await setup(t),manual=f.host.standup(f.target,f.abort.signal);
 f.media.microphoneUnavailable('track-ended');await f.media.queue;
 assert.equal(f.standups.length,1);
 f.reply(true);assert.equal(await manual,true);
 assert.ok(f.updates.every(update=>update.type!=='closed'));
});

test('automatic standup failure stays in the room and permits a manual retry',async t=>{
 const f=await setup(t);
 f.media.microphoneUnavailable('permission-denied');await f.media.queue;
 const automatic=f.host.current.standupTask;
 f.reply(false,1);await assert.rejects(automatic);await Promise.resolve();await Promise.resolve();
 assert.ok(f.toasts.some(message=>/自动站起失败/.test(message)));
 const retry=f.host.standup(f.target,f.abort.signal);assert.equal(f.standups.length,2);
 f.reply(true);await retry;
 assert.ok(f.updates.every(update=>update.type!=='closed'));assert.equal(f.host.current.ready,true);
});

test('denied seat permission has no delayed room-close timer and can be requested again',async t=>{
 const f=await setup(t,false);
 t.mock.timers.enable({apis:['setTimeout']});
 let attempts=0;f.media.prepareSeat=async()=>{attempts++;throw new DOMException('denied','NotAllowedError');};
 for(let i=0;i<2;i++){
  await assert.rejects(f.host.prepareSeat(f.target,4,f.abort.signal),/权限/);
  t.mock.timers.tick(3100);
 }
 assert.equal(attempts,2);assert.ok(f.updates.every(update=>update.type!=='closed'));
 assert.equal(f.host.current.ready,true);assert.equal(f.standups.length,0);
 assert.ok(f.requests.every(packet=>packet.code!==pb.Code.MSG_D_SEATED));
});

test('a media callback from an aborted room cannot send standup to a new session',async t=>{
 const f=await setup(t),oldCallback=f.media.standupForMicrophone;
 f.abort.abort();await oldCallback();await f.media.queue;
 assert.equal(f.standups.length,0);
});
