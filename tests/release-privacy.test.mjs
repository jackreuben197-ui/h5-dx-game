import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { verifyReleasePrivacy } from '../scripts/release-privacy.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'release-privacy-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { check: () => verifyReleasePrivacy(root), write(file, data) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), data);
  } };
}

const publicInfo = { version: '1.0.0', buildId: '0123456789abcdef', builtAt: '2026-12-31T00:00:00Z' };

test('permits reviewed licenses, language runtime and diagnostic version fields', t => {
  const { write, check } = fixture(t);
  write('version.json', JSON.stringify(publicInfo));
  write('locales.min.js', 'window.__H5_CC_I18N__={}');
  write('assets/js/tableDiagnostics.js', '/* https://github.com/zloirock/core-js */');
  assert.equal(check(), 3);
  write('version.json', JSON.stringify({ ...publicInfo, revision: 'internal' }));
  assert.throws(check, /unexpected version metadata/);
});

for (const [file, data, category] of [
  ['assets/js/app.js', 'pkg={devDependencies:{}}', /dependency/],
  ['assets/js/debugConsole-abc.js', '', /development console/],
  ['assets/js/debugConsole-legacy-x_y.js', '', /development console/],
  ['assets/js/index.js', 'window.__H5_DEBUG_CONSOLE__={}', /development console/],
  ['assets/js/index-legacy.js', 'window.__log={}', /development console/],
  ['assets/css/app.css', '.h5-debug-console__toggle{}', /development console/],
  ['assets/js/embedded.js', 'localStorage.getItem("h5_debug")', /development console/],
  ['assets/js/game-legacy.js', 'https://github.com/example/private-project', /repository link/],
  ['i18n/locale.en.js', '@silenthill/example', /internal project/],
  ['mx-client/build/.vite/manifest.json', '{}', /private build file/],
  ['mx-client/build/assets/test.skel', Buffer.from('\0C:/Users/example/Desktop/img'), /source information/],
  ['assets/js/app.js.map', '{}', /private build file/],
  ['assets/js/abc.js', '//# sourceMappingURL=data:application/json;base64,', /source information/],
  ['.env.production', '', /private build file/],
  ['config.json', 'glpat-' + 'x'.repeat(22), /credential/],
]) {
  test('blocks ' + file + ' without echoing private data', t => {
    const { write, check } = fixture(t);
    write(file, data);
    assert.throws(check, error => category.test(error.message) && error.message.includes(file)
      && !error.message.includes('private-project') && !error.message.includes('glpat-'));
  });
}
