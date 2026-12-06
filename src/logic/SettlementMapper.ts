import type { Result } from '@silenthill/agreement-web';
import type { Settlement } from '../core/Settlement.js';
/** CC net/messages/texas/Winner.ts: preserve winner selection and winCardsList branches. */
export class SettlementMapper {
  map(handNum: number, results: Result.AsObject[], mySeat: number, occupied: Set<number>): Settlement {
    const state: Settlement = {handNum, seats:{}, community:{}};
    let maxHv = 0;
    let maxResult: Result.AsObject | undefined;
    for (const result of results) {
      if (!occupied.has(result.seatId) || result.standUp) continue;
      const netChips = result.win + result.insuranceWin - result.insurance - result.handBet - result.fee;
      const seat: Settlement['seats'][number] = {cards:{},netChips};
      if (result.handValueType > 0) seat.handValueType = result.handValueType;
      state.seats[result.seatId] = seat;
      if (result.win - result.handBet > 0) {
        seat.win = {handValueType:result.handValueType,collectedChips:netChips};
        if (result.handValueType > maxHv) {maxHv=result.handValueType;maxResult=result;}
      }
      if (result.seatId === mySeat) {
        const pubH: number[] = [], myCardsH: number[] = [];
        result.winCardsList.forEach(v => {if(v.isPublic) pubH.push(v.card);else myCardsH.push(v.card);});
        seat.cards.highlight = myCardsH;
        state.community.highlight = pubH;
      }
    }
    if (maxResult) {
      const pubH: number[] = [], myCardsH: number[] = [];
      maxResult.winCardsList.forEach(v => {if(v.isPublic) pubH.push(v.card);else myCardsH.push(v.card);});
      state.seats[maxResult.seatId]!.cards.popup = myCardsH;
      state.community.popup = pubH;
      results.forEach(result => {
        if (!occupied.has(result.seatId) || result.standUp) return;
        if (result.handValueType > 0 && maxResult!.seatId !== result.seatId) state.seats[result.seatId]!.cards.popup = [];
      });
    }
    return state;
  }
}
