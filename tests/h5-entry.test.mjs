import test from 'node:test';
import assert from 'node:assert/strict';
import { H5EntryController } from '../.test-build/host/H5EntryController.js';
import { FakeTransport } from './helpers/protocol-fixture.mjs';
test('H5 duplicate entry is deduplicated; changing identity clears old table before entering same room', () => {
  const transport = new FakeTransport();
  let state = { phase: 'hidden', target: null },
    entered = 0,
    left = 0;
  const game = {
    getState: () => state,
    enter(target) {
      entered++;
      state = { phase: 'entering', target };
      return Promise.resolve();
    },
    leave() {
      left++;
      state = { phase: 'hidden', target: null };
    },
    element: { style: { setProperty() {} } },
  };
  const entry = new H5EntryController(transport, game),
    payload = {
      token: 'identity-a',
      websocketPort: 1234,
      roomId: '1001',
      roomInfo: { rid: 1001, room_type: 0 },
    };
  transport.emit('enterTable', payload);
  transport.emit('enterTable', payload);
  assert.equal(entered, 1);
  transport.emit('syncToken', { token: 'identity-b' });
  assert.equal(left, 1);
  assert.equal(state.phase, 'hidden');
  transport.emit('enterTable', { ...payload, token: 'identity-b' });
  assert.equal(entered, 2);
  transport.emit('exitTable', {});
  assert.equal(state.phase, 'hidden');
  entry.destroy();
  assert.equal(transport.listeners.size, 0);
});

test('MTT uses the H5 current club as CC does, falling back to the match club',()=>{
 const transport=new FakeTransport(),targets=[];
 const game={getState:()=>({phase:'hidden'}),enter:t=>{targets.push(t);return Promise.resolve();},leave(){},element:{style:{setProperty(){}}}};
 const entry=new H5EntryController(transport,game);
 transport.emit('syncCurrentClub',{clubId:48});
 transport.emit('enterMtt',{token:'test',matchId:55,matchInfo:{type:512,club_id:0}});
 assert.equal(targets[0].clubID,48);
 transport.emit('syncCurrentClub',{clubId:0});
 transport.emit('enterMtt',{token:'test',matchId:56,matchInfo:{type:512,club_id:12}});
 assert.equal(targets[1].clubID,12);entry.destroy();
});

test('MTT entry accepts the matchInfo identifier used by the CC bridge', () => {
  for (const matchId of [undefined, null]) {
    const transport = new FakeTransport(), targets = [];
    const game = {
      getState: () => ({ phase: 'hidden' }),
      enter: target => { targets.push(target); return Promise.resolve(); },
      leave() {}, element: { style: { setProperty() {} } },
    };
    const entry = new H5EntryController(transport, game);
    transport.emit('syncToken', { token: 'test' });
    transport.emit('enterMtt', { matchId, matchInfo: { match_id: 55, type: 512, club_id: 12 } });
    assert.deepEqual(targets, [{ roomID: 0, matchID: 55, roomType: 512, observer: false, clubID: 12 }]);
    assert.equal(transport.sent.some(message => message.action === 'showToast'), false);
    entry.destroy();
  }
});

test('returning to an active MTT reveals the existing table without re-entering', () => {
  const transport = new FakeTransport();
  const target = { roomID: 99, matchID: 55, roomType: 512 };
  let state = { phase: 'loading', target }, entered = 0;
  const game = {
    getState: () => state,
    enter() { entered++; return Promise.resolve(); },
    leave() {}, element: { style: { setProperty() {} } },
  };
  const entry = new H5EntryController(transport, game);
  const payload = { token: 'test', matchId: 55, matchInfo: { match_id: 55, type: 512 } };
  for (const phase of ['loading', 'entering', 'table']) {
    state = { phase, target };
    transport.emit('enterMtt', payload);
    assert.equal(transport.sent.at(-1)?.action, 'h5Hide');
  }
  assert.equal(entered, 0);
  state = { phase: 'table', target: { ...target, matchID: 56 } };
  transport.emit('enterMtt', payload);
  assert.equal(entered, 1);
  entry.destroy();
});

test('only changed seated targets persist, failures retry and spectators clear once', () => {
  const prev = globalThis.sessionStorage;
  let value = null, attempts = 0, deletes = 0;
  globalThis.sessionStorage = {
    getItem: () => value,
    setItem: (_, v) => { if (++attempts === 1) throw Error('quota'); value = v; },
    removeItem: () => { deletes++; value = null; },
  };
  try {
    const transport = new FakeTransport();
    const entry = new H5EntryController(transport, {
      getState: () => ({phase:'hidden'}), enter: async () => {}, leave() {},
    });
    transport.emit('syncUser', {randomId:8});
    transport.emit('enterTable', {token:'test',websocketPort:1234,roomId:1,roomInfo:{rid:1,room_type:0}});
    const update = (roomID, mySeat) => entry.stateChanged({phase:'table', target:{roomID,matchID:0},table:{mySeat}});
    update(1,0);
    assert.equal(deletes, 0);
    for (let i=0;i<50;i++) update(1,1);
    assert.equal(attempts, 2);
    update(2,1);
    assert.equal(JSON.parse(value).target.roomID, 2);
    transport.emit('syncUser',{randomId:9});
    update(2,1);
    assert.equal(JSON.parse(value).userRID, 9);
    update(2,0); update(2,0);
    assert.equal(deletes,1);
    update(2,1);
    assert.equal(attempts, 5);
    entry.destroy();
  } finally { globalThis.sessionStorage = prev; }
});

test('MTT compatibility still rejects invalid identifiers, room IDs and missing authentication', () => {
  for (const payload of [
    { token: 'test', matchInfo: {} },
    { token: 'test', matchInfo: { match_id: -1 } },
    { token: 'test', matchId: 'invalid', matchInfo: { match_id: 55 } },
    { token: 'test', matchInfo: { match_id: 55 }, roomId: -1 },
    { matchInfo: { match_id: 55 } },
  ]) {
    const transport = new FakeTransport();
    let entered = 0;
    const game = {
      getState: () => ({ phase: 'hidden' }),
      enter() { entered++; return Promise.resolve(); },
      leave() {}, element: { style: { setProperty() {} } },
    };
    const entry = new H5EntryController(transport, game);
    transport.emit('enterMtt', payload);
    assert.equal(entered, 0);
    assert.deepEqual(transport.sent.at(-1)?.payload, { type: 'fail', message: '赛事入桌参数不完整' });
    entry.destroy();
  }
});

test('refresh restores only the same seated account after H5 opens its socket',async()=>{
 const map=new Map(),previous=globalThis.sessionStorage;
 globalThis.sessionStorage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
 try{
  const transport=new FakeTransport(),targets=[];let state={phase:'hidden'};
  const game={getState:()=>state,enter:t=>{targets.push(t);state={phase:'entering',target:t};return Promise.resolve();},leave(){state={phase:'hidden'};},element:{style:{setProperty(){}}}};
  let entry=new H5EntryController(transport,game);
  transport.emit('syncUser',{randomId:8});transport.emit('enterTable',{token:'test',websocketPort:1234,roomId:1001,roomInfo:{rid:1001,room_type:0}});
  entry.stateChanged({phase:'table',target:{roomID:1001,matchID:0,roomType:0},table:{mySeat:1}});
  entry.destroy();entry.stateChanged({phase:'hidden'});assert.equal(map.size,1);state={phase:'hidden'};targets.length=0;
  entry=new H5EntryController(transport,game);
  entry.stateChanged({phase:'hidden'});assert.equal(map.size,1);
  transport.emit('syncUser',{randomId:8});transport.emit('h5Ready',{token:'test'});
  assert.equal(targets.length,0);transport.emit('wsOpen',{url:'wss://example.test:1233'});await Promise.resolve();assert.equal(targets.length,0);transport.emit('wsOpen',{url:'wss://example.test:1234'});await Promise.resolve();
  assert.equal(targets[0].roomID,1001);
  entry.stateChanged({phase:'table',table:{mySeat:1}});entry.stateChanged({phase:'hidden'});assert.equal(map.size,0);entry.destroy();
 }finally{globalThis.sessionStorage=previous;}
});


test('entry failure returns to its H5 source or home; obsolete failure cannot close a new session',async()=>{
 const previous=globalThis.location;
 try {
  for(const hash of ['#/club/index?club=48','#/gameList','', '#//evil.test']){
   globalThis.location={hash};
   const transport=new FakeTransport();let state={phase:'hidden'},left=0;
   const game={getState:()=>state,enter:t=>{state={phase:'entering',target:t};return Promise.resolve();},leave(){left++;state={phase:'hidden'};},element:{style:{setProperty(){}}}};
   const entry=new H5EntryController(transport,game);
   transport.emit('enterTable',{token:'test',websocketPort:1234,roomId:1001,roomInfo:{rid:1001,room_type:0}});
   state={phase:'error',error:'IP相同，无法坐下'};entry.stateChanged(state);await Promise.resolve();
   assert.equal(left,1);
   assert.deepEqual(transport.sent.filter(v=>v.action==='showToast').map(v=>v.payload),[{type:'fail',message:'IP相同，无法坐下'}]);
   assert.ok(transport.sent.findIndex(v=>v.action==='showToast')<transport.sent.findIndex(v=>v.action==='h5Navigate'));
   assert.deepEqual(transport.sent.find(v=>v.action==='h5Navigate').payload,{path:hash.startsWith('#/')&&!hash.startsWith('#//')?hash.slice(1):'/home',replace:true,ensureVisible:true});
   state={phase:'error',error:'stale error'};entry.stateChanged(state);state={phase:'entering'};await Promise.resolve();assert.equal(left,1);
   assert.equal(transport.sent.filter(v=>v.action==='showToast').length,1);
   entry.destroy();
  }
 }finally{if(previous===undefined)delete globalThis.location;else globalThis.location=previous;}
});

test('safe-area updates keep native insets live across Safari folds and release cleared host edges', () => {
  const styles = new Map();
  const transport = new FakeTransport();
  const game = {
    getState: () => ({ phase: 'hidden' }),
    element: { style: { setProperty: (name, value) => value ? styles.set(name, value) : styles.delete(name) } },
  };
  const entry = new H5EntryController(transport, game);
  const safeArea = (source, top, left) => transport.emit('h5Ready', {safeArea:{source,top,left}});
  safeArea('telegram', 48, 0);
  assert.match(styles.get('--mx-safe-top'), /48px/);
  safeArea('telegram', 0, 20);
  assert.equal(styles.has('--mx-safe-top'), false);
  assert.match(styles.get('--mx-safe-left'), /20px/);
  safeArea('safari', 32, 0);
  assert.equal(styles.size, 0);
  entry.destroy();
});
