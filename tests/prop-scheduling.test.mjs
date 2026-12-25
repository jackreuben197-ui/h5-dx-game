import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle = await build({
  stdin:{resolveDir:process.cwd(),contents:`
    export {ThrowPropSpinePlayer} from './src/assets/style1/effects/spine/ThrowPropSpinePlayer.ts';
    export {EmojiSpineRenderer} from './src/assets/style1/effects/spine/EmojiSpineRenderer.ts';
    export {EmojiSpineAssets} from './src/assets/style1/effects/spine/EmojiSpineAssets.js';
  `},
  write:false, bundle:true, format:'esm', platform:'browser',
  plugins:[{name:'mock-prop-paths', setup(b) {
    b.onResolve({filter:/EmojiSpineAssets\.js$/}, () => ({namespace:'test',path:'assets'}));
    b.onResolve({filter:/spine38\.js$/}, () => ({namespace:'test',path:'spine'}));
    b.onLoad({filter:/^spine$/,namespace:'test'}, () => ({contents:'export default {}'}));
    b.onLoad({filter:/.*/,namespace:'test'}, () => ({contents:'export const EmojiSpineAssets = {url: x => x}'}));
  }}],
});
const {ThrowPropSpinePlayer,EmojiSpineRenderer,EmojiSpineAssets} = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const flush = () => new Promise(resolve => setImmediate(resolve));
const event = (type=603, userID=2, targetUserID=3) => ({userID,targetUserID,type});

function setup(t, preload = () => Promise.resolve(), art) {
  const original = globalThis.document;
  globalThis.document = {hidden:false};
  t.mock.timers.enable({apis:['setTimeout']});
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const clips = new Map(), audio = [], errors = [];
  const counts = {held:0};
  const renderer = {
    retainProp(config) {
      counts.held++;
      return {ready:preload(config),release:()=>counts.held--};
    },
    async play(key,config,anchor,loop,fit,done) {
      clips.set(key,done);
      return true;
    },
    stop(key,done=false) {
      clips.get(key)?.(done);
      clips.delete(key);
    }
  };
  const sound = {playExternalEffect(url,owner) {
    audio.push(url);
    const stop = () => owner.delete(stop);
    owner.add(stop);
    return stop;
  }};
  const point = () => ({x:1,y:1,scale:1});
  const player = new ThrowPropSpinePlayer(renderer,sound,point,point,1,e=>errors.push(e),art);
  t.after(() => {
    player.destroy();
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
    assert.equal(counts.held,0);
    assert.equal(clips.size,0);
    assert.equal(player.sounds.size,0);
    assert.deepEqual(errors,[]);
  });
  return {player,clips,audio,counts,renderer,async advance(ms) {
    await flush();
    now += ms;
    t.mock.timers.tick(ms);
    await flush();
  }};
}

test('throw bursts bound entire sequences before preload and keep local effects when full',async t=>{
  const {player,counts,advance,clips,renderer} = setup(t);
  for(let i=0;i<15;i++) player.play(event());
  player.play(event(600,1));
  assert.equal(counts.held,5);
  assert.equal(player.queue.length,6);
  assert(player.queue.some(x=>x.data.userID===1));
  await advance(500);
  assert.equal(clips.size,5);
  renderer.stop(clips.keys().next().value,true);
  await advance(500);
  assert.equal(player.queue.length,5);
  assert.equal(counts.held,5);
  assert.equal(clips.size,5);
  assert.equal([...player.jobs.keys()].at(-1).data.userID,1);
  await advance(6000);
  renderer.stop(clips.keys().next().value,true);
  await flush();
  assert.equal(player.queue.length,0);
  assert.equal(counts.held,4);
});

test('both personal directions precede spectators and alternate without interrupting active clips',async t=>{
  const {player,advance,clips,renderer} = setup(t);
  for(let i=0;i<5;i++) player.play(event());
  await advance(500);
  const active=[...clips.keys()];
  const spectator=event(), sent1=event(603,1,4), sent2=event(603,1,5);
  const received1=event(603,6,1), received2=event(603,7,1);
  for(const data of [spectator,sent1,sent2,received1,received2]) player.play(data);
  assert.deepEqual([...clips.keys()],active);
  for(const expected of [sent1,received1,sent2,received2,spectator]){
    renderer.stop(active.shift(),true);
    await advance(500);
    assert.equal([...player.jobs.keys()].at(-1).data,expected);
    assert.equal(clips.size,5);
  }
});

test('full queue protects a lone send or receipt from a flood in the other direction',t=>{
  const {player}=setup(t);
  for(const [single,burst] of [[event(603,1,3),event(603,3,1)],[event(603,3,1),event(603,1,3)]]){
    for(let i=0;i<5;i++) player.play(event());
    player.play(single);
    for(let i=0;i<12;i++) player.play(burst);
    player.play(event());
    assert.equal(player.queue.length,6);
    assert.equal(player.queue.filter(x=>x.data===single).length,1);
    assert.equal(player.queue.filter(x=>x.data===burst).length,5);
    player.clear();
  }
});

test('background clear cancels delayed steps, active sounds, late loads and the waiting queue',async t=>{
  const loading = Promise.withResolvers();
  const {player,advance,clips,audio,counts} = setup(t, c=>c.type===610?loading.promise:Promise.resolve());
  for (const type of [611,610,608,603,600,604]) player.play(event(type));
  assert.equal(player.queue.length,1);
  await advance(1);
  assert.equal(audio.length,2);
  globalThis.document.hidden=true;
  player.clear();
  player.play(event());
  assert.equal(counts.held,0);
  assert.equal(player.sounds.size,0);
  globalThis.document.hidden=false;
  loading.resolve();
  await advance(5000);
  assert.equal(clips.size,0);
  assert.equal(audio.length,2);
  player.play(event());
  await advance(500);
  assert.equal(clips.size,1);
});

test('stalled playback and preloads release only the timed out sequences',async t=>{
  const loading = Promise.withResolvers();
  const {player,advance,clips,counts} = setup(t, c=>c.type===610?loading.promise:Promise.resolve());
  player.play(event(610));
  player.play(event());
  await advance(1000);
  player.play(event());
  await advance(500);
  assert.equal(clips.size,2);
  await advance(23500);
  assert.equal(player.jobs.size,1);
  assert.equal(clips.size,1);
  assert.equal(counts.held,1);
  loading.resolve();
  await advance(1000);
  assert.equal(player.jobs.size,0);
  assert.equal(clips.size,0);
  assert.equal(player.sounds.size,0);
});

test('custom skin props serialize shared seats and cancel a delayed impact on clear',async t=>{
  const clip={spine:'skin',animation:'hit'};
  const {player,advance,clips,renderer,counts}=setup(t,undefined,{
    603:{mode:'target',hit:clip},
    608:{mode:'gun',sender:clip,trail:clip,hit:clip}
  });
  player.play(event(603,2,3));
  player.play(event(608,3,4));
  player.play(event(603,5,6));
  await advance(1);
  assert.equal(player.queue.length,1);
  assert.equal(clips.size,2);
  renderer.stop(clips.keys().next().value,true);
  await advance(1);
  assert.equal(player.queue.length,0);
  assert.equal(clips.size,3);
  assert.equal(counts.held,1);
  player.clear();
  await advance(800);
  assert.equal(clips.size,0);
  assert.equal(counts.held,0);
});

test('prop image loader shares pages, limits decodes to two and cancels unowned tasks',async t=>{
  const renderer = Object.assign(Object.create(EmojiSpineRenderer.prototype),{
    propPages:new Map(),decoding:0,decodeQueue:[]
  });
  const requests = [];
  EmojiSpineAssets.loadImage = (url,signal) => {
    const task = Promise.withResolvers();
    requests.push({url,signal,...task});
    signal.addEventListener('abort',()=>task.reject(signal.reason),{once:true});
    return task.promise;
  };
  t.after(()=>{delete EmojiSpineAssets.loadImage});
  const entry = ()=>({textures:[],pages:{urls:new Set(),controller:new AbortController(),released:false}});
  const a=entry(), b=entry(), c=entry();
  const first=renderer.acquirePage(a.pages,'shared');
  assert.equal(renderer.acquirePage(b.pages,'shared'),first);
  const second=renderer.acquirePage(b.pages,'second');
  const cancelled=assert.rejects(renderer.acquirePage(c.pages,'unused'),{name:'AbortError'});
  const last=renderer.acquirePage(b.pages,'last');
  assert.equal(requests.length,2);
  assert.equal(renderer.decodeQueue.length,2);
  renderer.disposeEntry(a);
  assert.equal(requests[0].signal.aborted,false);
  renderer.disposeEntry(c);
  await cancelled;
  requests[0].resolve({});
  await first;
  await flush();
  assert.deepEqual(requests.map(x=>x.url),['shared','second','last']);
  assert.equal(renderer.decoding,2);
  const pending=[second,last].map(task=>assert.rejects(task,{name:'AbortError'}));
  renderer.disposeEntry(b);
  await Promise.all(pending);
  assert.equal(renderer.decoding,0);
  assert.equal(renderer.decodeQueue.length,0);
  assert.equal(renderer.propPages.size,0);
});
