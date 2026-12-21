import test from 'node:test';
import assert from 'node:assert/strict';
import { BuyInController } from '../.test-build/logic/BuyInController.js';
import { BuyInData } from '../.test-build/data/BuyInData.js';
import { partnerMode } from '../.test-build/host/PartnerMode.js';
import { MxRoomHost } from '../.test-build/host/MxRoomHost.js';
import { pb, FakeTransport, record, snapshot } from './helpers/protocol-fixture.mjs';

const quote = id => ({id,mode:'add',seat:4,roomName:'桌',smallBlind:10,min:100,max:1000,step:100,
  wallets:[{club_id:1,gold:id*1000,club_name:'钱包'}],canAuto:false,security:{}});

test('closing and reopening buy-in prepares a new quote each time',async t=>{
  let calls=0;
  const c=new BuyInController({prepare:async()=>quote(++calls)});
  t.after(()=>c.destroy());
  for(let id=1;id<=3;id++){
    await c.open(0);assert.equal(c.data.state.step,'amount');assert.equal(c.data.state.quote.id,id);
    c.close();assert.equal(c.data.state.step,'closed');assert.equal(c.data.state.quote,undefined);
  }
});

test('a render failure before prepare cannot leave the opening guard locked',async t=>{
  let fail=true,calls=0;
  const c=new BuyInController({prepare:async()=>quote(++calls)});
  t.after(()=>c.destroy());
  c.data.on(BuyInData.CHANGE,()=>{if(fail){fail=false;throw Error('render failed');}});
  await c.open(0);assert.equal(c.data.state.error,'render failed');
  await c.open(0);assert.equal(c.data.state.step,'amount');assert.equal(calls,1);
});

test('closing during prepare permits reopening and ignores both late results and old finally',async t=>{
  const pending=[];
  const c=new BuyInController({prepare:()=>new Promise((resolve,reject)=>pending.push({resolve,reject}))});
  t.after(()=>c.destroy());
  const first=c.open(0);c.close();const second=c.open(0);
  pending[0].resolve(quote(1));await first;
  await c.open(0);assert.equal(pending.length,2,'old finally must not unlock the current request');
  pending[1].resolve(quote(2));await second;
  assert.equal(c.data.state.quote.id,2);assert.equal(c.data.state.step,'amount');
  c.close();const failed=c.open(0);pending[2].reject(Error('offline'));await failed;
  c.close();const retry=c.open(0);pending[3].resolve(quote(4));await retry;
  assert.equal(c.data.state.quote.id,4);
});

test('version D bring-in reads live wallet and diamond balances even with an older preload in flight',async t=>{
 for(const goldType of [1,4]){
  const transport=new FakeTransport(),abort=new AbortController();
  let balance=1000,requests=0,release,holdNext=false;
  const host=new MxRoomHost(transport,{runtime:pb,http:{fetch:async url=>{
    const path=String(url);
    if(path.endsWith('/user/info'))return Response.json({code:0,data:{user:{un_id:777}}});
    const captured=balance;requests++;
    if(requests===1||holdNext){holdNext=false;await new Promise(r=>release=r);}
    return Response.json({code:0,data:goldType===4?{diamonds_wallet:{diamonds:captured}}:{club_id:1,gold:captured,club_name:'钱包'}});
  }}});
  try{
    transport.emit('enterTable',{token:'00000000000000000000000000000000'});
    const target={roomID:1001,matchID:0,roomType:0},room=record();room.setGoldType(goldType);
    host.roomData.record=room.toObject();host.roomData.snapshot=snapshot().toObject();
    const c={ready:true,target,signal:abort.signal};host.current=c;
    partnerMode.set({partnerId:7,token:host.session.token},()=>{});
    const preload=host.panelFunds(c).get();
    await Promise.resolve();balance=2000;
    const first=await host.prepareSeat(target,0,abort.signal);
    assert.equal(goldType===4?first.diamondBalance:first.wallets[0].gold,2000);
    release();await preload;
    balance=3000;
    const second=await host.prepareSeat(target,0,abort.signal);
    assert.equal(goldType===4?second.diamondBalance:second.wallets[0].gold,3000);
    assert.notEqual(first.id,second.id);
    assert.equal(requests,3);
    holdNext=true;
    const stale=host.prepareSeat(target,0,abort.signal);
    const rejected=assert.rejects(stale,/带入信息已失效/);
    balance=4000;
    const latest=await host.prepareSeat(target,0,abort.signal);
    release();await rejected;
    assert.equal(c.quote.id,latest.id,'late preparation cannot replace the active host quote');
    assert.equal(goldType===4?latest.diamondBalance:latest.wallets[0].gold,4000);
  }finally{release?.();partnerMode.clear();abort.abort();host.destroy();}
 }
});


test('ordinary entry and a partner from another login keep the panel funds cache',async()=>{
 for(const stalePartner of [false,true]){
  const transport=new FakeTransport(),abort=new AbortController();let balance=1000,requests=0;
  const host=new MxRoomHost(transport,{runtime:pb,http:{fetch:async url=>{
    if(String(url).endsWith('/user/info'))return Response.json({code:0,data:{user:{un_id:777}}});
    requests++;return Response.json({code:0,data:{club_id:1,gold:balance,club_name:'钱包'}});
  }}});
  try{
   transport.emit('enterTable',{token:'00000000000000000000000000000000'});
   if(stalePartner)partnerMode.set({partnerId:7,token:'another-login'},()=>{});
   const target={roomID:1001,matchID:0,roomType:0},room=record();room.setGoldType(1);
   host.roomData.record=room.toObject();host.roomData.snapshot=snapshot().toObject();
   const c={ready:true,target,signal:abort.signal};host.current=c;
   await host.panelFunds(c).get();balance=2000;
   for(let i=0;i<2;i++)assert.equal((await host.prepareSeat(target,0,abort.signal)).wallets[0].gold,1000);
   assert.equal(requests,1);
  }finally{partnerMode.clear();abort.abort();host.destroy();}
 }
});
