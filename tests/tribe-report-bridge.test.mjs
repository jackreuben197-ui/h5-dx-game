import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomRecordsService } from '../.test-build/logic/RoomRecordsService.js';

function fixture(seated = true) {
  const sent = [], controller = new AbortController();
  const service = {
    data: { record: { tribeId: 7 }, snapshot: { playersList: [
      { userRid: 102683, seatId: 1 },
      ...(seated ? [{ userRid: 106914, seatId: 2 }] : []),
    ] } },
    userRID: 106914, target: { roomID: 806618 }, signal: controller.signal,
    transport: { send: (...args) => sent.push(args) },
    refreshReport: () => { throw new Error('Safety guard must not fetch Roomers for report candidates'); },
  };
  return { service, sent, controller };
}

test('seated players open safety guard synchronously with a report entry and no Roomers request', () => {
  const { service, sent } = fixture();
  RoomRecordsService.prototype.safetyGuard.call(service);
  assert.deepEqual(sent, [['showPanel', { panelType: 'safetyGuard', props: {
    tribeId: 7, roomId: 806618, selfRandomId: 106914, canReport: true,
  } }]]);
});
test('observers retain safety guard but receive no report entry or candidate request', () => {
  const { service, sent } = fixture(false);
  RoomRecordsService.prototype.safetyGuard.call(service);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][1].props.canReport, false);
  assert.equal('reportPlayers' in sent[0][1].props, false);
});
test('a player without a positive seat is treated as an observer', () => {
  const { service, sent } = fixture();
  service.data.snapshot.playersList[1].seatId = 0;
  RoomRecordsService.prototype.safetyGuard.call(service);
  assert.equal(sent[0][1].props.canReport, false);
});
test('a disposed room cannot open a safety panel', () => {
  const { service, sent, controller } = fixture();
  controller.abort();
  RoomRecordsService.prototype.safetyGuard.call(service);
  assert.equal(sent.length, 0);
});
test('a non-alliance room does not open alliance safety guard', () => {
  const { service, sent } = fixture();
  service.data.record.tribeId = 0;
  RoomRecordsService.prototype.safetyGuard.call(service);
  assert.equal(sent.length, 0);
});
