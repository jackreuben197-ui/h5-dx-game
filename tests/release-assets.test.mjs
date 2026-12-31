import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { duplicateImages, verifyReleaseAssets } from '../scripts/release-assets.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'dx-release-assets-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function put(file, data = '') {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data));
  }
  const dx = 'mx-client/abc';
  put('index.html', '<script src="./assets/js/main.js?v=1"></script><script data-src="./assets/js/main-legacy-a.js"></script>');
  put('assets/js/main.js');
  put('assets/js/main-legacy-a.js', 'new URL("../images/photo.png",t.meta.url)');
  put('assets/images/photo.png');
  put('assets/css/main.css', 'a{background:url(../images/photo.png?#v)} b{fill:url(%23gradient)}');
  put('.vite/manifest.json', {
    main: { file: 'assets/js/main.js', css: ['assets/css/main.css'] },
    old: { file: 'assets/js/main-legacy-a.js', assets: ['assets/images/photo.png'] },
  });
  put(dx + '/mx-game.js');
  put(dx + '/.vite/manifest.json', { host: { file: 'mx-game.js' } });
  return { root, put, dx, verify: () => verifyReleaseAssets(root, dx) };
}

test('image audit groups identical bytes across public and src, not names', t => {
  const { root, put } = fixture(t);
  put('public/icons/a.png', 'first');
  put('src/features/b.PNG', 'first');
  put('src/icons/a.png', 'other');
  put('src/icons/c.txt', 'first');
  assert.deepEqual(duplicateImages(root), [['src/features/b.PNG', 'public/icons/a.png']]);
});

test('complete release with both bundles and external URLs passes', t => {
  const { put, verify } = fixture(t);
  put('assets/js/main.js', 'new URL("https://cdn.example.org/remote.png",import.meta.url)');
  assert.deepEqual(verify(), { references: 6, chunks: 3, legacy: 1 });
});

test('legacy assets absent from manifest are still checked, case sensitively', t => {
  const { put, verify } = fixture(t);
  put('assets/js/main-legacy-a.js', 'new URL("../images/Photo.png",t.meta.url); System.register(["./absent.js"],function(){});');
  assert.throws(verify, error => error.message.includes('main-legacy-a.js -> assets/images/Photo.png')
    && error.message.includes('main-legacy-a.js -> assets/js/absent.js'));
});

test('missing legacy assets in manifest block release even without a literal URL', t => {
  const { put, verify } = fixture(t);
  put('.vite/manifest.json', { old: { file: 'assets/js/main-legacy-a.js', assets: ['assets/images/unknown.webp'] } });
  assert.throws(verify, /main-legacy-a\.js -> assets\/images\/unknown\.webp/);
});

test('report missing lazy imports, CSS fonts, HTML icons and DX files together', t => {
  const { put, dx, verify } = fixture(t);
  put('index.html', '<link rel="icon" href="/icons/a.png">');
  put('assets/css/main.css', 'a{src:url("../fonts/absent.woff2")}');
  put(dx + '/.vite/manifest.json', { entry: { file: 'mx-game.js', dynamicImports: ['lazy'], assets: ['assets/lost.webp'] } });
  assert.throws(verify, error => ['icons/a.png', 'assets/fonts/absent.woff2', 'missing manifest key lazy',
    dx + '/assets/lost.webp'].every(ref => error.message.includes(ref)));
});
