import { LeavePrompt, type RoomRecords } from '../core/RoomRecords.js';
import { tableDiagnostic } from '../core/TableDiagnostics.js';
import type { ProtocolRoomData } from '../data/ProtocolRoomData.js';
import type { HoldemRuntime } from '../net/ProtocolRuntime.js';

/** Unity OnClickExitBtn. Stand-up and keep-seat have separate rules and messages. */
export function roomLeavePrompt(data?: ProtocolRoomData, def?: HoldemRuntime['Def']): LeavePrompt {
  const room = data?.record;
  if (!room || !data || data.mtt) return LeavePrompt.Direct;
  const callTime = room.calltime === 1 && data.callTime.state.stay;
  const squidTable = room.squidBase > 0 || room.subConfigsList?.some(c => c.squidBase > 0);
  // Keep the existing non-squid and standalone demo behaviour.
  if (!squidTable || !def) return callTime ? LeavePrompt.CallTime : LeavePrompt.Direct;

  const state = data.snapshot, seat = state?.myInfo?.seatId;
  const mine = state?.playersList.find(p => p.seatId === seat);
  const { Action, CanPlayStatus, GameStatus } = def;
  if (!seat || !mine || !state?.handInfo || state.settlement || state.gameStatus === GameStatus.HAND_END ||
      (mine.status !== CanPlayStatus.NORMAL && mine.status !== CanPlayStatus.AGREE_POST) ||
      mine.action === Action.FOLD) return LeavePrompt.Direct;
  // DX clears the street action when public cards arrive, unlike Unity's hand status.
  if (mine.action === Action.NONE && !state.handInfo.dealOrderList.includes(seat)) return LeavePrompt.Direct;
  if (callTime) return LeavePrompt.CallTime;
  if (!state.handInfo.inSquid || !mine.inSquid) return LeavePrompt.Hand;
  if (room.squidMode === 0) return mine.squidCount > 0 ? LeavePrompt.ClassicHeld : LeavePrompt.ClassicEmpty;
  if (room.squidMode === 1) return mine.squidCount > 0 ? LeavePrompt.BloodyHeld : LeavePrompt.BloodyEmpty;
  return LeavePrompt.Hand;
}

/** Only a completed dispatch sets dx.leave. Opening or cancelling a prompt is not a departure. */
export function requestRoomLeave(
  records: Pick<RoomRecords, 'leaveTable'> | undefined, prompt: LeavePrompt,
  confirm: (commit: () => void, cancel: () => void) => void,
  leave: () => void, failed: (error: unknown) => void,
): void {
  const step = (stage: number) => tableDiagnostic('dx.leaveStep', stage, prompt);
  step(1);
  let resolved = false;
  const exit = () => {
    if (resolved) return;
    resolved = true;
    if (prompt !== LeavePrompt.Direct) step(2);
    try {
      if (records?.leaveTable?.()) step(4); // Handed to the bridge, not a server acknowledgement.
      tableDiagnostic('dx.leave', 1, 0);
      leave();
    } catch (error) {
      step(5);
      failed(error);
    }
  };
  if (prompt === LeavePrompt.Direct) exit();
  else confirm(exit, () => {
    if (resolved) return;
    resolved = true;
    step(3);
  });
}
