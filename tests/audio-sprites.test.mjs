import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const output=await build({stdin:{contents:"export {TableSound} from './src/assets/style1/audio/TableSound.ts'; export {AudioSpritePlayer} from './src/assets/style1/audio/AudioSpritePlayer.ts'; export {audioFootprint,resourceFootprint} from './src/logic/ResourceFootprint.ts';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'browser',plugins:[{name:'fixture-media',setup(b){b.onResolve({filter:/^virtual:mx-media$/},()=>({path:'media',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const media={"audio/a.wav":{type:"audio",url:"/pack.wav",start:1,duration:2},"audio/b.wav":{type:"audio",url:"/pack.wav",start:3.1,duration:1},"audio/long.mp3":{type:"audio",url:"/long.mp3",playback:"stream",start:0}};'}));}}]});
const {TableSound,AudioSpritePlayer,audioFootprint,resourceFootprint}=await import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].text).toString('base64'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function environment(t,initialState='running'){
 const oldContext=globalThis.AudioContext,oldFetch=globalThis.fetch;let requests=0,resumes=0;const sources=[];let complete,ctx;
 const decoded=new Promise(r=>complete=r);
 globalThis.fetch=async()=>{requests++;return {ok:true,arrayBuffer:async()=>new ArrayBuffer(8)};};
 globalThis.AudioContext=class extends EventTarget {
  state=initialState;destination={};
  constructor(){super();ctx=this;}
  resume(){resumes++;return Promise.resolve();}
  createBufferSource(){const source={connect(){},disconnect(){},start(...args){this.started=args;},stop(){this.stopped=true;}};sources.push(source);return source;}
  createGain(){return {gain:{value:1},connect(){},disconnect(){}};}
  decodeAudioData(){return decoded;}
  close(){this.state='closed';return Promise.resolve();}
 };
 t.after(()=>{globalThis.AudioContext=oldContext;globalThis.fetch=oldFetch;});
 return {sources,context:()=>ctx,finish(){complete({duration:5,length:240000,numberOfChannels:2});},requests:()=>requests,resumes:()=>resumes};
}
test('two configured clips share one decoded request and use source-relative offsets',async t=>{
 const env=environment(t),p=new AudioSpritePlayer();p.play('audio/a.wav',{start:.25,duration:.5});p.play('audio/b.wav');env.finish();await tick();
 assert.equal(env.requests(),1);assert.deepEqual(env.sources[0].started,[0,1.25,.5]);assert.deepEqual(env.sources[1].started,[0,3.1,1]);
 assert.deepEqual(resourceFootprint().audioBuffers,{count:1,bytes:1920000});
 p.destroy();assert.ok(env.sources.every(s=>s.stopped));assert.deepEqual(resourceFootprint().audioBuffers,{count:0,bytes:0});
});
test('mute or destruction before decode prevents late playback',async t=>{
 const env=environment(t),p=new AudioSpritePlayer();p.play('audio/a.wav');p.stop();env.finish();await tick();assert.equal(env.sources.length,0);p.destroy();
});
test('loop points stay inside the chosen clip, not the whole audio pack',async t=>{
 const env=environment(t),p=new AudioSpritePlayer();p.play('audio/a.wav',{loop:true,start:.5,duration:.75});env.finish();await tick();const source=env.sources[0];assert.equal(source.loopStart,1.5);assert.equal(source.loopEnd,2.25);p.destroy();
});

test('independent long audio bypasses full-buffer fetch/decode and is released on stop',async t=>{
 const env=environment(t),previousAudio=globalThis.Audio,previousCancel=globalThis.cancelAnimationFrame,instances=[];
 globalThis.cancelAnimationFrame=()=>{};
 globalThis.Audio=class extends EventTarget {
  constructor(){super();instances.push(this);}play(){this.played=true;return Promise.resolve();}pause(){this.paused=true;}removeAttribute(key){if(key==='src')this.src='';}load(){this.unloaded=true;}
 };
 t.after(()=>{globalThis.Audio=previousAudio;globalThis.cancelAnimationFrame=previousCancel;});
 const p=new AudioSpritePlayer();p.play('audio/long.mp3',{volume:.5});await tick();
 assert.equal(instances.length,1);assert.equal(instances[0].src,'/long.mp3');assert.equal(instances[0].played,true);assert.equal(instances[0].volume,.5);
 assert.equal(env.requests(),0);assert.equal(env.sources.length,0);
 p.stop();assert.equal(instances[0].paused,true);assert.equal(instances[0].src,'');assert.equal(instances[0].unloaded,true);p.destroy();
});

test('an audio decode that completes after disposal cannot restore resource gauges or play',async t=>{
 const env=environment(t),p=new AudioSpritePlayer();p.play('audio/a.wav');await tick();p.destroy();env.finish();await tick();
 assert.equal(env.sources.length,0);assert.deepEqual(resourceFootprint().audioBuffers,{count:0,bytes:0});
 assert.deepEqual(audioFootprint(),{activeVoices:0,contextState:null});
});

test('suspended or iOS interrupted AudioContext attempts resume and never accumulates stuck voices',async t=>{
 for(const state of ['suspended','interrupted']){
  const env=environment(t,state),p=new AudioSpritePlayer();env.finish();
  for(let i=0;i<25;i++){p.play('audio/a.wav');await tick();}
  await tick();
  assert.equal(env.resumes(),1,`one resume per interruption in ${state}`);
  assert.equal(env.sources.length,0,`no source nodes should be created while ${state}`);
  assert.deepEqual(audioFootprint(),{activeVoices:0,contextState:state});
  p.destroy();
 }
});

test('transitioning AudioContext to interrupted stops active voices and concurrent voices stay bounded',async t=>{
 const env=environment(t,'running'),p=new AudioSpritePlayer();env.finish();
 for(let i=0;i<24;i++)p.play('audio/a.wav');
 await tick();
 assert.equal(audioFootprint().activeVoices,16);
 env.context().state='interrupted';
 env.context().dispatchEvent(new Event('statechange'));
 assert.deepEqual(audioFootprint(),{activeVoices:0,contextState:'interrupted'});
 assert.ok(env.sources.every(s=>s.stopped));
 p.destroy();
});

test('gesture unlock synchronously recreates a wedged iOS interrupted or frozen-clock AudioContext',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let now = 0;
 t.mock.method(performance,'now',()=>now);
 const oldContext=globalThis.AudioContext,oldFetch=globalThis.fetch;
 const contexts=[],sources=[];
 globalThis.fetch=async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(8)});
 globalThis.AudioContext=class extends EventTarget {
  state=contexts.length===0?'running':'running';currentTime=10;destination={};closed=false;suspended=false;
  constructor(){super();contexts.push(this);}
  resume(){return Promise.resolve();}
  suspend(){this.suspended=true;return Promise.resolve();}
  createBufferSource(){const source={connect(){},disconnect(){},start(...args){this.started=args;},stop(){this.stopped=true;}};sources.push(source);return source;}
  createGain(){return {gain:{value:1},connect(){},disconnect(){}};}
  decodeAudioData(){return Promise.resolve({duration:5,length:240000,numberOfChannels:2});}
  close(){this.closed=true;this.state='closed';return Promise.resolve();}
 };
 t.after(()=>{globalThis.AudioContext=oldContext;globalThis.fetch=oldFetch;});
 const p=new AudioSpritePlayer();
 p.unlock();
 assert.equal(contexts.length,1);
 // Simulate long background -> foreground where iOS reports 'running' but currentTime is frozen
 p.suspend();
 assert.equal(contexts[0].suspended,true);
 p.unlock();
 t.mock.timers.tick(250);
 // Next real user gesture synchronously recreates AudioContext within gesture activation
 p.unlock(true);
 assert.equal(contexts.length,2);
 assert.equal(contexts[0].closed,true);
 assert.equal(audioFootprint().contextState,'running');
 p.play('audio/a.wav');
 await tick();
 assert.equal(sources.length,1);
 assert.equal(audioFootprint().activeVoices,1);
 // Repeated gestures inside the cooldown must not churn contexts.
 contexts[1].state='interrupted';
 now = 1999;
 for (let i=0;i<60;i++) assert.equal(p.unlock(true),false);
 assert.equal(contexts.length,2);
 now = 2000;
 assert.equal(p.unlock(true),true);
 assert.equal(contexts.length,3);
 assert.equal(contexts[1].closed,true);
 p.destroy();
 assert.deepEqual(audioFootprint(),{activeVoices:0,contextState:null});
});

test('the first interrupted gesture still resets immediately, without a deferred rebuild', t => {
  const env=environment(t,'interrupted'), p=new AudioSpritePlayer();
  t.after(()=>p.destroy());
  p.unlock();
  const old=env.context();
  assert.equal(p.unlock(true),true);
  assert.equal(old.state,'closed');
  assert.notEqual(env.context(),old);
  assert.equal(p.unlock(true),false);
});

test('failed automatic resume gets one real gesture retry and reports bounded counters',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const env=environment(t), p=new AudioSpritePlayer();
  const win=globalThis.window;
  globalThis.window=new EventTarget();
  t.after(()=>{p.destroy(); if(win===undefined)delete globalThis.window;else globalThis.window=win;});
  const rows=[];
  window.addEventListener('dx:table-diagnostic',e=>rows.push(e.detail.values));
  p.unlock();
  const ctx=env.context();
  ctx.state='suspended';
  ctx.createBuffer=()=>({});
  let resumes=0;
  ctx.resume=async()=>{resumes++;throw new Error('blocked');};
  p.unlock();await tick();
  for(let i=0;i<60;i++){p.unlock(true);await tick();}
  assert.equal(resumes,2);
  assert.equal(env.sources.length,1);
  assert.equal(p.activeCount,0);
  t.mock.timers.tick(500);
  assert.ok(env.sources[0].stopped);
  assert.equal(env.sources[0].onended,null);
  p.sampleDiagnostics();p.sampleDiagnostics();
  assert.deepEqual(rows,[[0,2],[0,10001],[0,30001],[8,2]]);
});

function tableSound(t, clips = {}) {
  const previous = globalThis.document;
  const doc = Object.assign(new EventTarget(), { hidden: false, createElement: () => ({ remove() {} }) });
  globalThis.document = doc;
  const sound = new TableSound(clips, true);
  t.after(() => {
    sound.destroy();
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const fire = (type, pointerType = 'touch') => doc.dispatchEvent(Object.assign(new Event(type), { pointerType }));
  return { sound, fire };
}

test('first touch waits for release before spending the reset and does not double-wake on click', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const env = environment(t, 'suspended'), {sound, fire} = tableSound(t);
  await sound.setEnabled(true);
  const initial = env.context();
  t.mock.timers.tick(250);
  fire('pointerdown');
  assert.equal(env.context(), initial);
  assert.equal(env.resumes(), 1);
  fire('pointerup');
  const replacement = env.context();
  assert.notEqual(replacement, initial);
  fire('touchend');
  fire('click');
  assert.equal(env.context(), replacement);
  assert.equal(env.resumes(), 2);
});

test('a stalled replacement can resume during the two-second rebuild cooldown without queuing sounds', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  t.mock.method(performance, 'now', () => 100);
  const env = environment(t,'interrupted'), p = new AudioSpritePlayer();
  t.after(() => p.destroy());
  p.unlock();
  assert.equal(p.unlock(true), true);
  await tick();
  const ctx = env.context();
  ctx.state = 'suspended';
  t.mock.timers.tick(250);
  const count = env.resumes();
  for (let i = 0; i < 200; i++) p.playFile('/silent.wav');
  assert.equal(env.resumes(), count);
  assert.equal(p.activeCount, 0);
  for (let i = 0; i < 60; i++) assert.equal(p.unlock(true), false);
  assert.equal(env.context(), ctx);
  assert.equal(env.resumes(), count + 1);
  ctx.state = 'running';
  ctx.dispatchEvent(new Event('statechange'));
  env.finish();
  p.playFile('/new.wav');
  await tick();
  assert.equal(env.sources.length, 1);
});

test('DX boosts only the short fold clip by 10 dB on the existing gain node', async t => {
  const env = environment(t), {sound} = tableSound(t, {fold:'/fold', chips:'/chips', allin:'/allin'});
  await sound.setEnabled(true);
  const gains = [];
  env.context().createGain = () => {
    const gain = {value: 1};
    gains.push(gain);
    return {gain, connect(){}, disconnect(){}};
  };
  env.finish();
  for (const cue of ['fold','chips','allin']) sound.cue(cue);
  await tick();
  assert.deepEqual(gains.map(g => g.value), [Math.sqrt(10), 1, 1]);
});

test('a completed wake does not repeat during a touch or outlive mute and teardown', async t => {
  const env=environment(t,'suspended'),p=new AudioSpritePlayer();
  t.after(()=>p.destroy());
  p.unlock();
  const ctx=env.context();
  ctx.createBuffer=()=>({});
  p.unlock(true);
  const first=env.sources[0];
  first.onended();
  assert.equal(first.onended,null);
  assert.ok(first.stopped);
  await tick();
  p.unlock(true);
  assert.equal(env.sources.length,1);
  p.suspend();
  p.unlock(true);
  p.setMuted(true);
  assert.ok(env.sources[1].stopped);
  p.unlock(true);
  assert.equal(env.sources.length,2);
  p.setMuted(false);
  p.unlock(true);
  p.destroy();
  assert.ok(env.sources[2].stopped);
  assert.equal(env.sources[2].onended,null);
});

test('interrupted or suspended audio never queues old sounds behind a pending resume', async t => {
  const env = environment(t), p = new AudioSpritePlayer();
  t.after(() => p.destroy());
  p.unlock();
  const ctx = p.runningContext;
  const gate = Promise.withResolvers();
  let calls = 0;
  ctx.resume = () => { calls++; return gate.promise; };
  env.finish();
  p.play('audio/a.wav'); await tick();
  ctx.state = 'interrupted';
  ctx.dispatchEvent(new Event('statechange'));
  assert.ok(env.sources[0].stopped);
  for (let i = 0; i < 200; i++) {
    p.play('audio/a.wav'); p.playFile('/pack.wav'); p.accent();
  }
  assert.equal(calls, 1);
  assert.equal(p.activeCount, 0);
  ctx.state = 'running'; ctx.dispatchEvent(new Event('statechange')); gate.resolve(); await tick();
  assert.equal(env.sources.length, 1);
  p.play('audio/b.wav'); await tick();
  assert.equal(env.sources.length, 2);
  ctx.state = 'suspended'; ctx.dispatchEvent(new Event('statechange'));
  assert.equal(calls, 2);
  assert.equal(p.activeCount, 0);
  p.destroy();
  assert.equal(ctx.onstatechange, null);
});

test('audio interrupted while decoding cannot start after the context stopped', async t => {
  const env = environment(t), p = new AudioSpritePlayer();
  t.after(() => p.destroy());
  p.play('audio/a.wav'); await tick();
  p.runningContext.state = 'interrupted';
  env.finish(); await tick();
  assert.equal(p.activeCount, 0);
  assert.equal(env.sources.length, 0);
});

test('lost ended callbacks expire by clip length, leaving loops and newer sounds alone', async t => {
  const env = environment(t), p = new AudioSpritePlayer();
  t.after(() => p.destroy());
  t.mock.timers.enable({apis:['setTimeout']});
  env.finish();
  const cancel = p.play('audio/b.wav');
  p.play('audio/a.wav');
  p.play('audio/b.wav', {loop:true});
  await tick();
  const late = env.sources[0].onended;
  t.mock.timers.tick(2999);
  assert.equal(p.activeCount, 3);
  t.mock.timers.tick(1);
  assert.equal(p.activeCount, 2);
  assert.ok(env.sources[0].stopped);
  assert.equal(env.sources[0].onended, null);
  cancel(); late();
  assert.equal(p.activeCount, 2);
  t.mock.timers.tick(30000);
  assert.equal(p.activeCount, 1);
  assert.ok(!env.sources[2].stopped);
});

test('limit includes pending decodes and protects higher priority cues', async t => {
  const env = environment(t), p = new AudioSpritePlayer();
  t.after(() => p.destroy());
  for (let i = 0; i < 60; i++) p.play('audio/a.wav');
  assert.equal(p.activeCount, 16);
  env.finish(); await tick();
  assert.equal(env.sources.length, 16);
  p.playFile('/pack.wav', 0); await tick();
  assert.equal(env.sources.length, 16);
  p.play('audio/b.wav', {}, 2); await tick();
  assert.equal(p.activeCount, 16);
  assert.ok(env.sources[0].stopped);
  assert.deepEqual(env.sources.at(-1).started,[0,3.1,1]);
  p.stop();
  assert.equal(p.activeCount, 0);
});

test('a stalled decode times out and cannot submit a stale cue', async t => {
  const env = environment(t), p = new AudioSpritePlayer();
  t.after(() => p.destroy());
  t.mock.timers.enable({apis:['setTimeout']});
  p.play('audio/a.wav'); await tick();
  t.mock.timers.tick(20000);
  assert.equal(p.activeCount, 0);
  env.finish(); await tick();
  assert.equal(env.sources.length, 0);
});
