import test from 'node:test';
import assert from 'node:assert/strict';
import { partnerMode } from '../.test-build/host/PartnerMode.js';
import { H5EntryController } from '../.test-build/host/H5EntryController.js';
import { H5BridgeTransport } from '../.test-build/host/H5BridgeTransport.js';
import { DiamondPurchaseService } from '../.test-build/logic/DiamondPurchaseService.js';
import { FakeTransport } from './helpers/protocol-fixture.mjs';

test.afterEach(() => partnerMode.clear());
const game = () => ({
  getState: () => ({ phase: 'hidden' }),
  leave() {},
  element: { style: { setProperty() {} } },
});

test('the actual H5 bridge receiver installs restrictions and clears them on logout and host destruction', () => {
  const win = { H5Bridge: { onMessgeRecv() {} } };
  const transport = new H5BridgeTransport(win);
  const entry = new H5EntryController(transport, game());
  transport.start();
  win.CocosBridge.sendMessage('syncPartnerMode', {
    partnerId: 1,
    entryMode: 2,
    token: 'a',
    hideRecharge: true,
  });
  assert.equal(partnerMode.blocksPurchase, true);
  win.CocosBridge.sendMessage('syncToken', { token: '' });
  assert.equal(partnerMode.blocksPurchase, false);
  win.CocosBridge.sendMessage('syncPartnerMode', {
    partnerId: 2,
    entryMode: 1,
    token: 'b',
    hideRecharge: true,
  });
  entry.destroy();
  transport.destroy();
  assert.equal(partnerMode.blocksPurchase, false);
});

test('fresh account messages cannot inherit earlier restrictions; mode-before-token synchronization remains valid', () => {
  const transport = new FakeTransport(),
    entry = new H5EntryController(transport, game());
  transport.emit('syncToken', { token: 'old' });
  transport.emit('syncPartnerMode', {
    partnerId: 1,
    entryMode: 2,
    token: 'new',
    hideRecharge: true,
  });
  transport.emit('syncToken', { token: 'new' });
  assert.equal(partnerMode.blocksPurchase, true);
  transport.emit('syncToken', { token: 'ordinary-account' });
  assert.equal(partnerMode.blocksPurchase, false);
  entry.destroy();
});

test('redirect actions are delegated to H5; explicit show permits normal purchase', () => {
  const sent = [];
  partnerMode.set(
    {
      partnerId: 1,
      token: 'a',
      features: {
        recharge: { action: 'redirect' },
        diamond: { action: 'show' },
        customer_service: { action: 'hide' },
      },
    },
    (key) => sent.push(key),
  );
  assert.equal(partnerMode.isHidden('recharge'), false);
  assert.equal(partnerMode.intercept('recharge'), true);
  assert.deepEqual(sent, ['recharge']);
  assert.equal(partnerMode.intercept('customer_service'), true);
  assert.equal(partnerMode.blocksPurchase, true);
  partnerMode.set({ partnerId: 1, hideRecharge: false, hideDiamond: false }, () => {});
  assert.equal(partnerMode.blocksPurchase, false);
});

test('blocked accounts do not fetch a catalog, order diamonds, or apply to become a trader', async () => {
  partnerMode.set({ partnerId: 1, hideRecharge: true }, () => {});
  const requests = [],
    service = new DiamondPurchaseService(
      {
        request: (...args) => {
          requests.push(args);
          return Promise.resolve({});
        },
      },
      new AbortController().signal,
    );
  await assert.rejects(service.catalog());
  await assert.rejects(service.order({ price_id: 1, pay_id: 1, gold_count: 10, pay_price: 1 }));
  await assert.rejects(service.applyTrader());
  assert.deepEqual(requests, []);
});

test('cached table restoration waits until H5 identity and policy initialization completes', () => {
  const previous = globalThis.sessionStorage;
  const saved = JSON.stringify({
    userRID: 8,
    port: 1234,
    target: { roomID: 501, matchID: 0, roomType: 0 },
    returnPath: '/home',
  });
  globalThis.sessionStorage = { getItem: () => saved, removeItem() {} };
  try {
    const transport = new FakeTransport(),
      entry = new H5EntryController(transport, game());
    transport.emit('syncPartnerMode', { partnerId: 1, token: 'a', initializing: true });
    transport.emit('syncUser', { randomId: 8 });
    transport.emit('h5Ready', { token: 'a' });
    assert.equal(
      transport.sent.some((message) => message.action === 'wsConnect'),
      false,
    );
    transport.emit('syncPartnerMode', { partnerId: 1, token: 'a', initializing: false });
    assert.equal(
      transport.sent.some((message) => message.action === 'wsConnect'),
      true,
    );
    entry.destroy();
  } finally {
    globalThis.sessionStorage = previous;
  }
});
