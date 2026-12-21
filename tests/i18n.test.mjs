import test from 'node:test';
import assert from 'node:assert/strict';
import { i18nMgr } from '../.test-build/i18n/i18nMgr.js';
import { i18nLabel } from '../.test-build/i18n/i18nLabel.js';
import { H5EntryController } from '../.test-build/host/H5EntryController.js';
import { FakeTransport } from './helpers/protocol-fixture.mjs';
import { handValueTypeToString } from '../.test-build/logic/HandValueType.js';

// Minimal text-node surface: catches accidental replacement of inputs/images during refresh.
function element() {
  return {
    children: [], attributes: {},
    ownerDocument: { createTextNode: nodeValue => ({ nodeValue, parentNode: null }) },
    replaceChildren(...children) {
      this.children.forEach(child => child.parentNode = null);
      this.children = children;
      children.forEach(child => child.parentNode = this);
    },
    setAttribute(key, value) { this.attributes[key] = value; },
  };
}
test('registration sweeps stale references without refreshing live labels or requiring a language change', () => {
  // Use an isolated registry and simulate cleared WeakRefs without relying on GC timing.
  class Registry extends i18nMgr {
    static labels = new Set();
    static registrations = 0;
    static sweep;
  }
  const stale = Array.from({ length: 150 }, () => ({ deref: () => undefined }));
  for (const ref of stale) Registry.labels.add(ref);
  let refreshed = 0;
  const live = Array.from({ length: 160 }, () => ({ refreshLanguage() { refreshed++; } }));
  for (const label of live) Registry.register(label);
  assert.equal(Registry.labels.size, live.length);
  assert.equal(refreshed, 0);
  Registry.refreshAllLabel();
  assert.equal(refreshed, live.length);
});
test('shared CC language aliases, labels and hand types change synchronously in four languages', async () => {
  await i18nMgr.initLanguage();
  const node = element();
  i18nLabel.bind(node, () => i18nMgr.Get('UICreate_AutoRechage'));
  const text = node.children[0];
  const checkbox = { checked: true, value: '360', parentNode: node };
  node.children.push(checkbox);
  const seen = new Set();
  for (const locale of ['zh_CN', 'zh-Hant', 'en_US', 'pt_BR']) {
    assert.equal(i18nMgr.setLanguage(locale), true);
    assert.equal(node.children[0], text);
    assert.equal(text.nodeValue, i18nMgr.Get('UICreate_AutoRechage'));
    assert.notEqual(handValueTypeToString(1), 'adaptation10062');
    seen.add(text.nodeValue);
    assert.equal(node.children[1], checkbox);
    assert.equal(checkbox.checked, true);
    assert.equal(checkbox.value, '360');
  }
  assert.ok(seen.size >= 3);
  assert.equal(i18nMgr.setLanguage('invalid'), false);
  i18nMgr.setLanguage('cn');
});
test('updating a bound value uses the newest amount after language changes', async () => {
  await i18nMgr.initLanguage();
  const node = element();
  i18nLabel.bind(node, () => `${i18nMgr.Get('UITexas_call')} 10`);
  i18nLabel.bind(node, () => `${i18nMgr.Get('UITexas_call')} 25`);
  i18nLabel.bind(node, () => i18nMgr.Get('UITexas_call'), 'aria-label');
  i18nMgr.setLanguage('en');
  assert.equal(node.children[0].nodeValue, `${i18nMgr.Get('UITexas_call')} 25`);
  assert.equal(node.attributes['aria-label'], i18nMgr.Get('UITexas_call'));
  assert.equal(i18nMgr.Get('missing', ['A', 2], '{0}/{1}/##'), 'A/2/A');
  i18nMgr.setLanguage('cn');
});
test('H5 syncLanguage refreshes existing labels without entering or leaving the room', async () => {
  await i18nMgr.initLanguage();
  const transport = new FakeTransport();
  const entry = new H5EntryController(transport, {
    enter() { assert.fail('language must not re-enter'); },
    leave() { assert.fail('language must not leave'); },
  });
  const node = element();
  i18nLabel.bind(node, () => i18nMgr.Get('UITexas_AddChips'));
  transport.emit('syncLanguage', { locale: 'en' });
  assert.equal(i18nMgr.language, 'en');
  assert.equal(node.children[0].nodeValue, i18nMgr.Get('UITexas_AddChips'));
  entry.destroy();
  i18nMgr.setLanguage('cn');
});

test('coin labels are neutral in club and official versions in all languages', async () => {
  await i18nMgr.initLanguage();
  const transport = new FakeTransport();
  const entry = new H5EntryController(transport, {});
  const node = element();
  i18nLabel.bind(node, () => i18nMgr.Get('Wallet_Balance'));
  try {
    for (const [locale, coin] of [['cn', '币'], ['zh', '幣'], ['en', 'Coins'], ['pt', 'Moedas']]) {
      i18nMgr.setLanguage(locale);
      assert.ok(i18nMgr.Get('Wallet_Balance').includes(coin));
      transport.emit('syncGlobalConfig', { raw: { channel_package_diamond_free_mode: true } });
      assert.ok(node.children[0].nodeValue.includes(coin));
      assert.equal(i18nMgr.Get('UICommon_Coin'), coin);
      const name = 'UC 联盟币 Union Coins Moedas da União';
      assert.equal(i18nMgr.Get('missing', [name, 10], '{0}: {1}UC / 2UC币 / SUCCESS'), `${name}: 10${coin} / 2${coin} / SUCCESS`);
      transport.emit('syncGlobalConfig', { raw: { channel_package_diamond_free_mode: false } });
      assert.ok(node.children[0].nodeValue.includes(coin));
      assert.equal(i18nMgr.Get('missing', [10], '{0}UC'), `10${coin}`);
    }
  } finally {
    entry.destroy();
    i18nMgr.setClubLinkMode(false);
    i18nMgr.setLanguage('cn');
  }
});

test('the club entry marker keeps coin labels when the diamond-free feature is disabled', async () => {
  await i18nMgr.initLanguage();
  const previous = globalThis.document;
  try {
    globalThis.document = { documentElement: { hasAttribute: name => name === 'data-channel-package' } };
    i18nMgr.setClubLinkMode(false);
    i18nMgr.setLanguage('cn');
    assert.equal(i18nMgr.Get('Wallet_Balance'), '币余额');
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test('system setting mute-all and power-saving keys resolve in all four DX languages', async () => {
  await i18nMgr.initLanguage();
  try {
    const expected = [
      ['cn', '一键静音', '一键省电'],
      ['zh', '一鍵靜音', '一鍵省電'],
      ['en', 'Mute All', 'Power Saving'],
      ['pt', 'Silenciar todos', 'Economia de energia'],
    ];
    for (const [locale, mute, powerSaving] of expected) {
      assert.equal(i18nMgr.setLanguage(locale), true);
      assert.equal(i18nMgr.Get('UIGameplaySetting_OneKeyMute'), mute);
      assert.equal(i18nMgr.Get('UIGameplaySetting_OneKeyPowerSaving'), powerSaving);
    }
  } finally {
    i18nMgr.setLanguage('cn');
  }
});
