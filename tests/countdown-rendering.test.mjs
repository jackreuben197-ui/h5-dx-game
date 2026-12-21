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

test('60 fps countdown covers the ring in 3 degree steps and expires at the server deadline', () => {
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
    assert.equal(masks.length, 120, 'one mask update per 3 degrees');
    const dot = nodes.get('mx-seat-timer-dot');
    const moves = () => dot.writes.filter(([key]) => key === 'transform').map(([, value]) => value);
    const path = moves();
    assert.equal(path.length, 120);
    assert.equal(new Set(path).size, 120);
    for (const [index, value] of path.entries()) {
      const degrees = 3 * index;
      assert.equal(masks[index][1], `conic-gradient(from 0deg, transparent 0deg ${degrees}deg, #000 ${degrees}deg 360deg)`);
      const [, x, y] = value.match(/^translate\(([^,]+)px, ([^)]+)px\)/);
      const angle = Math.atan2(Number(x), -Number(y)) * 180 / Math.PI;
      const error = (angle - degrees + 540) % 360 - 180;
      assert.ok(Math.abs(error) < 1, 'dot tracks the ring clockwise');
    }
    assert.equal(view.root.hidden, true);
    assert.equal(frames.size, 0, 'expired timers release their animation callback');

    // Model a stalled/throttled browser: no frame callback runs for two seconds.
    // Countdown does not depend on packets arriving once per second.
    const stalledTimer = { seat: 1, deadline: now / 1000 + 10, totalTime: 10 };
    view.render(stalledTimer);
    assert.equal(view.root.dataset.remaining, '10');
    const start = moves().at(-1);
    advance(2000);
    assert.notEqual(moves().at(-1), start);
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
    const dotBefore = moves().length;
    view.render({ seat: 1, deadline: now / 1000 + 20, totalTime: 20 }, true);
    assert.equal(moves().length, dotBefore + 1);
    assert.equal(ring.writes.length, before + 1);
    assert.equal(view.root.hidden, false);
    assert.equal(nodes.get('mx-seat-keep-seconds').textContent, '20s');
    view.destroy(); assert.equal(frames.size, 0);

    for (const rounded of [false, true]) {
      view = new SeatCountdownView(rounded);
      view.root.closest = () => ({ dataset: { tableLayout: 'balanced', orientation: 'portrait' } });
      view.render({ seat: 1, deadline: now / 1000 + 10, totalTime: 10 });
      const writes = () => nodes.get('mx-seat-timer-dot').writes.filter(([k]) => k === 'transform');
      const maskWrites = () => nodes.get('mx-seat-timer-ring').writes.filter(([k]) => k === 'maskImage');
      assert.equal(writes().length, 1, 'rounded path does not write an intermediate polygon position');
      advance(50); // 1.8 degrees, still inside the first step.
      assert.equal(writes().length, 1);
      assert.equal(maskWrites().length, 1);
      advance(50);
      assert.equal(writes().length, 2);
      assert.equal(maskWrites().length, 2);
      assert.ok(writes().every(([, value]) => !/rotate|NaN/.test(value)));
      view.destroy();
      assert.equal(frames.size, 0);
    }
  } finally {
    view?.destroy(); Date.now = oldNow;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  }
});
