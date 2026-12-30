import test from 'node:test';
import assert from 'node:assert/strict';
import { pb, FakeTransport, outbound, record, snapshot } from './helpers/protocol-fixture.mjs';
import { MxRoomHost } from '../.test-build/host/MxRoomHost.js';
import { MotionDiagnostics, tableRendered } from '../.test-build/core/TableDiagnostics.js';
import { TableData } from '../.test-build/data/TableData.js';
import { SeatData } from '../.test-build/data/SeatData.js';
import { HttpClient } from '../.test-build/net/http/HttpClient.js';
import { UserInfoRequest } from '../.test-build/net/http/UserInfoRequest.js';
const tick = () => new Promise((r) => setImmediate(r));
function captureNetwork(t) {
  const before = globalThis.window;
  const events = [];
  globalThis.window = new EventTarget();
  window.addEventListener('dx:network', e => events.push(e.detail));
  t.after(() => {
    if (before === undefined) delete globalThis.window;
    else globalThis.window = before;
  });
  return events;
}
test('diagnostics isolate HTTP timing, strip room IDs and distinguish failure kinds', async (t) => {
  const events = captureNetwork(t);
  globalThis.location = new URL('https://example.invalid/');
  t.after(() => { delete globalThis.location; });
  const replies = [
    new Response('{"code":0,"data":42}'),
    new Response(null, {status:503}),
    new Response('{"code":9}'),
    new Response('bad json'),
  ];
  const client = new HttpClient(() => 'secret', {
    baseUrl: 'https://api.invalid:8080/api', timeoutMs: 15,
    fetch: async (_, opts) => replies.shift() ?? new Promise((_, reject) =>
      opts.signal.addEventListener('abort', () => reject(opts.signal.reason))),
  });
  const query = signal => client.request('/api/user/room/bringin/12345', { data: 'private' }, {signal});
  assert.equal(await query(), 42);
  for (let i=0; i<4; i++) await assert.rejects(query());
  const ctrl = new AbortController();
  const cancelled = query(ctrl.signal);
  ctrl.abort();
  await assert.rejects(cancelled);
  const calls = events.filter(e => e.kind === 'api');
  assert.deepEqual(calls.map(e => e.result), [0, 1, 5, 6, 2, 4]);
  assert.ok(calls.every(e => e.host === 'api.invalid' && e.path === '/api/user/room/bringin/:id'));
  assert.doesNotMatch(JSON.stringify(events), /secret|private|https:|bad json/);
});
const target = { roomID: 1001, roomType: 0, matchID: 0 };
async function setup(t, initial = snapshot(), afterSnapshot) {
  const transport = new FakeTransport();
  const host = new MxRoomHost(transport, { runtime: pb, timeoutMs: 150 });
  const abort = new AbortController();
  const data = new TableData(),
    updates = [];
  transport.emit('enterTable', { token: '00000000000000000000000000000000' });
  transport.onSend = (action, payload) => {
    if (action !== 'wsSend') return;
    const packet = outbound(payload.data);
    if (packet.code === pb.Code.MSG_R_ROOMS) {
      const reply = new pb.ServerMessageRooms();
      reply.setRpcId(pb.ClientMessageRooms.deserializeBinary(packet.body).getRpcId());
      reply.setRoomsList([record()]);
      transport.frame(packet.code, 0, 0, reply);
    } else if (packet.code === pb.Code.MSG_D_ENTER_ROOM) {
      transport.frame(packet.code, 1001, 0, initial);
      afterSnapshot?.(transport);
    } else if (packet.code === pb.Code.MSG_D_SYNC_ENTER)
      transport.frame(packet.code, 1001, 0, snapshot(true));
  };
  const base = await host.enter(target, abort.signal, (update) => {
    updates.push(update);
    if (update.type === 'snapshot') data.replace(update.snapshot);
  });
  if (!updates.length) data.replace(base);
  await tick();
  t.after(() => {
    abort.abort();
    host.destroy();
    data.destroy();
  });
  return { transport, host, abort, data, updates };
}
function frame(c, code, value, room = 1001) {
  c.transport.frame(code, room, 0, value);
  return tick();
}
function action(seat, kind, chips = 800, amount = 0) {
  const a = new pb.ServerMessageActionAll();
  a.setOperatorSeatId(seat);
  a.setAction(kind);
  a.setLeftChips(chips);
  a.setAmount(amount);
  a.setAllBet(600);
  return a;
}
function start(handNum = 26) {
  const b = new pb.ServerMessageStartInfo(),
    h = new pb.HandInfo();
  h.setHandNum(handNum);
  h.setDealOrderList([4, 1]);
  h.setBuSeatId(1);
  h.setAllBet(30);
  b.setHandInfo(h);
  b.setPlayersList(
    [4, 1].map((id) => {
      const p = new pb.PlayerStartInfo();
      p.setSeatId(id);
      p.setChip(900);
      p.setCardsList(id === 4 ? [14, 29] : []);
      return p;
    }),
  );
  return b;
}
function preflopEntry(sync, handNum = 26, missingBlind = false) {
  const entry = snapshot(sync);
  entry.setGameStatus(pb.Def.GameStatus.HAND_PREFLOP);
  entry.getHandInfo().setHandNum(handNum);
  entry.getHandInfo().setPublicCardsList([]);
  entry.getHandInfo().setAllBet(410);
  entry.getRoomInfo().setAnte(100);
  const players = entry.getPlayersList().filter(p => p.getSeatId() === 4 || (!missingBlind && p.getSeatId() === 1));
  for (const p of players) {
    p.setRoundBet(p.getSeatId() === 4 ? 200 : 100);
    p.setHandBet(p.getSeatId() === 4 ? 300 : 110);
  }
  entry.setPlayersList(players);
  return entry;
}
test('actual antes stay separate from blinds, straddle and calls until authoritative pools arrive', async t => {
  const c = await setup(t);
  const opening = start();
  opening.getHandInfo().setAllBet(3000);
  opening.getHandInfo().setDealOrderList([4, 1, 2, 5, 7, 8, 9]);
  // Seven seats, including a short ante. Blinds 200/400 and straddle 800.
  const players = [4, 1, 2, 5, 7, 8, 9].map((seat, i) => {
    const p = new pb.PlayerStartInfo();
    p.setSeatId(seat);
    p.setChip(i === 6 ? 0 : 10000);
    p.setAnte(i === 6 ? 100 : 250);
    p.setRoundBet([200, 400, 800][i] ?? 0);
    return p;
  });
  opening.setPlayersList(players);
  await frame(c, pb.Code.MSG_S_START_INFO, opening);
  assert.equal(c.data.pot.amount, 3000);
  assert.deepEqual(c.data.pot.pools, [1600]);
  assert.deepEqual(c.data.info.snapshot.pots, []);
  assert.deepEqual([4, 1, 2].map(id => c.data.seats.get(id).state.player.roundBet), [200, 400, 800]);
  const call = action(5, pb.Def.Action.CALL, 9200, 800);
  call.setAllBet(3800);
  await frame(c, pb.Code.MSG_S_ACTION_ALL, call);
  assert.equal(c.data.pot.amount, 3800);
  assert.deepEqual(c.data.pot.pools, [1600]);
  const split = new pb.ServerMessageSidePots();
  split.setPotsList([3000, 800].map(value => { const p = new pb.SidePot(); p.setAmount(value); return p; }));
  await frame(c, pb.Code.MSG_S_SIDE_POTS, split);
  assert.deepEqual(c.data.pot.pools, [3000, 800]);
  await frame(c, pb.Code.MSG_S_HAND_CLEAR, new pb.ServerMessageHandClear());
  assert.deepEqual(c.data.pot.pools, []);
  await frame(c, pb.Code.MSG_S_START_INFO, start(27));
  assert.equal(c.data.pot.amount, 30);
  assert.deepEqual(c.data.pot.pools, []);
});
test('preflop entry validates the full hand, freezes the ante and clears it on flop before a late pot', async t => {
  const c = await setup(t, preflopEntry(false));
  assert.deepEqual(c.data.pot.pools, [110]);
  await frame(c, pb.Code.MSG_S_ACTION_ALL, action(1, pb.Def.Action.RAISE, 510, 190));
  assert.equal(c.data.pot.amount, 600);
  assert.deepEqual(c.data.pot.pools, [110]);
  const board = new pb.ServerMessagePublicCards();
  board.setRnd(pb.Def.Round.FLOP);
  board.setPublicCardsArrayList([2, 18, 36]);
  await frame(c, pb.Code.MSG_S_PUBLIC_CARDS, board);
  assert.deepEqual(c.data.pot.pools, []);
  const collected = new pb.ServerMessageSidePots(), main = new pb.SidePot();
  main.setAmount(600);
  collected.setPotsList([main]);
  await frame(c, pb.Code.MSG_S_SIDE_POTS, collected);
  assert.deepEqual(c.data.pot.pools, [600]);
});
test('resync keeps known antes only for the same hand and hides unverified amounts', async t => {
  const incomplete = preflopEntry(false, 26, true);
  // Even if a later total matches stale handBet, an action is not a fresh snapshot.
  incomplete.getPlayersList()[0].setHandBet(600);
  const c = await setup(t, incomplete);
  assert.deepEqual(c.data.pot.pools, []);
  await frame(c, pb.Code.MSG_S_ACTION_ALL, action(4, pb.Def.Action.RAISE, 510, 190));
  assert.deepEqual(c.data.pot.pools, []);
  const sync = async (num, missing) => {
    c.transport.onSend = (name, payload) => {
      if (name === 'wsSend' && outbound(payload.data).code === pb.Code.MSG_D_SYNC_ENTER)
        c.transport.frame(pb.Code.MSG_D_SYNC_ENTER, 1001, 0, preflopEntry(true, num, missing));
    };
    await c.host.sync();
  };
  await sync(26, false);
  assert.deepEqual(c.data.pot.pools, [110]);
  await sync(26, true);
  assert.deepEqual(c.data.pot.pools, [110]);
  await sync(27, true);
  assert.deepEqual(c.data.pot.pools, []);
});
test('settlement watch refreshes stay live so they do not cancel an in-flight payout', async t => {
  const c = await setup(t);
  await frame(c, pb.Code.MSG_S_START_INFO, start());
  const winner = new pb.ServerMessageWinner();
  winner.setHandNum(26);
  winner.setRound(pb.Def.Round.FLOP);
  const result = new pb.Result();
  result.setSeatId(4);
  result.setWin(600);
  result.setChip(1500);
  winner.setResultsList([result]);
  const before = c.updates.length;
  await frame(c, pb.Code.MSG_S_WINNER, winner);
  const snapshots = c.updates.slice(before).map(update => update.snapshot);
  assert.ok(snapshots.length >= 2, 'expected settlement followed by watch refresh');
  assert.ok(snapshots[0].players.find(player => player.seat === 4).settlement.win);
  assert.equal(snapshots[1].watch.reveal, false);
  for (const snapshot of snapshots) assert.equal(snapshot.presentation, 'live');
});
test('late native cancellation cannot replace the next animation checkpoint', async t => {
  const {traceAnimation, cancelTracedAnimation} = await import('../.test-build/core/SpecialTrace.js');
  const previous = globalThis.window;
  globalThis.window = new EventTarget();
  t.after(() => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  const phases = [];
  window.addEventListener('dx:table-diagnostic', ({detail}) => phases.push(detail.values[2]));
  const old = Object.assign(new EventTarget(), {cancel() {}});
  const next = new EventTarget();
  traceAnimation('mushroom', old);
  cancelTracedAnimation(old);
  traceAnimation('mushroom', next);
  old.dispatchEvent(new Event('cancel'));
  next.dispatchEvent(new Event('finish'));
  assert.deepEqual(phases, [1, 2, 3, 5, 7, 1, 2, 3, 4, 7]);
});
test('diagnostics distinguish link loss from an authoritative room exit without logging identifiers', async t => {
  const previous = globalThis.window;
  globalThis.window = new EventTarget();
  t.after(() => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  const trace = [];
  window.addEventListener('dx:table-diagnostic', ({detail}) => {
    if (['dx.link', 'dx.leave'].includes(detail.event)) trace.push([detail.event, ...detail.values]);
  });
  for (const [reason, cause] of [[pb.Def.LeaveReason.LR_FORCE, 2], [pb.Def.LeaveReason.LR_GAME_END, 3],
    [pb.Def.LeaveReason.LR_AUTO_EXCEED_MAX_TIMES, 4], [pb.Def.LeaveReason.LR_ACTIVE, 1]]) {
    const c = await setup(t);
    c.transport.emit('wsReconnectFailed', {});
    assert.deepEqual(trace.splice(0), [['dx.link', 2]]);
    assert.ok(!c.updates.some(u => u.type === 'closed'));
    const notice = new pb.ServerMessageLeaveNotification();
    notice.setReason(reason);
    await frame(c, pb.Code.MSG_S_LEAVE_NOTIFICATION, notice, 999);
    assert.deepEqual(trace, []);
    await frame(c, pb.Code.MSG_S_LEAVE_NOTIFICATION, notice);
    assert.deepEqual(trace.splice(0), [['dx.leave', cause, reason]]);
    assert.equal(c.updates.at(-1).type, 'closed');
  }
});
test('diagnostics isolate accepted hands, stale messages and cancelled animation batches', async t => {
  const c = await setup(t);
  const previous = globalThis.window;
  globalThis.window = new EventTarget();
  t.after(() => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  const trace = [];
  window.addEventListener('dx:table-diagnostic', e => trace.push([e.detail.event, e.detail.values[0]]));
  await frame(c, pb.Code.MSG_S_START_INFO, start());
  await frame(c, pb.Code.MSG_S_START_INFO, start());
  const winner = new pb.ServerMessageWinner();
  winner.setHandNum(26);
  await frame(c, pb.Code.MSG_S_WINNER, winner);
  await frame(c, pb.Code.MSG_S_HAND_CLEAR, new pb.ServerMessageHandClear());
  assert.deepEqual(trace.splice(0), [
    ['dx.deal', 0], ['dx.deal', 1], ['dx.deal', 0], ['dx.deal', 2],
    ['dx.winner', 0], ['dx.winner', 1], ['dx.clear', 0], ['dx.clear', 1],
  ]);
  const motion = new MotionDiagnostics();
  const group = motion.begin('dx.payout');
  group.reserve()(Promise.resolve(true));
  group.reserve(); // delayed second winner, cancelled before dispatch
  group.seal();
  motion.cancel();
  const next = motion.begin('dx.cards');
  next.reserve()(Promise.reject(new Error('animation failed')));
  next.seal();
  await tick();
  assert.deepEqual(trace, [['dx.payout', 0], ['dx.payout', 4], ['dx.cards', 0], ['dx.cards', 3]]);
  const cancelled = [];
  window.addEventListener('dx:table-diagnostic', e => {
    if (e.detail.event === 'dx.cancel') cancelled.push(e.detail.values);
  });
  const payout = motion.begin('dx.payout');
  payout.reserve()(Promise.resolve(true));
  payout.seal();
  motion.cancel(2);
  motion.cancel(4);
  await tick();
  assert.deepEqual(cancelled, [[6, 2]]);
  assert.deepEqual(trace.slice(-3), [['dx.payout', 0], ['dx.payout', 4], ['dx.cancel', 6]]);
});

test('only a render during an applied action broadcast receives timing', async t => {
  const c = await setup(t);
  const events = captureNetwork(t);
  const trace = [];
  window.addEventListener('dx:table-update', () => trace.push('update'));
  window.addEventListener('dx:table-render', () => trace.push('render'));
  await frame(c, pb.Code.MSG_S_START_INFO, start(), 9999);
  await frame(c, pb.Code.MSG_S_ACTION_ALL, action(1, pb.Def.Action.CHECK), 9999);
  assert.deepEqual(trace, []);
  const replace = c.data.replace.bind(c.data);
  c.data.replace = state => { replace(state); tableRendered(); };
  await frame(c, pb.Code.MSG_S_START_INFO, start());
  await frame(c, pb.Code.MSG_S_ACTION_ALL, action(1, pb.Def.Action.CHECK));
  tableRendered();
  assert.equal(events.filter(e => e.kind === 'render' && e.ms >= 0).length, 1);
  assert.deepEqual(trace, ['update', 'render', 'update', 'render', 'render']);
});
test('binary WS callbacks update observable data without UI calls: deal, check, fold, board, winner, clear', async (t) => {
  const c = await setup(t);
  let events = 0;
  const seat = c.data.seats.get(1);
  const off = seat.on(SeatData.CHANGE, () => events++);
  t.after(off);
  await frame(c, pb.Code.MSG_S_START_INFO, start());
  assert.equal(c.data.info.snapshot.presentation, 'deal');
  assert.deepEqual(c.data.info.snapshot.dealOrder, [4, 1]);
  assert.deepEqual(c.data.publicCards.state.cards, []);
  assert.deepEqual(c.data.seats.get(1).state.player.cards, [0, 0]);
  await frame(c, pb.Code.MSG_S_ACTION_ALL, action(1, pb.Def.Action.CHECK));
  assert.equal(seat.state.player.action, '过牌');
  await frame(c, pb.Code.MSG_S_ACTION_ALL, action(1, pb.Def.Action.FOLD));
  assert.equal(seat.state.player.folded, true);
  assert.equal(c.data.pot.amount, 600);
  const board = new pb.ServerMessagePublicCards();
  board.setRnd(pb.Def.Round.FLOP);
  board.setPublicCardsArrayList([2, 18, 36]);
  await frame(c, pb.Code.MSG_S_PUBLIC_CARDS, board);
  assert.deepEqual(c.data.publicCards.state.cards, [2, 18, 36]);
  const count = c.updates.length;
  await frame(c, pb.Code.MSG_S_PUBLIC_CARDS, board);
  assert.equal(c.updates.length, count);
  const winner = new pb.ServerMessageWinner();
  winner.setHandNum(25);
  await frame(c, pb.Code.MSG_S_WINNER, winner);
  assert.equal(c.updates.length, count);
  winner.setHandNum(26);
  const result = new pb.Result();
  result.setSeatId(4);
  result.setChip(1500);
  result.setMyCardsList([14, 29]);
  winner.setResultsList([result]);
  await frame(c, pb.Code.MSG_S_WINNER, winner);
  assert.equal(c.data.seats.get(4).state.player.chips, 1500);
  await frame(c, pb.Code.MSG_S_HAND_CLEAR, new pb.ServerMessageHandClear());
  assert.equal(c.data.pot.amount, 0);
  assert.deepEqual(c.data.publicCards.state.cards, []);
  assert.deepEqual(seat.state.player.cards, []);
  assert.ok(events >= 6);
  assert.equal(c.data.seats.get(1), seat);
});
test('seat lifecycle and user identity are replaced, and another room cannot change data', async (t) => {
  const c = await setup(t);
  const seated = new pb.ServerMessageSeatedOthers();
  seated.setSeatId(3);
  seated.setUserRid(999);
  seated.setName('新玩家');
  seated.setAvatar('/avatar.png');
  seated.setChips(1200);
  await frame(c, pb.Code.MSG_S_SEATED_OTHERS, seated);
  assert.equal(c.data.seats.get(3).state.player.name, '新玩家');
  await frame(c, pb.Code.MSG_S_ACTION_ALL, action(3, pb.Def.Action.FOLD), 9999);
  assert.equal(c.data.seats.get(3).state.player.folded, false);
  const stand = new pb.ServerMessageStandup();
  stand.setSeatId(3);
  await frame(c, pb.Code.MSG_S_STANDUP, stand);
  assert.equal(c.data.seats.get(3).state.player, undefined);
  c.transport.emit('syncUser', { randomId: 123, nickname: '本人', avatar: '/me.png' });
  const me = new pb.ServerMessageSeated();
  me.setRecvSeatId(6);
  me.setChips(500);
  await frame(c, pb.Code.MSG_D_SEATED, me);
  assert.equal(c.data.info.snapshot.mySeat, 6);
  assert.equal(c.data.seats.get(6).state.player.name, '本人');
});
test('entry buffers notifications after the authoritative wire boundary; cancellation detaches the room', async (t) => {
  const c = await setup(t, snapshot(), (transport) =>
    transport.frame(pb.Code.MSG_S_ACTION_ALL, 1001, 0, action(1, pb.Def.Action.FOLD)),
  );
  assert.equal(c.data.seats.get(1).state.player.folded, true);
  c.abort.abort();
  const n = c.updates.length;
  await frame(c, pb.Code.MSG_S_ACTION_ALL, action(1, pb.Def.Action.CHECK));
  assert.equal(c.updates.length, n);
});
test('out-of-order public cards trigger full sync rather than corrupting the board', async (t) => {
  const c = await setup(t);
  const invalid = new pb.ServerMessagePublicCards();
  invalid.setRnd(pb.Def.Round.RIVER);
  invalid.setPublicCardsArrayList([40]);
  await frame(c, pb.Code.MSG_S_PUBLIC_CARDS, invalid);
  await tick();
  assert.deepEqual(c.data.publicCards.state.cards, [2, 18, 36]);
  assert.ok(
    c.transport.sent.some(
      (m) => m.action === 'wsSend' && outbound(m.payload.data).code === pb.Code.MSG_D_SYNC_ENTER,
    ),
  );
  assert.equal(c.data.info.snapshot.presentation, 'sync');
});
test('action request uses server limits, no optimistic chips, and one send per turn', async (t) => {
  const s = snapshot(),
    op = new pb.Operator(),
    limit = new pb.ActionLimit();
  op.setSeatId(4);
  op.setOpDeadline(123456);
  limit.setAction(pb.Def.Action.RAISE);
  limit.setMin(100);
  limit.setMax(300);
  op.setActionsList([limit]);
  s.setOperatorList([op]);
  const c = await setup(t, s);
  const metrics = captureNetwork(t);
  let sends = 0;
  const oldSend = c.transport.onSend;
  c.transport.onSend = (a, p) => {
    if (a === 'wsSend' && outbound(p.data).code === pb.Code.MSG_D_ACTION) {
      sends++;
      const body = pb.ClientMessageAction.deserializeBinary(outbound(p.data).body);
      assert.equal(body.getAmount(), 200);
      assert.equal(body.getAction(), pb.Def.Action.RAISE);
      c.transport.frame(pb.Code.MSG_D_ACTION, 1001, 0, new pb.ServerMessageAction());
    } else oldSend(a, p);
  };
  await assert.rejects(c.host.command(target, 'raise', c.abort.signal, 301), /失效/);
  const chips = c.data.seats.get(4).state.player.chips;
  await c.host.command(target, 'raise', c.abort.signal, 200);
  const timing = metrics.find(e => e.kind === 'action');
  assert.equal(timing.action, 4);
  assert.equal(timing.result, 0);
  assert.ok(timing.ms >= timing.prepare && timing.prepare >= 0);
  assert.deepEqual(Object.keys(timing).sort(), ['action','kind','ms','prepare','result']);
  assert.equal(c.data.seats.get(4).state.player.chips, chips);
  // CC silently ignores duplicate clicks until the authoritative action arrives.
  await c.host.command(target, 'raise', c.abort.signal, 200);
  assert.equal(sends, 1);
  await frame(c, pb.Code.MSG_S_ACTION_ALL, action(4, pb.Def.Action.RAISE, 804, 200));
  assert.equal(c.data.seats.get(4).state.player.chips, 804);
});
test('HTTP follows CC headers/envelope, distinguishes failures, cancels and rejects previous account responses', async () => {
  let token = 'test';
  let calls = 0;
  const client = new HttpClient(() => token, {
    baseUrl: '/api',
    fetch: async (url, init) => {
      calls++;
      assert.equal(url, '/api/user/info');
      assert.equal(init.headers.md5at, 'test');
      assert.equal(init.method, 'POST');
      return Response.json({ code: 0, data: { user: { un_id: 1, nickname: '玩家', avatar: '' } } });
    },
  });
  assert.equal((await new UserInfoRequest(client).execute()).user.un_id, 1);
  await assert.rejects(client.request('https://invalid.example/'), /接口/);
  assert.equal(calls, 1);
  const rejected = new HttpClient(() => token, {
    fetch: async () => Response.json({ code: 1001, message: '失效' }),
  });
  await assert.rejects(rejected.request('/api/user/info'), (e) => e.code === 1001);
  const httpError = new HttpClient(() => token, {
    fetch: async () => new Response('', { status: 503 }),
  });
  await assert.rejects(httpError.request('/api/user/info'), (e) => e.status === 503);
  const switched = new HttpClient(() => token, {
    fetch: async () => {
      token = 'next';
      return Response.json({ code: 0, data: {} });
    },
  });
  await assert.rejects(switched.request('/api/user/info'), (e) => e.name === 'AbortError');
  const timeout = new HttpClient(() => token, {
    timeoutMs: 5,
    fetch: async (_url, { signal }) =>
      new Promise((_resolve, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason)),
      ),
  });
  await assert.rejects(timeout.request('/api/user/info'), (e) => e.name === 'TimeoutError');
});
