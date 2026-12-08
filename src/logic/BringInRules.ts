import type { RoomInfo } from '@silenthill/agreement-web';
export const BRING_IN_STEP_BB = 50;

/** Match the Cocos StepSlider snap before converting its progress into chips. */
export function bringInSliderPoint(min: number, max: number, step: number, position: number) {
    const range = max - min;
    if (range <= 0) return { progress: 1, amount: min };
    const tick = range > step ? Math.round(step / range * 10000) / 10000 : 0;
    let progress = Math.min(1, Math.max(0, position));
    if (tick >= 1) progress = 1;
    else if (tick > 0) progress = Math.round(Math.round(progress / tick) * tick * 10000) / 10000;
    if (progress >= 0.999) progress = 1;
    else if (progress <= 0.001) progress = 0;
    return { progress, amount: Math.min(max, min + Math.round(progress * range / step) * step) };
}

/** CC TexasGameRoomDataPlayerMine.caculateCanBringMinMax, with data dependencies adapted only. */
export class BringInRules {
    private roomData: { basicInfo: { deposit:number; sbante:{sb:number}; curMinRate:number; curMaxRate:number } };
    constructor(info: RoomInfo.AsObject, private totalChips = 0, private deposit = 0) {
        this.roomData = { basicInfo: { deposit:info.deposit, sbante:{sb:info.smallBlind}, curMinRate:info.currentMinRate, curMaxRate:info.currentMaxRate } };
    }
    public caculateCanBringMinMax() {
        let needDeposit = this.roomData.basicInfo.deposit;
        let totalChips = 0;
        needDeposit = Math.max(0, needDeposit - this.deposit);
        totalChips = this.totalChips;
        const bigBlind = this.roomData.basicInfo.sbante.sb * 2;
        let minAmount = this.roomData.basicInfo.curMinRate * bigBlind;
        minAmount += needDeposit;
        const maxAmount = this.roomData.basicInfo.curMaxRate * bigBlind - totalChips + needDeposit;
        return {
            minAmount,
            maxAmount,
            step: bigBlind,
            needDeposit: needDeposit > 0
        };
    }

}
