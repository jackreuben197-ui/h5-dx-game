import test from 'node:test';
import assert from 'node:assert/strict';
import { pb, FakeTransport, outbound, record, snapshot } from './helpers/protocol-fixture.mjs';
import { getRoomLocation, RoomLocationError } from '../.test-build/logic/RoomLocation.js';
import { MxRoomHost } from '../.test-build/host/MxRoomHost.js';
import { SeatedRequest } from '../.test-build/net/requests/SeatedRequest.js';
import { BuyInController } from '../.test-build/logic/BuyInController.js';
import { i18nMgr } from '../.test-build/i18n/i18nMgr.js';

await i18nMgr.initLanguage();
i18nMgr.setLanguage('cn');
const unavailableMessage = i18nMgr.Get('ServerErrorCode_10026', [], i18nMgr.Get('Gps_Unauthorized_Tip'));
const target = { roomID: 1001, matchID: 0, roomType: 0 };
const tick = () => new Promise(resolve => setImmediate(resolve));
const position = (overrides = {}) => ({
  coords: { latitude: 22.5, longitude: 113.9, accuracy: 20 }, timestamp: Date.now(), ...overrides,
});
function mockGeolocation(t, geolocation) {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: geolocation });
  t.after(() => descriptor
    ? Object.defineProperty(navigator, 'geolocation', descriptor)
    : delete navigator.geolocation);
}
function setup(t, { limited = true, enterReply, seatedReply, syncReply } = {}) {
  const transport = new FakeTransport(), abort = new AbortController(), requests = [];
  const host = new MxRoomHost(transport, { runtime: pb, timeoutMs: 100, http: {
    baseUrl: 'https://test.invalid/api', fetch: async url => Response.json({ code: 0, data:
      String(url).endsWith('/user/info') ? { user: { un_id: 104 } }
        : { return_table: false, wallet: [{ club_id: 1, club_name: 'club', gold: 100000 }] },
    }),
  } });
  transport.emit('enterTable', { token: 'test-token' });
  transport.onSend = (action, payload) => {
    if (action !== 'wsSend') return;
    const packet = outbound(payload.data);
    requests.push(packet);
    if (packet.code === pb.Code.MSG_R_ROOMS) {
      const response = new pb.ServerMessageRooms(), room = record();
      room.setLimitGpsOn(limited ? 1 : 0);
      room.setGoldType(1);
      response.setRpcId(pb.ClientMessageRooms.deserializeBinary(packet.body).getRpcId());
      response.setRoomsList([room]);
      transport.frame(packet.code, 0, 0, response);
    } else if (packet.code === pb.Code.MSG_D_ENTER_ROOM) {
      if (enterReply) enterReply(transport, packet);
      else {
        const state = snapshot(); state.getRoomInfo().setLimitGps(limited);
        transport.frame(packet.code, 1001, 0, state);
      }
    } else if (packet.code === pb.Code.MSG_D_SYNC_ENTER) {
      if (syncReply) syncReply(transport, packet);
      else transport.frame(packet.code, 1001, 0, snapshot(true));
    } else if (packet.code === pb.Code.MSG_D_SEATED) seatedReply?.(transport, packet);
  };
  t.after(() => { abort.abort(); host.destroy(); });
  return { host, transport, abort, requests };
}

test('GPS-restricted table opens for observation without location; reconnect retains SyncEnter', async t => {
  mockGeolocation(t, { getCurrentPosition() { assert.fail('observation must not request location'); } });
  const c = setup(t);
  await c.host.enter(target, c.abort.signal, () => {});
  const request = pb.ClientMessageEnterRoom.deserializeBinary(c.requests.find(p => p.code === 1002).body);
  assert.deepEqual(request.getGps().toObject(), { longitude: '', latitude: '' });
  assert.equal(request.getWantSeat(), pb.Def.WantSeatType.WST_BOTH);
  c.transport.emit('wsReconnected', {});
  await tick(); await tick();
  assert.equal(c.requests.at(-1).code, pb.Code.MSG_D_SYNC_ENTER);
});

test('cash rooms without GPS restriction do not request browser location', async t => {
  mockGeolocation(t, { getCurrentPosition() { assert.fail('unexpected location prompt'); } });
  const c = setup(t, { limited: false });
  await c.host.enter(target, c.abort.signal, () => {});
  assert.deepEqual(c.requests.map(p => p.code), [202, 1002]);
});

for (const code of [1, 2, 3]) {
  test(`location failure ${code} blocks sitting, keeps the table open and retries with a fresh position`, async t => {
    let calls = 0;
    const failures = code === 1 ? 1 : 2;
    mockGeolocation(t, { getCurrentPosition(success, failure) {
      if (++calls <= failures) failure({ code }); else success(position());
    } });
    const c = setup(t, {
      enterReply: (transport, packet) => transport.frame(packet.code, 1001, 0, spectatorState()),
      syncReply: (transport, packet) => transport.frame(packet.code, 1001, 0, spectatorState(true)),
      seatedReply: seatedSuccess,
    });
    await c.host.enter(target, c.abort.signal, () => {});
    assert.equal(calls, 0);
    const quote = await c.host.prepareSeat(target, 4, c.abort.signal);
    await assert.rejects(c.host.sitDown(target, {
      quoteID: quote.id, amount: quote.min, clubID: 1, autoAmount: 0,
    }, c.abort.signal), /精准定位|无法获取您的位置/);
    assert.equal(c.requests.some(p => p.code === pb.Code.MSG_D_SEATED), false);
    await tick();
    assert.equal(c.host.current.entered, true);
    assert.equal(c.host.current.quote.id, quote.id, 'a local GPS failure must not invalidate the buy-in');
    await c.host.sitDown(target, { quoteID: quote.id, amount: quote.min, clubID: 1, autoAmount: 0 }, c.abort.signal);
    assert.equal(calls, failures + 1);
    assert.equal(c.requests.at(-1).code, pb.Code.MSG_D_SEATED);
  });
}

test('unsupported location API still allows observation and prevents taking a restricted seat', async t => {
  mockGeolocation(t, undefined);
  const c = setup(t, { enterReply: (transport, packet) => transport.frame(packet.code, 1001, 0, spectatorState()) });
  await c.host.enter(target, c.abort.signal, () => {});
  const quote = await c.host.prepareSeat(target, 4, c.abort.signal);
  await assert.rejects(c.host.sitDown(target, {
    quoteID: quote.id, amount: quote.min, clubID: 1, autoAmount: 0,
  }, c.abort.signal), /精准定位|无法获取您的位置/);
  assert.equal(c.requests.some(p => p.code === pb.Code.MSG_D_SEATED), false);
});

for (const cancel of ['abort', 'account']) {
  test(`late seat location result after ${cancel} cannot upload or sit in the old room`, async t => {
    let finish;
    mockGeolocation(t, { getCurrentPosition(success) { finish = success; } });
    const c = setup(t, { enterReply: (transport, packet) => transport.frame(packet.code, 1001, 0, spectatorState()) });
    await c.host.enter(target, c.abort.signal, () => {});
    const quote = await c.host.prepareSeat(target, 4, c.abort.signal);
    const sitting = c.host.sitDown(target, {
      quoteID: quote.id, amount: quote.min, clubID: 1, autoAmount: 0,
    }, c.abort.signal);
    await tick();
    assert.equal(typeof finish, 'function');
    if (cancel === 'abort') c.abort.abort();
    else c.transport.emit('syncToken', { token: 'new-account-token' });
    const rejected = assert.rejects(sitting);
    finish(position());
    await rejected;
    assert.equal(c.requests.filter(p => p.code === 1002).length, 1);
    assert.equal(c.requests.some(p => p.code === pb.Code.MSG_D_SEATED), false);
  });
}

test('permission waiting is not cut off by an application wall-clock timeout', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let success, settled = false;
  const pending = getRoomLocation(new AbortController().signal, {
    getCurrentPosition(callback, _error, options) {
      success = callback;
      assert.deepEqual(options, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    },
  });
  void pending.then(() => { settled = true; });
  t.mock.timers.tick(15000);
  await Promise.resolve();
  assert.equal(settled, false);
  success(position());
  assert.deepEqual(await pending, { longitude: '113.9', latitude: '22.5' });
});

test('browser acquisition timeout retries once, then reports timeout', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  const pending = getRoomLocation(new AbortController().signal, {
    getCurrentPosition(_success, failure, options) {
      calls++;
      setTimeout(() => failure({ code: 3 }), options.timeout);
    },
  });
  const rejected = assert.rejects(pending, error => error instanceof RoomLocationError && error.reason === 'timeout');
  t.mock.timers.tick(20000);
  await tick();
  assert.equal(calls, 2);
  t.mock.timers.tick(20000);
  await rejected;
});

test('invalid or stale positions are rejected; cash-table GPS does not impose MTT precision or timestamp rounding rules', async () => {
  const invalid = [
    { coords: { latitude: NaN, longitude: 113, accuracy: 20 } },
    { coords: { latitude: 91, longitude: 113, accuracy: 20 } },
    { coords: { latitude: 22, longitude: 181, accuracy: 20 } },
    ...[-1, NaN, Infinity].map(accuracy => ({ coords: { latitude: 22, longitude: 113, accuracy } })),
    ...[0, NaN, Date.now() + 60000, Date.now() - 300001].map(timestamp => ({ timestamp })),
  ];
  for (const value of invalid) {
    await assert.rejects(getRoomLocation(new AbortController().signal, {
      getCurrentPosition: success => success(position(value)),
    }), error => error instanceof RoomLocationError && error.reason === 'invalid-position');
  }
  assert.deepEqual(await getRoomLocation(new AbortController().signal, {
    getCurrentPosition: success => success(position({ coords: { latitude: 0, longitude: 0, accuracy: 50 } })),
  }), { latitude: '0', longitude: '0' });
  for (const accuracy of [50.1, 150, 500]) {
    assert.deepEqual(await getRoomLocation(new AbortController().signal, {
      getCurrentPosition: success => success(position({ coords: { latitude: 22.5, longitude: 113.9, accuracy }, timestamp: Date.now() + .25 })),
    }), { latitude: '22.5', longitude: '113.9' });
  }
});

for (const code of [2, 3]) {
  test(`temporary browser error ${code} recovers without a second Confirm click`, async () => {
    let calls = 0;
    assert.deepEqual(await getRoomLocation(new AbortController().signal, {
      getCurrentPosition(success, failure) {
        if (++calls === 1) failure({ code }); else success(position());
      },
    }), { latitude: '22.5', longitude: '113.9' });
    assert.equal(calls, 2);
  });
}

test('permission denial is distinct and never automatically retried', async () => {
  let calls = 0;
  await assert.rejects(getRoomLocation(new AbortController().signal, {
    getCurrentPosition(_success, failure) { calls++; failure({ code: 1 }); },
  }), error => error instanceof RoomLocationError && error.reason === 'permission-denied');
  assert.equal(calls, 1);
});

test('the visible location error includes native codes in every supported language without a log console', async t => {
  t.mock.method(console, 'info', () => { throw new Error('no log console'); });
  t.after(() => i18nMgr.setLanguage('cn'));
  for (const language of ['cn', 'zh', 'en', 'pt']) {
    i18nMgr.setLanguage(language);
    for (const code of [1, 2, 3]) {
      let calls = 0;
      await assert.rejects(getRoomLocation(new AbortController().signal, {
        getCurrentPosition(_success, failure) { calls++; failure({ code, message: 'PRIVATE_BROWSER_DETAIL' }); },
      }), error => {
        const unauthorized = i18nMgr.Get('Gps_Unauthorized_Tip');
        const message = code === 1 ? unauthorized : i18nMgr.Get('ServerErrorCode_10026', [], unauthorized);
        assert.ok(error.message.startsWith(message));
        assert.match(error.message, new RegExp(`（${code}-\\d+\\.\\ds）$`));
        assert.ok(!error.message.includes('PRIVATE_BROWSER_DETAIL'));
        return true;
      });
      assert.equal(calls, code === 1 ? 1 : 2);
    }
  }
});

test('a native timeout screenshot reports total acquisition time across the initial and recovery attempts', async t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  await assert.rejects(getRoomLocation(new AbortController().signal, {
    getCurrentPosition(_success, failure) { now = 20000; failure({ code: 3 }); },
    watchPosition(_success, failure) { now = 50000; failure({ code: 3 }); return 0; },
    clearWatch() {},
  }), error => {
    assert.equal(error.reason, 'timeout');
    assert.equal(error.browserCode, 3);
    assert.ok(error.message.endsWith('（3-50.0s）'));
    return true;
  });
});

test('local API and invalid-position errors do not invent native browser codes', async () => {
  for (const [api, code] of [
    [undefined, 'API'],
    [{ getCurrentPosition() { throw new Error('PRIVATE_API_DETAIL'); } }, 'API'],
    [{ getCurrentPosition(success) { success(position({ coords: { latitude: NaN, longitude: 113.9, accuracy: 20 } })); } }, 'DATA'],
  ]) {
    await assert.rejects(getRoomLocation(new AbortController().signal, api), error => {
      assert.equal(error.browserCode, undefined);
      assert.match(error.message, new RegExp(`（${code}-\\d+\\.\\ds）$`));
      assert.ok(!error.message.includes('PRIVATE_API_DETAIL'));
      return true;
    });
  }
});

test('cancellation after a transient failure prevents the automatic retry', async () => {
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(getRoomLocation(controller.signal, {
    getCurrentPosition(_success, failure) {
      calls++;
      failure({ code: 2 });
      controller.abort();
    },
  }), { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('a late callback from the failed attempt cannot replace the fresh retry result', async () => {
  let calls = 0, oldSuccess, retrySuccess;
  const pending = getRoomLocation(new AbortController().signal, {
    getCurrentPosition(success, failure) {
      if (++calls === 1) { oldSuccess = success; failure({ code: 2 }); }
      else retrySuccess = success;
    },
  });
  await tick();
  oldSuccess(position({ coords: { latitude: 1, longitude: 2, accuracy: 20 } }));
  retrySuccess(position());
  assert.deepEqual(await pending, { latitude: '22.5', longitude: '113.9' });
  assert.equal(calls, 2);
});

test('GPS diagnostics correlate a network-like failure and recovery without recording coordinates', async t => {
  const entries = [];
  t.mock.method(console, 'info', (tag, entry) => { if (tag === '[MX GPS]') entries.push(entry); });
  let calls = 0;
  await getRoomLocation(new AbortController().signal, {
    getCurrentPosition(success, failure) {
      if (++calls === 1) failure({ code: 2 }); else success(position());
    },
  });
  assert.deepEqual(entries.map(entry => entry.event), ['start', 'failed', 'start', 'located']);
  assert.deepEqual(entries.map(entry => entry.attempt), [1, 1, 2, 2]);
  assert.equal(new Set(entries.map(entry => entry.requestId)).size, 1);
  assert.equal(entries[1].browserCode, 2);
  assert.equal(entries[1].reason, 'unavailable');
  assert.equal(entries[1].willRetry, true);
  assert.equal(entries[3].accuracyM, 20);
  const allowed = new Set(['requestId','attempt','event','elapsedMs','totalElapsedMs','online','secureContext','visibility','accuracyM','positionAgeMs','reason','browserCode','willRetry','method']);
  for (const entry of entries) {
    assert.ok(entry.elapsedMs >= 0 && entry.totalElapsedMs >= 0);
    assert.ok(Object.keys(entry).every(key => allowed.has(key)));
    assert.ok(!('latitude' in entry) && !('longitude' in entry) && !('coords' in entry));
  }
});

test('an unavailable diagnostic console cannot break GPS acquisition', async t => {
  t.mock.method(console, 'info', () => { throw new Error('console unavailable'); });
  assert.deepEqual(await getRoomLocation(new AbortController().signal, {
    getCurrentPosition: success => success(position()),
  }), { latitude: '22.5', longitude: '113.9' });
});

function recoveryWatch() {
  const state = { cleared: [], getCalls: 0, options: undefined, success: undefined, failure: undefined };
  state.api = {
    getCurrentPosition(_success, failure) { state.getCalls++; failure({ code: 2 }); },
    watchPosition(success, failure, options) {
      state.success = success; state.failure = failure; state.options = options;
      return 7;
    },
    clearWatch(id) { state.cleared.push(id); },
  };
  return state;
}

test('recovery continues receiving high-accuracy fixes after temporary provider errors', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const recovery = recoveryWatch();
  const pending = getRoomLocation(new AbortController().signal, recovery.api);
  await tick();
  assert.equal(recovery.getCalls, 1);
  assert.deepEqual(recovery.options, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  recovery.failure({ code: 2 });
  t.mock.timers.tick(12000);
  assert.deepEqual(recovery.cleared, []);
  recovery.success(position());
  assert.deepEqual(await pending, { latitude: '22.5', longitude: '113.9' });
  assert.deepEqual(recovery.cleared, [7]);
  t.mock.timers.tick(30000);
  assert.deepEqual(recovery.cleared, [7]);
});

test('repeated unavailable callbacks do not extend the recovery watch indefinitely', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const recovery = recoveryWatch();
  const pending = getRoomLocation(new AbortController().signal, recovery.api);
  const rejected = assert.rejects(pending, error => {
    assert.equal(error.reason, 'timeout');
    assert.equal(error.browserCode, undefined, 'the application recovery deadline is not a native browser error');
    assert.match(error.message, /（TIMEOUT-\d+\.\ds）$/);
    return true;
  });
  await tick();
  recovery.failure({ code: 2 });
  t.mock.timers.tick(20000);
  recovery.failure({ code: 2 });
  t.mock.timers.tick(10000);
  await rejected;
  assert.deepEqual(recovery.cleared, [7]);
});

test('a recovery watch still excludes permission waiting from its application deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const recovery = recoveryWatch();
  const pending = getRoomLocation(new AbortController().signal, recovery.api);
  await tick();
  t.mock.timers.tick(45000);
  assert.deepEqual(recovery.cleared, []);
  recovery.success(position());
  assert.deepEqual(await pending, { latitude: '22.5', longitude: '113.9' });
  assert.deepEqual(recovery.cleared, [7]);
});

test('switching to Settings to change networks does not consume the recovery window', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const page = new EventTarget(); page.visibilityState = 'visible';
  page.documentElement = { hasAttribute: () => false };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: page });
  t.after(() => previous ? Object.defineProperty(globalThis, 'document', previous) : delete globalThis.document);
  const recovery = recoveryWatch();
  const pending = getRoomLocation(new AbortController().signal, recovery.api);
  await tick(); recovery.failure({ code: 2 });
  t.mock.timers.tick(20000);
  page.visibilityState = 'hidden'; page.dispatchEvent(new Event('visibilitychange'));
  t.mock.timers.tick(60000);
  assert.deepEqual(recovery.cleared, []);
  page.visibilityState = 'visible'; page.dispatchEvent(new Event('visibilitychange'));
  t.mock.timers.tick(5000);
  recovery.success(position());
  assert.deepEqual(await pending, { latitude: '22.5', longitude: '113.9' });
  assert.deepEqual(recovery.cleared, [7]);
  page.dispatchEvent(new Event('visibilitychange'));
  t.mock.timers.tick(60000);
  assert.deepEqual(recovery.cleared, [7]);
});

test('cancelling a recovery watch releases the provider and ignores a late fix', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const controller = new AbortController(), recovery = recoveryWatch();
  const pending = getRoomLocation(controller.signal, recovery.api);
  const rejected = assert.rejects(pending, { name: 'AbortError' });
  await tick();
  recovery.failure({ code: 2 });
  controller.abort();
  recovery.success(position());
  await rejected;
  t.mock.timers.tick(30000);
  assert.deepEqual(recovery.cleared, [7]);
});

for (const outcome of ['success', 'denied']) {
  test(`a synchronous recovery ${outcome} callback clears the watch after its ID is returned`, async () => {
    const cleared = [];
    const pending = getRoomLocation(new AbortController().signal, {
      getCurrentPosition(_success, failure) { failure({ code: 2 }); },
      watchPosition(success, failure) {
        if (outcome === 'success') success(position()); else failure({ code: 1 });
        return 0;
      },
      clearWatch: id => cleared.push(id),
    });
    if (outcome === 'success') assert.deepEqual(await pending, { latitude: '22.5', longitude: '113.9' });
    else await assert.rejects(pending, error => error instanceof RoomLocationError && error.reason === 'permission-denied');
    assert.deepEqual(cleared, [0]);
  });
}

test('a late fix during recovery uploads GPS before sitting and then stops the watcher', async t => {
  const recovery = recoveryWatch();
  mockGeolocation(t, recovery.api);
  const c = setup(t, {
    enterReply: (transport, packet) => transport.frame(packet.code, 1001, 0, spectatorState()),
    seatedReply: seatedSuccess,
  });
  await c.host.enter(target, c.abort.signal, () => {});
  const quote = await c.host.prepareSeat(target, 4, c.abort.signal);
  const pending = c.host.sitDown(target, { quoteID: quote.id, amount: quote.min, clubID: 1, autoAmount: 0 }, c.abort.signal);
  await tick();
  recovery.failure({ code: 2 });
  assert.equal(c.requests.filter(p => p.code === 1002).length, 1);
  assert.equal(c.requests.some(p => p.code === pb.Code.MSG_D_SEATED), false);
  recovery.success(position());
  await pending;
  assert.deepEqual(c.requests.slice(-2).map(p => p.code), [1002, pb.Code.MSG_D_SEATED]);
  assert.equal(c.host.roomData.snapshot.myInfo.seatId, 4);
  assert.deepEqual(recovery.cleared, [7]);
});

test('a synchronous location API error becomes the existing localized location prompt', async () => {
  await assert.rejects(getRoomLocation(new AbortController().signal, {
    getCurrentPosition() { throw new Error('permission policy'); },
  }), error => error instanceof RoomLocationError && error.reason === 'unavailable' &&
    error.message.startsWith(unavailableMessage) && /（API-\d+\.\ds）$/.test(error.message));
});

for (const [status, message] of [[31027, 'IP相同，无法坐下'], [31028, 'GPS位置相近，无法坐下']]) {
  for (const errorPacket of [false, true]) {
    test(`IP/GPS restriction ${status} is shown from ${errorPacket ? 'Error(99)' : 'Seated status'} and does not change the seat`, async t => {
      const c = setup(t, { limited: false, seatedReply(transport, packet) {
        const response = errorPacket ? new pb.ServerMessageError() : new pb.ServerMessageSeated();
        response.setStatus(status);
        transport.frame(errorPacket ? 99 : packet.code, 1001, 0, response);
      } });
      await c.host.enter(target, c.abort.signal, () => {});
      const previous = structuredClone(c.host.roomData.snapshot.myInfo);
      await assert.rejects(new SeatedRequest(c.host.client, pb).execute(
        target, new pb.ClientMessageSeated().toObject(), c.abort.signal,
      ), error => error.message === message);
      assert.deepEqual(c.host.roomData.snapshot.myInfo, previous);
    });
  }
}

test('entry preserves the server IP restriction reason instead of reporting only packet 99', async t => {
  const c = setup(t, { limited: false, enterReply(transport) {
    const error = new pb.ServerMessageError(); error.setStatus(31027);
    transport.frame(99, 1001, 0, error);
  } });
  await assert.rejects(c.host.enter(target, c.abort.signal, () => {}), /IP相同，无法坐下/);
});

function spectatorState(sync = false) {
  const state = snapshot(sync);
  state.getMyInfo().setSeatId(0);
  state.setPlayersList(state.getPlayersList().filter(p => p.getSeatId() !== 4));
  state.getRoomInfo().setLimitGps(true);
  state.getRoomInfo().setCurrentMinRate(10);
  state.getRoomInfo().setCurrentMaxRate(100);
  return state;
}
function seatedSuccess(transport, packet) {
  const request = pb.ClientMessageSeated.deserializeBinary(packet.body), reply = new pb.ServerMessageSeated();
  reply.setRecvSeatId(request.getSeatId()); reply.setChips(request.getBringIn());
  transport.frame(packet.code, 1001, 0, reply);
}

test('temporary location failure stays in the buy-in dialog and the same Confirm button can retry successfully', async t => {
  let calls = 0;
  mockGeolocation(t, { getCurrentPosition(success, failure) {
    if (++calls <= 2) failure({ code: 2 }); else success(position());
  } });
  const updates = [], c = setup(t, {
    enterReply: (transport, packet) => transport.frame(packet.code, 1001, 0, spectatorState()),
    syncReply: (transport, packet) => transport.frame(packet.code, 1001, 0, spectatorState(true)),
    seatedReply: seatedSuccess,
  });
  await c.host.enter(target, c.abort.signal, update => updates.push(update));
  assert.equal(calls, 0);
  const buyIn = new BuyInController({
    prepare: seat => c.host.prepareSeat(target, seat, c.abort.signal),
    submit: selection => c.host.sitDown(target, selection, c.abort.signal),
  });
  t.after(() => buyIn.destroy());
  await buyIn.open(4); buyIn.skipNotices(); await buyIn.submit(); await tick();
  assert.equal(calls, 2);
  assert.equal(buyIn.data.state.step, 'amount');
  assert.match(buyIn.data.state.error, /精准定位|无法获取您的位置/);
  assert.match(buyIn.data.state.error, /（2-\d+\.\ds）$/);
  assert.equal(buyIn.data.state.busy, false);
  assert.equal(c.host.current.entered, true);
  assert.equal(updates.some(update => update.type === 'closed'), false);
  assert.equal(c.transport.sent.some(message => message.action === 'h5Navigate'), false);
  assert.equal(c.requests.some(p => p.code === pb.Code.MSG_D_SEATED), false);
  await buyIn.submit();
  assert.equal(calls, 3);
  assert.equal(buyIn.data.state.step, 'closed');
  assert.equal(buyIn.data.state.error, '');
  assert.equal(c.host.roomData.snapshot.myInfo.seatId, 4);
});

test('authoritative GPS-enabled room requires fresh GPS before Seated even if Rooms omitted the restriction', async t => {
  let locations = 0, releaseGpsSnapshot;
  mockGeolocation(t, { getCurrentPosition(success) { locations++; success(position()); } });
  const c = setup(t, { limited: false, enterReply(transport, packet) {
    const gps = pb.ClientMessageEnterRoom.deserializeBinary(packet.body).getGps();
    if (gps.getLatitude()) releaseGpsSnapshot = () => transport.frame(packet.code, 1001, 0, spectatorState());
    else transport.frame(packet.code, 1001, 0, spectatorState());
  }, seatedReply(transport, packet) {
    const request = pb.ClientMessageSeated.deserializeBinary(packet.body), response = new pb.ServerMessageSeated();
    response.setRecvSeatId(request.getSeatId()); response.setChips(request.getBringIn());
    transport.frame(packet.code, 1001, 0, response);
  } });
  await c.host.enter(target, c.abort.signal, () => {});
  assert.equal(locations, 0);
  const quote = await c.host.prepareSeat(target, 4, c.abort.signal);
  const pending = c.host.sitDown(target, { quoteID: quote.id, amount: quote.min, clubID: 1, autoAmount: 0 }, c.abort.signal);
  await tick();
  assert.equal(locations, 1);
  assert.equal(typeof releaseGpsSnapshot, 'function');
  assert.equal(c.requests.some(p => p.code === pb.Code.MSG_D_SEATED), false);
  const gps = pb.ClientMessageEnterRoom.deserializeBinary(c.requests.at(-1).body).getGps().toObject();
  assert.deepEqual(gps, { longitude: '113.9', latitude: '22.5' });
  releaseGpsSnapshot();
  await pending;
  assert.deepEqual(c.requests.slice(-2).map(p => p.code), [pb.Code.MSG_D_ENTER_ROOM, pb.Code.MSG_D_SEATED]);
  assert.equal(c.host.roomData.snapshot.myInfo.seatId, 4);
});

test('GPS permission failure while seated entry is being prepared prevents Seated even after changing IP', async t => {
  mockGeolocation(t, { getCurrentPosition(_success, failure) { failure({ code: 1 }); } });
  const c = setup(t, { limited: false, enterReply(transport, packet) {
    transport.frame(packet.code, 1001, 0, spectatorState());
  } });
  await c.host.enter(target, c.abort.signal, () => {});
  const quote = await c.host.prepareSeat(target, 4, c.abort.signal);
  await assert.rejects(c.host.sitDown(target, {
    quoteID: quote.id, amount: quote.min, clubID: 1, autoAmount: 0,
  }, c.abort.signal), /精准定位/);
  assert.equal(c.requests.some(p => p.code === pb.Code.MSG_D_SEATED), false);
});

test('cash-table coordinates above 50m reported accuracy still reach the server and GPS distance rejection remains authoritative', async t => {
  mockGeolocation(t, { getCurrentPosition(success) {
    success(position({ coords: { latitude: 22.5, longitude: 113.9, accuracy: 150 } }));
  } });
  const c = setup(t, {
    enterReply: (transport, packet) => transport.frame(packet.code, 1001, 0, spectatorState()),
    syncReply: (transport, packet) => transport.frame(packet.code, 1001, 0, spectatorState(true)),
    seatedReply(transport, packet) {
      const response = new pb.ServerMessageSeated(); response.setStatus(31028);
      transport.frame(packet.code, 1001, 0, response);
    },
  });
  await c.host.enter(target, c.abort.signal, () => {});
  const quote = await c.host.prepareSeat(target, 4, c.abort.signal);
  await assert.rejects(c.host.sitDown(target, {
    quoteID: quote.id, amount: quote.min, clubID: 1, autoAmount: 0,
  }, c.abort.signal), /GPS位置相近，无法坐下/);
  const uploaded = c.requests.filter(p => p.code === 1002).at(-1);
  assert.deepEqual(pb.ClientMessageEnterRoom.deserializeBinary(uploaded.body).getGps().toObject(), {
    latitude: '22.5', longitude: '113.9',
  });
  assert.equal(c.host.roomData.snapshot.myInfo.seatId, 0);
});

test('standing up and sitting again uploads another current position before the second Seated', async t => {
  let calls = 0;
  mockGeolocation(t, { getCurrentPosition(success) {
    success(position({ coords: { latitude: 22.5, longitude: 113 + ++calls, accuracy: 20 } }));
  } });
  const c = setup(t, { limited: false,
    enterReply: (transport, packet) => transport.frame(packet.code, 1001, 0, spectatorState()),
    syncReply: (transport, packet) => transport.frame(packet.code, 1001, 0, spectatorState(true)),
    seatedReply(transport, packet) {
      const request = pb.ClientMessageSeated.deserializeBinary(packet.body), reply = new pb.ServerMessageSeated();
      reply.setRecvSeatId(request.getSeatId()); reply.setChips(request.getBringIn());
      transport.frame(packet.code, 1001, 0, reply);
    },
  });
  await c.host.enter(target, c.abort.signal, () => {});
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await c.host.sync(); // The authoritative snapshot now reports the player standing.
    const quote = await c.host.prepareSeat(target, 4, c.abort.signal);
    await c.host.sitDown(target, { quoteID: quote.id, amount: quote.min, clubID: 1, autoAmount: 0 }, c.abort.signal);
  }
  assert.equal(calls, 2);
  assert.deepEqual(c.requests.filter(p => p.code === 1002).slice(1).map(p =>
    pb.ClientMessageEnterRoom.deserializeBinary(p.body).getGps().getLongitude()), ['114', '115']);
  assert.equal(c.requests.filter(p => p.code === pb.Code.MSG_D_SEATED).length, 2);
});

test('cancelling only the buy-in while GPS is pending cannot upload or sit in the still-open room', async t => {
  let finish;
  mockGeolocation(t, { getCurrentPosition(success) { finish = success; } });
  const c = setup(t, { limited: false,
    enterReply: (transport, packet) => transport.frame(packet.code, 1001, 0, spectatorState()),
  });
  await c.host.enter(target, c.abort.signal, () => {});
  const quote = await c.host.prepareSeat(target, 4, c.abort.signal), buyIn = new AbortController();
  const pending = c.host.sitDown(target, {
    quoteID: quote.id, amount: quote.min, clubID: 1, autoAmount: 0,
  }, buyIn.signal);
  await tick();
  const rejected = assert.rejects(pending, { name: 'AbortError' });
  buyIn.abort(); finish(position());
  await rejected;
  assert.equal(c.requests.filter(p => p.code === 1002).length, 1);
  assert.equal(c.requests.some(p => p.code === pb.Code.MSG_D_SEATED), false);
  assert.equal(c.abort.signal.aborted, false);
});
