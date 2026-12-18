import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { scanConfigs } from '../src/assets/style1/build/asset-config.mjs';

const built = await build({
  entryPoints: ['src/assets/style1/table/components/SeatCountdownView/SeatCountdownView.ts'],
  bundle: true, write: false, format: 'esm',
  plugins: [{ name: 'countdown-dom', setup(b) {
    b.onResolve({ filter: /\/(dom|SpriteAtlas|i18nLabel|i18nMgr)\.js$/ }, args => ({ path: args.path.split('/').at(-1), namespace: 'test' }));
    b.onLoad({ filter: /.*/, namespace: 'test' }, ({ path }) => ({ contents: {
      'dom.js': 'export const element = (...args) => globalThis.countdownNode(...args);',
      'SpriteAtlas.js': 'export const SpriteAtlas = { mask() {} };',
      'i18nLabel.js': 'export const i18nLabel = { bind() {} };',
      'i18nMgr.js': 'export const i18nMgr = { Get: key => key };',
    }[path] }));
  } }],
});
const { SeatCountdownView } = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));

test('countdown masks use their small source images in production instead of an atlas', () => {
  const catalog = scanConfigs('src/assets/style1');
  for (const path of ['raw/ui/timerRing.png', 'raw/ui/timerDot.png']) {
    assert.equal(catalog.images.get(path).pack, false, path);
  }
});

test('60 fps countdown bounds mask variants, keeps smooth motion and expires at the server deadline', () => {
  const previous = Object.fromEntries(['countdownNode', 'requestAnimationFrame', 'cancelAnimationFrame'].map(key => [key, globalThis[key]]));
  const oldNow = Date.now, frames = new Map(), nodes = new Map();
  let now = 100000, serial = 0;
  globalThis.countdownNode = (_tag, cls) => {
    const writes = [];
    const node = { children: [], writes, dataset: {}, hidden: false, textContent: '',
      style: new Proxy({ setProperty(key, value) { this[key] = value; } }, { set(target, key, value) { writes.push([key, value]); target[key] = value; return true; } }),
      classList: { toggle() {} }, append(...children) { this.children.push(...children); },
      closest() { return { dataset: { tableLayout: 'original', orientation: 'portrait' } }; }, remove() {},
    };
    nodes.set(cls, node); return node;
  };
  Date.now = () => now;
  globalThis.requestAnimationFrame = fn => { frames.set(++serial, fn); return serial; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  let view;
  const advance = ms => {
    now += ms;
    const callbacks = [...frames.values()]; frames.clear();
    callbacks.forEach(callback => callback(now));
  };
  try {
    view = new SeatCountdownView();
    const timer = { seat: 1, deadline: 125, totalTime: 25 };
    view.render(timer);
    for (let i = 0; i < 1500; i++) advance(1000 / 60);
    advance(1);
    const masks = nodes.get('mx-seat-timer-ring').writes.filter(([key]) => key === 'maskImage');
    assert.ok(masks.length <= 360, `mask writes: ${masks.length}`);
    assert.ok(nodes.get('mx-seat-timer-dot').writes.length >= 1400, 'handle motion still follows every animation frame');
    assert.equal(view.root.hidden, true);
    assert.equal(frames.size, 0, 'expired timers release their animation callback');

    // Model a stalled/throttled browser: no frame callback runs for two seconds.
    // Countdown does not depend on packets arriving once per second.
    const stalledTimer = { seat: 1, deadline: now / 1000 + 10, totalTime: 10 };
    view.render(stalledTimer);
    assert.equal(view.root.dataset.remaining, '10');
    advance(2000);
    assert.equal(view.root.dataset.remaining, '8', 'a delayed frame skips elapsed seconds');
    view.render({ ...stalledTimer });
    assert.equal(view.root.dataset.remaining, '8', 'an unrelated snapshot cannot restart the clock');
    assert.equal(frames.size, 1, 'repeated snapshots do not multiply frame loops');

    const delayedPacketTimer = { seat: 1, deadline: now / 1000 + 10, totalTime: 10 };
    advance(2000);
    view.render(delayedPacketTimer);
    assert.equal(view.root.dataset.remaining, '8', 'a packet arriving two seconds late keeps its original deadline');

    // A new timer and an extension must reset the cached gradient even at the same angle.
    view.render({ seat: 1, deadline: now / 1000 + 10, totalTime: 10 }, true);
    const ring = nodes.get('mx-seat-timer-ring');
    const before = ring.writes.length;
    view.render({ seat: 1, deadline: now / 1000 + 20, totalTime: 20 }, true);
    assert.equal(ring.writes.length, before + 1);
    assert.equal(view.root.hidden, false);
    assert.equal(nodes.get('mx-seat-keep-seconds').textContent, '20s');
    view.destroy(); assert.equal(frames.size, 0);
  } finally {
    view?.destroy(); Date.now = oldNow;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  }
});
