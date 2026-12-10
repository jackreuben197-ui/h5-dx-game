import type { Roomer } from '@silenthill/agreement-web';
import type { RoomTarget } from '../../core/types.js';
import type { HoldemRuntime } from '../ProtocolRuntime.js';
import type { ProtocolClient } from '../ProtocolClient.js';

/** Observers (1023) includes departed spectators; collect every page before publishing. */
export class ObserversRequest {
  constructor(private client: ProtocolClient, private pb: HoldemRuntime) {}

  async execute(target: RoomTarget, signal: AbortSignal): Promise<Roomer.AsObject[]> {
    const room = new this.pb.Room(); room.setRoomId(target.roomID); room.setMatchId(target.matchID);
    const observers: Roomer.AsObject[] = [];
    let total: number;
    do {
      const body = new this.pb.ClientMessageObservers(); body.setRoom(room);
      body.setOffset(observers.length); body.setLimit(1000);
      const result = await this.client.request(this.pb.Code.MSG_D_OBSERVERS, target.roomID, target.matchID, body, this.pb.ServerMessageObservers, signal);
      signal.throwIfAborted();
      if (result.status !== 0) throw new Error(`观众请求失败（${result.status}）`);
      total = result.total;
      if (!result.observersList.length && observers.length < total)
        throw new Error('观众列表未完整返回，请重试');
      observers.push(...result.observersList);
    } while (observers.length < total);
    return observers;
  }
}
