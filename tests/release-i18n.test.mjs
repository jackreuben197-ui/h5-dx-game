import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { prepareReleaseI18n } from '../scripts/release-i18n.mjs';

const key = 'UIOfficialB_PlayWithFriends';
const labels = { 'zh-CN': '和好友一起玩', 'zh-TW': '與好友一起玩', en: 'Play with friends', pt: 'Jogue com amigos' };
const write = (path, content) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, content); };
function runtime(labelsByLocale) {
  const data = Object.fromEntries(Object.entries(labelsByLocale).map(([locale, label]) => [locale, { [key]: label }]));
  return `const data = ${JSON.stringify(data)}; let current = 'zh-CN';
    globalThis.__H5_CC_I18N__ = {
      getAllLocales: () => Object.keys(data), setLocale: locale => { current = locale; },
      get: (key, fallback) => data[current]?.[key] || fallback || key,
    };`;
}
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'mx-release-i18n-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const shell = join(root, 'checkout/h5-game');
  const stage = join(root, 'temporary/h5');
  const local = join(root, 'checkout/h5-cc-i18n/dist/h5-cc-i18n.min.js');
  const installed = join(shell, 'node_modules/@silenthill/h5-cc-i18n/dist/h5-cc-i18n.min.js');
  const target = join(stage, 'public/h5-cc-i18n.min.js');
  write(join(shell, 'src/Friends.vue'), `<span :title="t('${key}')">{{ t('${key}') }}</span>`);
  write(join(shell, 'public/h5-cc-i18n.min.js'), 'original checkout remains untouched');
  return { shell, stage, local, installed, target };
}

test('staged release uses the original H5 sibling runtime instead of the older installed package', async t => {
  const { shell, stage, local, installed, target } = fixture(t);
  write(local, runtime(labels));
  write(installed, runtime(Object.fromEntries(Object.keys(labels).map(locale => [locale, '']))));
  assert.equal(await prepareReleaseI18n(shell, stage), local);
  assert.equal(readFileSync(target, 'utf8'), readFileSync(local, 'utf8'));
  assert.equal(readFileSync(join(shell, 'public/h5-cc-i18n.min.js'), 'utf8'), 'original checkout remains untouched');
  const context = {};
  runInNewContext(readFileSync(target, 'utf8'), context);
  for (const [locale, label] of Object.entries(labels)) {
    context.__H5_CC_I18N__.setLocale(locale);
    assert.equal(context.__H5_CC_I18N__.get(key), label);
  }
});

test('split bundles load translations for validation and ship every referenced locale', async t => {
  const { shell, stage, local } = fixture(t);
  const all = { ...labels, de: 'Deutsch' };
  write(local, `const data = {}; let current;
    globalThis.__H5_CC_I18N__ = {
      getAllLocales: () => ${JSON.stringify(Object.keys(all))},
      getLocaleUrl: l => 'i18n/' + l + '.js', registerLocale: (l, d) => data[l] = d,
      hasLocale: l => l in data, setLocale: l => current = l, get: k => data[current]?.[k]
    };`);
  for (const [locale, label] of Object.entries(all)) {
    write(join(dirname(local), 'i18n', locale + '.js'),
      `this.__H5_CC_I18N__.registerLocale(${JSON.stringify(locale)}, ${JSON.stringify({ [key]: label })});`);
  }
  await prepareReleaseI18n(shell, stage);
  for (const locale of Object.keys(all)) {
    const path = join('i18n', locale + '.js');
    assert.equal(readFileSync(join(stage, 'public', path), 'utf8'), readFileSync(join(dirname(local), path), 'utf8'));
  }
});

test('an embedded H5 checkout resolves the shared workspace language source', async t => {
  const { shell, stage, local, target } = fixture(t);
  const embedded = join(dirname(shell), 'h5-mx-game/deps/h5-game');
  write(join(embedded, 'src/Report.vue'), `<span>{{ t('${key}') }}</span>`);
  write(local, runtime(labels));
  assert.equal(await prepareReleaseI18n(embedded, stage), local);
  assert.equal(readFileSync(target, 'utf8'), readFileSync(local, 'utf8'));
});

test('a checkout without a sibling runtime uses its installed shared package', async t => {
  const { shell, stage, installed, target } = fixture(t);
  write(installed, runtime(labels));
  assert.equal(await prepareReleaseI18n(shell, stage), installed);
  assert.equal(readFileSync(target, 'utf8'), readFileSync(installed, 'utf8'));
});

test('missing official translations stop the release and preserve the previous staged runtime', async t => {
  const { shell, stage, installed, target } = fixture(t);
  write(installed, runtime({ ...labels, 'zh-CN': key, pt: '' }));
  write(target, 'previous runtime');
  await assert.rejects(prepareReleaseI18n(shell, stage), error => {
    assert.match(error.message, /zh-CN\/UIOfficialB_PlayWithFriends/);
    assert.match(error.message, /pt\/UIOfficialB_PlayWithFriends/);
    return true;
  });
  assert.equal(readFileSync(target, 'utf8'), 'previous runtime');
});

test('all four supported languages must exist in the runtime', async t => {
  const { shell, stage, installed } = fixture(t);
  const { pt, ...incomplete } = labels;
  write(installed, runtime(incomplete));
  await assert.rejects(prepareReleaseI18n(shell, stage), /缺少官方 B 文案：pt/);
});

test('official keys used in conditional titles and nested components are also checked', async t => {
  const { shell, stage, installed } = fixture(t);
  write(installed, runtime(labels));
  write(join(shell, 'src/nested/News.vue'), `<h1>{{ t(detail ? 'UIOfficialB_NewsDetail' : 'UIOfficialB_News') }}</h1>`);
  await assert.rejects(prepareReleaseI18n(shell, stage), error => {
    assert.match(error.message, /zh-CN\/UIOfficialB_NewsDetail/);
    assert.match(error.message, /zh-CN\/UIOfficialB_News/);
    return true;
  });
});

test('missing or invalid shared runtimes fail before staging a release', async t => {
  const { shell, stage, installed } = fixture(t);
  await assert.rejects(prepareReleaseI18n(shell, stage), /缺少共享语言包/);
  write(installed, 'globalThis.__H5_CC_I18N__ = {};');
  await assert.rejects(prepareReleaseI18n(shell, stage), /共享语言包运行时无效/);
});
