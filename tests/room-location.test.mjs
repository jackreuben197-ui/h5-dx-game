import test from 'node:test';
import assert from 'node:assert/strict';
import { pb, FakeTransport, outbound, record, snapshot } from './helpers/protocol-fixture.mjs';
import { getRoomLocation } from '../.test-build/logic/RoomLocation.js';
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
    mockGeolocation(t, { getCurrentPosition(success, failure) {
      if (++calls === 1) failure({ code }); else success(position());
    } });
    const c = setup(t, {
      enterReply: (transport, packet) => transport.frame(packet.code, 1001, 0, spectatorState()),
      syncReply: (transport, packet) => transport.frame(packet.code, 1001, 0, spectatorState(true)),
      seatedReply: seatedSuccess,
    });
    await c.host.enter(target, c.abort.signal, () => {});
    assert.equal(calls, 0);
    let quote = await c.host.prepareSeat(target, 4, c.abort.signal);
    await assert.rejects(c.host.sitDown(target, {
      quoteID: quote.id, amount: quote.min, clubID: 1, autoAmount: 0,
    }, c.abort.signal), /精准定位|无法获取您的位置/);
    assert.equal(c.requests.some(p => p.code === pb.Code.MSG_D_SEATED), false);
    await tick();
    assert.equal(c.host.current.entered, true);
    quote = await c.host.prepareSeat(target, 4, c.abort.signal);
    await c.host.sitDown(target, { quoteID: quote.id, amount: quote.min, clubID: 1, autoAmount: 0 }, c.abort.signal);
    assert.equal(calls, 2);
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

test('location timeout is bounded even if the browser never invokes either callback', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = getRoomLocation(new AbortController().signal, { getCurrentPosition() {} });
  const rejected = assert.rejects(pending, { message: unavailableMessage });
  t.mock.timers.tick(10000);
  await rejected;
});

test('invalid, stale, future or imprecise coordinates are rejected; valid zero coordinates are preserved', async () => {
  const invalid = [
    { coords: { latitude: NaN, longitude: 113, accuracy: 20 } },
    { coords: { latitude: 91, longitude: 113, accuracy: 20 } },
    { coords: { latitude: 22, longitude: 181, accuracy: 20 } },
    ...[-1, 51, NaN].map(accuracy => ({ coords: { latitude: 22, longitude: 113, accuracy } })),
    ...[0, NaN, Date.now() + 60000, Date.now() - 300001].map(timestamp => ({ timestamp })),
  ];
  for (const value of invalid) {
    await assert.rejects(getRoomLocation(new AbortController().signal, {
      getCurrentPosition: success => success(position(value)),
    }), { message: unavailableMessage });
  }
  assert.deepEqual(await getRoomLocation(new AbortController().signal, {
    getCurrentPosition: success => success(position({ coords: { latitude: 0, longitude: 0, accuracy: 50 } })),
  }), { latitude: '0', longitude: '0' });
});

test('a synchronous location API error becomes the existing localized location prompt', async () => {
  await assert.rejects(getRoomLocation(new AbortController().signal, {
    getCurrentPosition() { throw new Error('permission policy'); },
  }), { message: unavailableMessage });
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

test('permission allowed but inaccurate location stays in the buy-in dialog instead of returning to the lobby', async t => {
  let calls = 0;
  mockGeolocation(t, { getCurrentPosition(success) {
    calls++;
    success(position({ coords: { latitude: 22.5, longitude: 113.9, accuracy: 500 } }));
  } });
  const updates = [], c = setup(t, {
    enterReply: (transport, packet) => transport.frame(packet.code, 1001, 0, spectatorState()),
    syncReply: (transport, packet) => transport.frame(packet.code, 1001, 0, spectatorState(true)),
  });
  await c.host.enter(target, c.abort.signal, update => updates.push(update));
  assert.equal(calls, 0);
  const buyIn = new BuyInController({
    prepare: seat => c.host.prepareSeat(target, seat, c.abort.signal),
    submit: selection => c.host.sitDown(target, selection, c.abort.signal),
  });
  t.after(() => buyIn.destroy());
  await buyIn.open(4); buyIn.skipNotices(); await buyIn.submit(); await tick();
  assert.equal(calls, 1);
  assert.equal(buyIn.data.state.step, 'amount');
  assert.match(buyIn.data.state.error, /精准定位|无法获取您的位置/);
  assert.equal(buyIn.data.state.busy, false);
  assert.equal(c.host.current.entered, true);
  assert.equal(updates.some(update => update.type === 'closed'), false);
  assert.equal(c.transport.sent.some(message => message.action === 'h5Navigate'), false);
  assert.equal(c.requests.some(p => p.code === pb.Code.MSG_D_SEATED), false);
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
