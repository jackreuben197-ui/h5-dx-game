import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const result = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export { TableSound } from './src/assets/style1/audio/TableSound.ts';
    export { PropSoundCache } from './src/assets/style1/audio/PropSoundCache.ts';
    export { resourceFootprint } from './src/logic/ResourceFootprint.ts';
  ` },
  write: false, bundle: true, format: 'esm', platform: 'browser',
  plugins: [{ name: 'no-table-sprites', setup(b) {
    b.onResolve({ filter: /^virtual:mx-media$/ }, () => ({ namespace: 'test', path: 'media' }));
    b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: 'export const media = {}' }));
  } }],
});
const {TableSound, PropSoundCache, resourceFootprint} = await import('data:text/javascript;base64,' +
  Buffer.from(result.outputFiles[0].text).toString('base64'));
const flush = () => new Promise(resolve => setImmediate(resolve));
const sample = () => ({ length: 10, numberOfChannels: 2, duration: 1 });

async function fixture(t, tableSounds) {
  const requests = [], sources = [], native = [], contexts = [];
  const old = new Map(['document','Audio','AudioContext','fetch'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  globalThis.document = Object.assign(new EventTarget(), {
    hidden: false, createElement: () => ({ append(){}, remove(){} }),
  });
  globalThis.Audio = class {
    constructor(src) { this.src = src; native.push(this); }
    async play() { this.played = true; }
    pause() { this.paused = true; }
    removeAttribute() {}
    remove() {}
  };
  globalThis.fetch = async (url, {signal}) => {
    requests.push({url,signal});
    return {ok:true, arrayBuffer: async () => new ArrayBuffer(8)};
  };
  globalThis.AudioContext = class {
    state = 'running';
    destination = {};
    constructor() { contexts.push(this); }
    async decodeAudioData() { return sample(); }
    createBufferSource() {
      const source = {
        connect(dest){ this.dest = dest; },
        start(...args){ this.args = args; },
        stop(){ this.stopped = true; },
        disconnect(){ this.disconnected = true; },
      };
      sources.push(source);
      return source;
    }
    async close() { this.state = 'closed'; }
  };
  const table = new TableSound(tableSounds), owner = new Set();
  t.after(() => {
    table.destroy();
    for (const [k,d] of old) {
      if (d) Object.defineProperty(globalThis,k,d);
      else delete globalThis[k];
    }
    assert.deepEqual(resourceFootprint().audioBuffers,{count:0,bytes:0});
  });
  await table.setEnabled(true);
  return { table, owner, requests, sources, native, contexts, context:contexts[0],
    play: (url='fish.ogg') => table.playExternalEffect(url, owner, 'prop') };
}

test('overlapping throws share a decode but each plays the complete clip independently', async t => {
  const {play, table, owner, requests, sources, native, context} = await fixture(t);
  const stop = play(); play(); await flush();
  assert.equal(requests.length,1);
  assert.equal(native.length,0);
  assert.equal(sources.length,2);
  assert.equal(sources[0].buffer,sources[1].buffer);
  assert.equal(sources[0].dest,context.destination);
  assert.deepEqual(sources[0].args,[]);
  assert.equal(table.decodedBytes,80);
  assert.equal(table.activeCount,2);
  stop(); stop();
  assert.ok(sources[0].stopped && sources[0].disconnected);
  assert.equal(owner.size,1);
  sources[1].onended();
  assert.ok(sources[1].disconnected);
  assert.equal(sources[1].onended,null);
  assert.equal(owner.size+table.activeCount,0);
});

test('late decode after mute or owner cancellation cannot restart playback', async t => {
  const {play, table, owner, native, sources, context} = await fixture(t);
  const {promise,resolve} = Promise.withResolvers();
  context.decodeAudioData = () => promise;
  play()(); play(); await flush();
  await table.setEnabled(false);
  await table.setEnabled(true);
  resolve(sample()); await flush();
  assert.equal(native.length+sources.length+owner.size+table.activeCount,0);
  play(); await flush();
  document.hidden=true;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.ok(sources[0].stopped && sources[0].disconnected);
  play(); await flush();
  assert.equal(sources.length,1);
});

test('teardown cancels fetch and does not repopulate buffers after late decode', async t => {
  const {play, table, context, owner, sources, native, requests} = await fixture(t);
  const {promise,resolve} = Promise.withResolvers();
  context.decodeAudioData = () => promise;
  play(); await flush();
  play('ball.ogg');
  table.destroy();
  assert.ok(requests.every(r=>r.signal.aborted));
  resolve(sample()); await flush();
  assert.equal(context.state,'closed');
  assert.equal(sources.length+native.length+owner.size+table.activeCount+table.decodedBytes,0);
});

test('native fallback handles failed decode and unavailable context, while remote emoji bypass caching', async t => {
  const {play, table, owner, native, requests, context} = await fixture(t);
  context.decodeAudioData = async () => { throw new Error('codec'); };
  play(); await flush();
  assert.equal(native[0].src,'fish.ogg');
  native[0].onended();
  assert.equal(owner.size,0);
  table.playExternalEffect('remote.mp3');
  context.state='suspended';
  play('other.ogg');
  assert.equal(native.length,3);
  assert.equal(requests.length,1);
  assert.equal(table.cachedCount,0);
  table.destroy();
  assert.ok(native.every(e=>e.paused));
});

test('foreground and user gestures recover interrupted audio without replaying hidden tasks', async t => {
  const {table, play, context, contexts, owner, sources} = await fixture(t);
  const generation = table.playbackGeneration;
  let attempts = 0;
  context.resume = async () => {
    if (++attempts === 1) throw new Error('Gesture required');
    context.state = 'running';
    context.onstatechange();
  };
  play(); await flush();
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  context.state = 'interrupted';
  context.onstatechange();
  assert.equal(attempts, 0);
  assert.equal(owner.size + table.activeCount, 0);
  assert.notEqual(table.playbackGeneration, generation);
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  await flush();
  document.dispatchEvent(new Event('touchend'));
  await flush();
  assert.equal(attempts, 1);
  assert.equal(contexts.length, 2);
  assert.equal(context.state, 'closed');
  assert.equal(context.onstatechange, null);
  assert.equal(sources.length, 1);
  play(); await flush();
  assert.equal(sources.length, 2);
  await table.setEnabled(false);
  contexts[1].state = 'suspended'; contexts[1].onstatechange();
  document.dispatchEvent(new Event('pointerdown'));
  assert.equal(attempts, 1);
  assert.equal(contexts.length, 2);
  assert.equal(table.activeCount, 0);
});

test('a stuck resume survives a gesture burst with one pending request and one wake per context', async t => {
  const {table,context,contexts,sources,requests} = await fixture(t, {deal:'/deal.wav'});
  t.mock.timers.enable({apis:['setTimeout']});
  let now = 0, calls = 0;
  t.mock.method(performance, 'now', () => now);
  const gate = Promise.withResolvers();
  const proto = Object.getPrototypeOf(context);
  proto.createBuffer = () => ({silent:true});
  proto.resume = () => { calls++; return gate.promise; };
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  context.state = 'suspended';
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  const tap = () => {
    for (const name of ['pointerdown','touchend','click']) document.dispatchEvent(new Event(name));
  };
  for (let i = 0; i < 20; i++) {
    tap();
    for (let j = 0; j < 10; j++) table.cue('deal');
    now += 10;
    t.mock.timers.tick(10);
  }
  assert.equal(calls,1);
  assert.equal(sources.length,1);
  assert.equal(requests.length,0);
  assert.equal(table.activeCount,0);
  // Gesture traffic must not postpone the original 250 ms watchdog.
  now += 50;
  t.mock.timers.tick(50);
  tap();
  assert.equal(contexts.length,2);
  assert.equal(context.state,'closed');
  assert.ok(sources[0].stopped && sources[0].disconnected);
  assert.equal(sources.length,2);
  gate.reject(new Error('late result from the closed context'));
  await flush();
  assert.equal(contexts[1].state,'running');
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.ok(sources[1].stopped && sources[1].disconnected);
  assert.equal(sources[1].onended,null);
  tap();
  assert.equal(sources.length,2);
});

test('lost prop and emoji callbacks clear both the table and external owner', async t => {
  const {table, play, owner, sources, native} = await fixture(t);
  t.mock.timers.enable({apis:['setTimeout']});
  play(); table.playExternalEffect('remote.mp3',owner); await flush();
  assert.equal(table.activeCount, 2);
  t.mock.timers.tick(3000);
  assert.equal(owner.size, 1);
  assert.ok(sources[0].stopped && sources[0].disconnected);
  t.mock.timers.tick(17000);
  assert.equal(owner.size + table.activeCount, 0);
  assert.ok(native[0].paused);
});

test('LRU bounds PCM bytes, avoids retaining oversize audio and drops idle entries', async t => {
  const {context,requests} = await fixture(t);
  t.mock.timers.enable({apis:['setTimeout']});
  const cache = new PropSoundCache(160);
  t.after(()=>cache.destroy());
  const get = url => cache.get(context,url);
  const a = await get('a'), b = await get('b');
  assert.equal(await get('a'),a);
  await get('c');
  assert.equal(await get('a'),a);
  assert.notEqual(await get('b'),b);
  assert.equal(requests.length,4);
  assert.equal(cache.decodedBytes,160);
  context.decodeAudioData = async () => ({...sample(),length:1000});
  await get('big'); await get('big');
  assert.equal(requests.length,6);
  assert.deepEqual(resourceFootprint().audioBuffers,{count:2,bytes:160});
  t.mock.timers.tick(29999);
  assert.equal(cache.cachedCount,2);
  t.mock.timers.tick(1);
  assert.equal(cache.decodedBytes+cache.cachedCount,0);
});

test('external effects evict the oldest at eight and release ownership on pause', async t => {
  const {table, owner, native} = await fixture(t);
  for (let i=0; i<12; i++) table.playExternalEffect('emoji.ogg', owner);
  assert.equal(owner.size, 8);
  assert.equal(table.activeCount, 8);
  assert.ok(native.slice(0, 4).every(audio => audio.paused && !audio.onpause));
  native.at(-1).onpause();
  assert.equal(owner.size, 7);
  await table.setEnabled(false);
  assert.equal(owner.size, 0);
});
