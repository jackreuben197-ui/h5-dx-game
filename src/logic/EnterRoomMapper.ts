import { BettingMapper } from './BettingMapper.js';
import type { RoomTarget, TableSnapshot } from '../core/types.js';
import { ProtocolRoomData } from '../data/ProtocolRoomData.js';
import type { HoldemRuntime } from '../net/ProtocolRuntime.js';

// EnterRoom/SyncEnter omit individual antes. A missing seat can leave its blind
// in allBet, so only use the difference when the hand contributions reconcile.
function recoverPreflopAnte(players: readonly { handBet: number; roundBet: number }[], total: number): number | undefined {
  let committed = 0, current = 0;
  for (const { handBet, roundBet } of players) {
    if (!Number.isSafeInteger(handBet) || !Number.isSafeInteger(roundBet) ||
        roundBet < 0 || handBet < roundBet) return undefined;
    committed += handBet;
    current += roundBet;
  }
  return committed === total && current > 0 ? total - current : undefined;
}

/** EnterRoom/SyncEnter share the CC full-snapshot rules; no inferred deal animation. */
export class EnterRoomMapper {
  constructor(private pb: HoldemRuntime) {}
  map(data: ProtocolRoomData, target: RoomTarget, revision: number): TableSnapshot {
    const room = data.record,
      s = data.snapshot;
    if (!room || !s || s.status !== 0) throw new Error('房间快照不完整');
    const mySeat = s.myInfo?.seatId ?? 0,
      hand = s.handInfo,
      actions = this.pb.Def.Action;
    if (!Number.isInteger(mySeat) || mySeat < 0 || mySeat > room.seatCount)
      throw new Error('当前座位标识无效');
    const mineOp = s.operatorList.find(
      (op) => op.seatId === mySeat && !op.isInsurance && !op.isAgreeSecondPc,
    );
    data.squid.refresh(room,s.roomInfo,s.playersList,mySeat,hand?.conRounds??0);
    const seen = new Set<number>();
    const players = s.playersList.map((player) => {
      if (
        !Number.isInteger(player.seatId) ||
        player.seatId < 1 ||
        player.seatId > room.seatCount ||
        seen.has(player.seatId)
      )
        throw new Error('快照座位数据无效');
      seen.add(player.seatId);
      if (!Number.isSafeInteger(player.chip) || player.chip < 0)
        throw new Error('玩家筹码超出安全整数范围');
      if(!player.keepSeatDeadline&&player.keepSeatLeftTime>0)player.keepSeatDeadline=Date.now()/1000+player.keepSeatLeftTime;
      // A normal operation is authoritative evidence that this player is back in the hand.
      if(s.operatorList.some(op=>op.seatId===player.seatId&&!op.isInsurance&&!op.isAgreeSecondPc&&op.actionsList.length)){
        player.status=this.pb.Def.CanPlayStatus.NORMAL;
        player.keepSeatReason=this.pb.Def.KeepSeatReason.KSR_NONE;
        player.keepSeatDeadline=0;player.keepSeatLeftTime=0;
      }
      let cards = [...player.cardsList];
      if (player.seatId === mySeat) {
        if (
          s.roomInfo?.delaySeeCard &&
          !mineOp &&
          cards.length > 0 &&
          s.gameStatus <= this.pb.Def.GameStatus.HAND_PREFLOP &&
          !player.roundActioned &&
          player.action !== actions.ALLIN
        )
          cards = cards.map(() => 0);
        if (mineOp?.cardsList.length) cards = [...mineOp.cardsList];
      }
      const names: Record<number, string> = {
        [actions.FOLD]: '弃牌',
        [actions.CHECK]: '过牌',
        [actions.CALL]: '跟注',
        [actions.RAISE]: '加注',
        [actions.BET]: '下注',
        [actions.ALLIN]: '全下',
        [actions.STRADDLE]: '抓',
        [actions.POST]: '补盲',
        [actions.POSTANTE]: '补前注',
        [actions.SB]: '小盲',
        [actions.BB]: '大盲',
      };
      return {
        seat: player.seatId,
        userRid: player.userRid,
        sex: player.sex,
        inMushroom:player.inMushroom,costMushroom:player.costMushroom,
        squidCount:player.squidCount,squidIn:player.inSquid,squidEscaped:player.squidEscaped,
        settlement: s.settlement?.handNum === hand?.handNum ? s.settlement?.seats[player.seatId] : undefined,
        name: player.name,
        chips: player.chip,
        roundBet: player.roundBet,
        avatar: player.avatar || undefined,
        cards,
        folded: player.action === actions.FOLD,
        winPercent100: (player as typeof player & { winPercent100?: number }).winPercent100 ??
          (player.winCardsInfo && player.winCardsInfo.lcCount > 0
            ? Math.min(10000, Math.round(player.winCardsInfo.wcCount * 10000 / player.winCardsInfo.lcCount))
            : undefined),
        canPlayStatus: player.status,
        isAutoop: player.isAutoop,
        keepSeatDeadline: player.keepSeatDeadline,
        keepSeatReason: player.keepSeatReason,
        roundActioned: player.roundActioned,
        showCardsSelection: [...((player as typeof player & {showCardsSelection?: number[]}).showCardsSelection ?? [])],
        insuranceDeadline: s.operatorList.find(op => op.seatId === player.seatId && op.isInsurance)?.opDeadline,
        action: names[player.action] ?? '',
      };
    });
    const pot = hand?.allBet ?? 0;
    if (!Number.isSafeInteger(pot) || pot < 0) throw new Error('底池超出安全整数范围');
    const preflop = hand && s.gameStatus === this.pb.Def.GameStatus.HAND_PREFLOP &&
      !hand.publicCardsList.length && !hand.potsList.length;
    if (preflop && s.preflopAnte === undefined && s.roomInfo?.ante) {
      // ActionAll changes roundBet but not handBet. Only try once per full snapshot.
      s.preflopAnte = recoverPreflopAnte(s.playersList, pot) ?? null;
    }
    const countdowns = s.operatorList.map(op => {
      // Resolve the legacy remaining-seconds fallback ONCE; unrelated packets must not reset it.
      if (!op.opDeadline && op.leftOpTime > 0) op.opDeadline = Date.now() / 1000 + op.leftOpTime;
      const totalTime = (op as typeof op & { totalOpDuration?: number }).totalOpDuration ?? (op.isInsurance ? room.insuranceOpDuration : op.isAgreeSecondPc ? room.secondPcsOpDuration : s.roomInfo?.opDuration) ?? 0;
      return { seat: op.seatId, deadline: op.leftOpTime > 0 ? op.opDeadline : 0, totalTime };
    });
    return {
      menu: {
        canDisband: target.matchID === 0 && data.canManageRoom('disbandRoom'),
        mttCanTrust: !!data.mtt?.gameStarted && mySeat>0 && !s.playersList.find(p=>p.seatId===mySeat)?.isAutoop,
        insurance: !!s.roomInfo?.insurance, retainType: s.roomInfo?.retainType ?? 0,
        retainMinRate: room.retainMinRate, storeChips: s.myInfo?.storeChips ?? 0,
        keepingSeat: !!s.playersList.find(p=>p.seatId===mySeat && (p.keepSeatDeadline || p.keepSeatLeftTime || p.keepSeatReason)),
        keepSeatDuration: room.keepSeatDuration,
      },
      countdowns,
      roundBet: hand?.roundBet ?? 0,
      delayTimes: mineOp?.delayTimes ?? 0,
      canAddTime: !!mineOp && (mineOp.delayTimes ?? 0) < (room.limitDelayTimes || 2),
      willStandup: !!s.myInfo?.willStandup,
      roomID: target.roomID,
      matchID: target.matchID,
      handNum: hand?.handNum ?? 0,
      handEnded: s.gameStatus === this.pb.Def.GameStatus.HAND_END,
      watch: data.watch.handNum === hand?.handNum ? {
        peek: data.watch.peek, reveal: data.watch.reveal,
        peekCost: data.watch.peekCost, revealCost: data.watch.revealCost,
        revealFree: data.watch.revealFree,
      } : undefined,
      revision,
      name: room.name,
      gameType: room.gameType,
      pokerType: room.pokerType,
      limitBetType: room.limitBetType,
      antiCheatType: s.roomInfo?.antiCheatType,
      seatCount: room.seatCount,
      mySeat,
      players,
      community: [...(hand?.publicCardsList ?? [])],
      secondCommunity: [...(hand?.secondPublicCardsList ?? [])],
      communityEmphasis: s.settlement?.handNum === hand?.handNum ? s.settlement?.community : undefined,
      pot,
      pots: hand?.potsList.map(p => p.amount) ?? [],
      preflopAnte: preflop ? s.preflopAnte ?? undefined : undefined,
      smallBlind: s.roomInfo?.smallBlind,
      ante: s.roomInfo?.ante,
      uniqueID: s.roomInfo?.uniqueId,
      actingSeat: s.operatorList.find(op => !op.isInsurance && !op.isAgreeSecondPc)?.seatId,
      dealerSeat: hand?.buSeatId,
      presentation: 'sync',
      ...new BettingMapper(this.pb).map(data),
    };
  }
}
