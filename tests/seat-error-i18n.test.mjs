import test from 'node:test';
import assert from 'node:assert/strict';
import { i18nMgr } from '../.test-build/i18n/i18nMgr.js';
import { CPErrorCode } from '../.test-build/i18n/CPErrorCode.js';

test('older H5 hosts missing seat restriction keys use shared vocabulary in all four languages', async t => {
  const previous = globalThis.__H5_CC_I18N__;
  let locale = 'zh-CN';
  globalThis.__H5_CC_I18N__ = {
    getCurrentLocale: () => locale,
    setLocale(value) { locale = value; },
    get: key => key === 'host_title' ? 'Hosted title' : key,
  };
  t.after(() => {
    if (previous === undefined) delete globalThis.__H5_CC_I18N__;
    else globalThis.__H5_CC_I18N__ = previous;
    i18nMgr.setLanguage('cn');
  });
  await i18nMgr.initLanguage();
  for (const [language, expected] of [
    ['cn', 'IP相同，无法坐下'], ['zh', 'IP相同，無法坐下'],
    ['en', "Same IP, can't sit down"], ['pt', 'Mesmo IP, não pode participar'],
  ]) {
    i18nMgr.setLanguage(language);
    assert.equal(CPErrorCode.ServerErrorDescription(31027), expected);
    assert.equal(i18nMgr.Get('host_title'), 'Hosted title');
    assert.equal(i18nMgr.Get('unknown_key', [], 'Default text'), 'Default text');
  }
  i18nMgr.setLanguage('cn');
  assert.equal(CPErrorCode.ServerErrorDescription(31028), 'GPS位置相近，无法坐下');
});
