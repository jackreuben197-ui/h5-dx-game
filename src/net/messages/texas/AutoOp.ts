import type { ServerMessageAutoOp } from '@silenthill/agreement-web';
import { MessageContext } from '../MessageContext.js';
import { broadcastInput } from '../../../core/InputDiagnostics.js';
export function AutoOp(body: ServerMessageAutoOp.AsObject, context: MessageContext): boolean {
  context.player(body.seatId).isAutoop = body.enable;
  if(body.seatId && body.seatId===context.data.snapshot?.myInfo?.seatId)
    context.inputTicket=broadcastInput(1007,body.enable);
  return true;
}
