import assert from 'node:assert/strict';
import test from 'node:test';
import { pb, record, snapshot } from './helpers/protocol-fixture.mjs';
import { LeavePrompt } from '../.test-build/core/RoomRecords.js';
import { ProtocolRoomData } from '../.test-build/data/ProtocolRoomData.js';
import { RoomRecordsService } from '../.test-build/logic/RoomRecordsService.js';
import { requestRoomLeave } from '../.test-build/logic/RoomLeave.js';

function setup(mode = 1, count = 2) {
  const data = new ProtocolRoomData();
  data.record = record().toObject();
  Object.assign(data.record, { squidBase: 20, squidMode: mode });
  const state = data.snapshot = snapshot().toObject();
  state.handInfo.inSquid = true;
  const mine = state.playersList.find(p => p.seatId === state.myInfo.seatId);
  Object.assign(mine, { inSquid: true, squidCount: count, status: pb.Def.CanPlayStatus.NORMAL, action: pb.Def.Action.CALL });
  const sent = [];
  const client = { send: (code, room, match, body) => sent.push([code, room, match, body.getRoom().getRoomId()]) };
  const records = new RoomRecordsService(data, { roomID: 1001, matchID: 0 }, 104,
    client, pb, {}, new AbortController().signal, {}, {});
  return { data, state, mine, sent, records, client };
}

test('classic/bloody prompts and Unity priority are evaluated at menu click', () => {
  for (const [mode, count, prompt] of [[0,0,LeavePrompt.ClassicEmpty], [0,1,LeavePrompt.ClassicHeld],
    [1,0,LeavePrompt.BloodyEmpty], [1,2,LeavePrompt.BloodyHeld]]) {
    const { data, mine, state, records } = setup(mode, count);
    assert.equal(records.leavePrompt(), prompt);
    mine.status = pb.Def.CanPlayStatus.AGREE_POST;
    mine.action = pb.Def.Action.NONE;
    state.handInfo.dealOrderList = [mine.seatId];
    assert.equal(records.leavePrompt(), prompt);
    mine.inSquid = false;
    assert.equal(records.leavePrompt(), LeavePrompt.Hand);
    mine.inSquid = true;
    state.handInfo.inSquid = false;
    assert.equal(records.leavePrompt(), LeavePrompt.Hand);
    state.handInfo.inSquid = true;
    data.record.calltime = 1;
    data.callTime.update(2, true);
    assert.equal(records.leavePrompt(), LeavePrompt.CallTime);
    mine.action = pb.Def.Action.FOLD;
    assert.equal(records.leavePrompt(), LeavePrompt.Direct);
  }
});

test('spectators, folded, inactive, hand end and non-squid tables bypass squid prompts', () => {
  const { data, mine, state, records } = setup();
  data.record.squidBase = 0;
  assert.equal(records.leavePrompt(), LeavePrompt.Direct);
  data.record.subConfigsList = [{ squidBase: 10 }];
  assert.equal(records.leavePrompt(), LeavePrompt.BloodyHeld);
  mine.action = pb.Def.Action.NONE;
  assert.equal(records.leavePrompt(), LeavePrompt.Direct);
  mine.action = pb.Def.Action.FOLD;
  assert.equal(records.leavePrompt(), LeavePrompt.Direct);
  mine.action = pb.Def.Action.CALL;
  mine.status = pb.Def.CanPlayStatus.KEEP_SEAT;
  assert.equal(records.leavePrompt(), LeavePrompt.Direct);
  mine.status = pb.Def.CanPlayStatus.NORMAL;
  state.gameStatus = pb.Def.GameStatus.HAND_END;
  assert.equal(records.leavePrompt(), LeavePrompt.Direct);
  state.gameStatus = pb.Def.GameStatus.HAND_FLOP;
  state.myInfo.seatId = 0;
  assert.equal(records.leavePrompt(), LeavePrompt.Direct);
});

test('cancel, confirm, direct exit and failed dispatch have distinct diagnostic sequences', t => {
  const { records, sent, state, client } = setup();
  const log = [], old = globalThis.window;
  globalThis.window = { dispatchEvent: ({ detail }) => log.push([detail.event, ...detail.values]) };
  t.after(() => { if (old === undefined) delete globalThis.window; else globalThis.window = old; });
  let commit, cancel, exits = 0, failures = 0;
  const click = () => requestRoomLeave(records, records.leavePrompt(),
    (yes, no) => { commit = yes; cancel = no; }, () => exits++, () => failures++);
  state.myInfo.willStandup = true;
  click();
  cancel();
  commit();
  assert.deepEqual(log.splice(0), [['dx.leaveStep',1,6], ['dx.leaveStep',3,6]]);
  assert.equal(sent.length, 0);
  assert.equal(exits, 0);
  click();
  commit();
  commit();
  assert.deepEqual(sent, [[pb.Code.MSG_D_LEAVE,1001,0,1001]]);
  assert.equal(exits, 1);
  assert.deepEqual(log.splice(0), [['dx.leaveStep',1,6], ['dx.leaveStep',2,6], ['dx.leaveStep',4,6], ['dx.leave',1,0]]);
  client.send = () => { throw Error('offline'); };
  state.myInfo.seatId = 0;
  click();
  assert.equal(failures, 1);
  assert.equal(exits, 1);
  assert.deepEqual(log, [['dx.leaveStep',1,0], ['dx.leaveStep',5,0]]);
});
