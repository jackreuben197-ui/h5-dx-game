import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { resolveH5Workspace, tableWarmup } from '../scripts/h5-workspace.mjs';

test('table warmup gates private links on route paint or the earlier H5 first paint', async () => {
  const calls = [];
  const router = { async isReady() { calls.push('ready'); } };
  const paint = { async waitForH5FirstPaint() { calls.push('first'); } };
  assert.equal(await tableWarmup(router, () => false, paint), true);
  assert.deepEqual(calls, ['ready']);
  await tableWarmup(router, () => true, paint);
  assert.deepEqual(calls, ['ready', 'ready', 'first']);
  paint.waitForH5RoutePaint = async r => { assert.equal(r, router); calls.push('route'); };
  await tableWarmup(router, () => true, paint);
  assert.deepEqual(calls.slice(3), ['ready', 'route']);
});

test('iOS skips table warmup on both public and private links, including desktop-mode iPadOS', async () => {
  const router = { async isReady() {} };
  const paint = { async waitForH5RoutePaint() { assert.fail('iOS should not wait for a warmup frame'); } };
  for (const device of [
    { userAgent: 'Mozilla/5.0 (iPhone)' },
    { userAgent: 'Mozilla/5.0 (iPad)' },
    { userAgent: 'Mozilla/5.0 (iPod)' },
    { userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 },
  ]) {
    for (const channel of [false, true]) {
      assert.equal(await tableWarmup(router, () => channel, paint, device), false);
    }
  }
  assert.equal(await tableWarmup(router, () => false, paint, { platform: 'MacIntel', maxTouchPoints: 0 }), true);
  assert.equal(await tableWarmup(router, () => false, paint, { userAgent: 'Android', maxTouchPoints: 5 }), true);
});

function fixture(t) {
  const workspace = mkdtempSync(join(tmpdir(), 'mx-h5-workspace-'));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  const mx = join(workspace, 'h5-mx-game');
  mkdirSync(mx);
  const install = (shell) => {
    const vite = join(shell, 'node_modules/vite/dist/node/index.js');
    mkdirSync(dirname(vite), { recursive: true });
    writeFileSync(vite, '');
    return shell;
  };
  return { workspace, mx, install };
}

test('dev and release default to the same independent sibling H5 even when an old copy exists', t => {
  const { workspace, mx, install } = fixture(t);
  const sibling = install(join(workspace, 'h5-game'));
  install(join(mx, 'deps/h5-game'));
  assert.equal(resolveH5Workspace(mx, ''), sibling);
});

test('an old embedded H5 cannot silently replace a missing independent checkout', t => {
  const { mx, install } = fixture(t);
  install(join(mx, 'deps/h5-game'));
  assert.throws(() => resolveH5Workspace(mx, ''), /H5 依赖未安装.*h5-game/);
});

test('MX_H5_ROOT can select another installed H5 with absolute or MX-relative paths', t => {
  const { workspace, mx, install } = fixture(t);
  const explicit = install(join(workspace, 'custom-h5'));
  install(join(workspace, 'h5-game'));
  assert.equal(resolveH5Workspace(mx, explicit), explicit);
  assert.equal(resolveH5Workspace(mx, '../custom-h5'), explicit);
});

test('a missing explicit workspace fails instead of falling back to a different H5', t => {
  const { workspace, mx, install } = fixture(t);
  install(join(workspace, 'h5-game'));
  assert.throws(() => resolveH5Workspace(mx, '../missing-h5'), /missing-h5/);
});
