import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeTransport,pb,snapshot } from './helpers/protocol-fixture.mjs';
import { InputJournal,step,duringInput,inputRendered,endBroadcast,observeWrite } from '../.test-build/core/InputDiagnostics.js';
import { ProtocolClient } from '../.test-build/net/ProtocolClient.js';
import { ProtocolRoomData } from '../.test-build/data/ProtocolRoomData.js';
import { RoomRecordsService } from '../.test-build/logic/RoomRecordsService.js';
import { AutoOp } from '../.test-build/net/messages/texas/AutoOp.js';
import { ActionAll } from '../.test-build/net/messages/texas/ActionAll.js';
import { ActionRequest } from '../.test-build/net/requests/ActionRequest.js';
import { SyncEnterRequest } from '../.test-build/net/requests/SyncEnterRequest.js';

function harness(t) {
  const rows=[], original=globalThis.window;
  globalThis.window=new EventTarget();
  window.addEventListener('dx:table-diagnostic',e=>rows.push(e.detail));
  const log=new InputJournal(), transport=new FakeTransport(), c=new ProtocolClient(transport,()=> 'not-exported',50);
  t.after(()=>{c.destroy();log.destroy();globalThis.window=original});
  const data=new ProtocolRoomData();
  data.snapshot=snapshot().toObject();
  data.mtt={gameStarted:true};
  const me=data.snapshot.playersList.find(p=>p.seatId===data.snapshot.myInfo.seatId);
  me.isAutoop=true;
  const signal=new AbortController().signal,target={roomID:1001,matchID:234};
  const service=new RoomRecordsService(data,target,104,c,pb,{},signal,{}, {});
  const ctx={data,player:()=>me,state:data.snapshot,operators(){}};
  return {rows,inputs:()=>rows.filter(x=>x.event==='dx.input').map(x=>x.values),log,c,transport,me,ctx,signal,target,service};
}

test('1007 keeps pending and quarantine distinct; late reply drains without retry',async t=>{
  const {rows,inputs,service,transport,me,ctx}=harness(t);
  const go=()=>service.mttAutoOp(false);
  const first=go();
  await assert.rejects(go(),/上一条同桌/);
  await assert.rejects(first,/超时/);
  await assert.rejects(go(),/上一条同桌/);
  assert.deepEqual(inputs().map(x=>x[5]),[15,19,16]);
  assert.ok(inputs()[1][2]&step.retired);
  assert.equal(transport.sent.length,1);
  const ack=()=>transport.frame(1007,1001,234,new pb.ServerMessageAutoOpActive());
  ack();await new Promise(setImmediate);
  assert.ok(rows.some(x=>x.event==='dx.recovery'&&x.values[0]===2));
  const next=go();ack();await next;
  assert.equal(me.isAutoop,true);
  AutoOp({seatId:me.seatId,enable:false},ctx);
  duringInput(ctx.inputTicket,inputRendered);
  endBroadcast(ctx.inputTicket);
  assert.equal(me.isAutoop,false);
  assert.equal(transport.sent.length,2);
  const last=inputs().at(-1);
  assert.equal(last[5],0);
  assert.equal(last[2],step.handler|step.sent|step.reply|step.ok|step.broadcast|step.render);
  assert.ok(!JSON.stringify(rows).includes('not-exported'));
});

test('1006 accepts self broadcast before reply, excludes other seats; 1025 has a separate ticket',async t=>{
  const {inputs,log,transport,c,target,signal,ctx,me}=harness(t);
  const a=log.handle(2);a.mark(step.submit);
  transport.onSend=()=>observeWrite({detail:{code:1006,result:1}});
  const response=duringInput(a,()=>new ActionRequest(c,pb).execute(target,2,0,signal));
  const apply=seat=>ActionAll({operatorSeatId:seat,amount:0,action:2},ctx);
  apply(me.seatId+1);
  assert.equal(ctx.inputTicket,undefined);
  apply(me.seatId);
  duringInput(ctx.inputTicket,inputRendered);endBroadcast(ctx.inputTicket);
  assert.equal(inputs().length,0);
  transport.frame(1006,1001,234,new pb.ServerMessageAction());
  await response;
  assert.ok(inputs()[0][2]&step.render);
  assert.equal(inputs()[0][2]>>13,1);
  const sync=new SyncEnterRequest(c,pb).execute(target,signal);
  transport.frame(1025,1001,234,snapshot(true));await sync;
  assert.deepEqual(inputs().map(x=>[x[1],x[5]]),[[2,0],[9,0]]);
  assert.equal(inputs()[1][2]>>13,0);
});

test('history capped at 30, coalesced faults, reset discards outstanding traces',t=>{
  const {log,rows,inputs}=harness(t);
  for(let i=0;i<40;i++)log.handle(4).finish(0);
  assert.equal(rows.length,40);
  for(let i=0;i<10;i++)log.handle(2).finish(10);
  assert.equal(inputs().length,41);
  assert.equal(rows.filter(x=>x.event==='dx.inputTrail').length,30);
  log.handle(1).finish(0);
  assert.equal(inputs().at(-1)[8],9);
  const old=log.handle(7);
  log.reset();old.finish(19);
  assert.equal(inputs().length,42);
});
