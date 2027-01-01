import { tableDiagnostic, tableUpdateExpected } from '../core/TableDiagnostics.js';
import { currentInput, duringInput, endBroadcast, recovery } from '../core/InputDiagnostics.js';
import { actionFinished, applyActionBroadcast } from '../core/NetworkDiagnostics.js';
import { partnerMode } from './PartnerMode.js';
import { AntiCheatRoomVideo } from '../net/messages/other/AntiCheatRoomVideo.js';
import { TableMedia } from '../media/TableMedia.js';
import { UserUsdtOrderNotify } from '../net/messages/other/UserUsdtOrderNotify.js';
import { RoomPanelCache } from '../logic/RoomPanelCache.js';
import { TableDiagnostics } from '../logic/TableDiagnostics.js';
import type { BuyInWallet } from '../core/Seating.js';
import { MttRoomLifecycle } from '../logic/MttRoomLifecycle.js';
import { EnterRoomRequest } from '../net/requests/EnterRoomRequest.js';
import type { GPS } from '@silenthill/agreement-web';
import { getRoomLocation, RoomLocationError } from '../logic/RoomLocation.js';
import { CPErrorCode } from '../i18n/CPErrorCode.js';
import { TableSettingNewLabels } from '../logic/TableSettingNewLabels.js';
import { GameplayTableSettingData } from '../data/GameplayTableSettingData.js';
import { GuestSitdownFlow, SeatLoginRequired } from '../logic/GuestSitdownFlow.js';
import { GameplayTableSettingDataProvider } from '../logic/GameplayTableSettingDataProvider.js';
import { EmojiService } from '../logic/EmojiService.js';
import { GlobalConfigStore } from '../data/GlobalConfigStore.js';
import { DiamondModel, type DiamondConfig } from '../data/DiamondModel.js';
import { PrivateUcChargeStore, PrivateUcFee } from '../data/PrivateUcChargeStore.js';
import { RoomRecordsService } from '../logic/RoomRecordsService.js';
import { SetAutoOnTableRequest } from '../net/requests/SetAutoOnTableRequest.js';
import { BringOutRules } from '../logic/BringOutRules.js';
import { BringInRequest } from '../net/requests/BringInRequest.js';
import { StoreChipsRequest } from '../net/requests/StoreChipsRequest.js';
import { KeepSeatRequest } from '../net/requests/KeepSeatRequest.js';
import type { BuyInQuote, BuyInSelection } from '../core/Seating.js';
import { RoomBringOutRequest } from '../net/http/RoomBringOutRequest.js';
import { BRING_IN_STEP_BB, BringInRules } from '../logic/BringInRules.js';
import { SeatedDataBuilder } from '../logic/SeatedDataBuilder.js';
import { SeatedRequest } from '../net/requests/SeatedRequest.js';
import { StandupRequest } from '../net/requests/StandupRequest.js';
import { RoomWalletRequest } from '../net/http/RoomWalletRequest.js';
import type { Action, RoomHost, RoomTarget, TableSnapshot, TableUpdate } from '../core/types.js';
import { HostSessionData } from '../data/HostSessionData.js';
import { ProtocolRoomData } from '../data/ProtocolRoomData.js';
import { ProtocolClient } from '../net/ProtocolClient.js';
import type { Packet } from '../net/PacketCodec.js';
import { ProtocolRuntime, type HoldemRuntime } from '../net/ProtocolRuntime.js';
import { HttpClient, type HttpOptions } from '../net/http/HttpClient.js';
import { UserInfoRequest } from '../net/http/UserInfoRequest.js';
import { SyncEnterRequest } from '../net/requests/SyncEnterRequest.js';
import { ActionRequest } from '../net/requests/ActionRequest.js';
import { AddTimeRequest } from '../net/requests/AddTimeRequest.js';
import { AgreePostRequest } from '../net/requests/AgreePostRequest.js';
import { ShowdownRequest } from '../net/requests/ShowdownRequest.js';
import { SettlementWatchRequest } from '../net/requests/SettlementWatchRequest.js';
import { mergeViewedPublicCards } from '../logic/MergeViewedPublicCards.js';
import { i18nMgr } from '../i18n/i18nMgr.js';
import { canWatchPlayerCards, canWatchPublicCards } from '../logic/ViewPlayerCardsConfig.js';
import { DiamondConfigType, resolvePrivateUcDiamondConfigType } from '../logic/DiamondConfigType.js';
import { TexasMessageHandler } from '../net/messages/texas/TexasMessageHandler.js';
import { MessageContext } from '../net/messages/MessageContext.js';
import { EnterRoomProcedure } from '../logic/EnterRoomProcedure.js';
import { EnterRoomMapper } from '../logic/EnterRoomMapper.js';
import { BettingMapper } from '../logic/BettingMapper.js';
import type { HostTransport } from './HostTransport.js';
interface RoomContext {
  diagnostics?: TableDiagnostics;
  target: RoomTarget;
  signal: AbortSignal;
  receive: (event: TableUpdate) => void;
  ready: boolean;
  entered: boolean;
  boundary: number;
  authoritySeen: boolean;
  packets: Packet[];
  syncTask?: Promise<void>;
  resyncRequested?: boolean;
  pendingTurn?: string;
  resolvingBetWallet?: boolean;
  walletClubID?: number;
  quote?: BuyInQuote;
  quotePreparation?: object;
  panelFunds?: RoomPanelCache<{wallet:BuyInWallet;diamondBalance?:number}>;
  seatingBusy?: boolean;
  standupTask?: Promise<boolean>;
  agreedPost?: string;
  showdownPending?: boolean;
  watchPending?: boolean;
}
/** HTTP / WS orchestration. Handlers update room data; projection drives observable UI models. */
export class MxRoomHost implements RoomHost {
  getDiagnostics(): TableDiagnostics | undefined { return this.current?.diagnostics; }
  readonly globalConfig = new GlobalConfigStore();
  readonly privateUc = new PrivateUcChargeStore();
  readonly diamonds: DiamondModel;
  readonly session = new HostSessionData();
  readonly http: HttpClient;
  roomData = new ProtocolRoomData();
  private client: ProtocolClient;
  private runtime: ProtocolRuntime;
  private pb?: HoldemRuntime;
  private router?: TexasMessageHandler;
  private off: (() => void)[] = [];
  private revision = 0;
  private quoteID = 0;
  readonly guestSitdown:GuestSitdownFlow;
  private tableSettingProvider?: GameplayTableSettingDataProvider;
  getTableSettings() { return this.roomData.tableSettings; }
  private updateTableSettings(): void {
    const d=this.roomData.tableSettings;
    if(!d.newLabels&&this.roomData.record&&this.current)d.newLabels=new TableSettingNewLabels(this.http,this.roomData.record.tribeId,this.current.signal,()=>d.emit(GameplayTableSettingData.LABELS_CHANGED));
    this.roomData.tableSettings.update(this.roomData.record,this.roomData.snapshot?.roomInfo,this.roomData.snapshot?.handInfo); }
  private current?: RoomContext;
  private mttLifecycle?: MttRoomLifecycle;
  private project(data: ProtocolRoomData, target: RoomTarget): TableSnapshot {
    const snapshot = new EnterRoomMapper(this.pb!).map(data,target,++this.revision);
    snapshot.roomLogo = this.session.roomLogo(data.record?.clubId || target.clubID || 0);
    snapshot.privateUc=this.globalConfig.isChannelDiamondFreeMode;
    if(snapshot.watch)snapshot.watch.privateUc=this.globalConfig.isChannelDiamondFreeMode;
    const own = data.snapshot?.operatorList.find(op=>op.seatId===data.snapshot?.myInfo?.seatId && !op.isInsurance && !op.isAgreeSecondPc);
    snapshot.canAddTime = (!data.mtt || data.mtt.delayTimeType !== 0) && !!own && own.delayTimes < this.globalConfig.resolveGameDelayTimes(data.record?.limitDelayTimes);
    if(snapshot.canAddTime&&data.record){
      const times=Math.min(5,own!.delayTimes+1),room=data.record,privateUc=this.globalConfig.isChannelDiamondFreeMode;
      const ext=this.diamonds.getDiamondConfigTypeExt(room.originType,room.shareTable,!!data.mtt,times);
      snapshot.addTimeCost=this.diamonds.getPrice(2,ext,data.snapshot?.roomInfo?.smallBlind??0,privateUc);
    }
    return snapshot;
  }
  private maybeAgreePost(context: RoomContext): void {
    const state=this.roomData.snapshot,seat=state?.myInfo?.seatId;
    const player=state?.playersList.find(p=>p.seatId===seat);
    if(!context.ready||!seat||player?.status!==this.pb?.Def.CanPlayStatus.NEED_POST){context.agreedPost=undefined;return;}
    const key=`${seat}:${state?.handInfo?.handNum??0}`;
    if(context.agreedPost===key)return;
    context.agreedPost=key;
    void this.agreePost(context.target,context.signal).catch(error=>this.report(error));
  }
  private watchCurrent(context: RoomContext, handNum: number): boolean {
    return this.current===context && context.ready && !context.signal.aborted &&
      this.roomData.watch.handNum===handNum && this.roomData.snapshot?.handInfo?.handNum===handNum &&
      this.roomData.snapshot.gameStatus===this.pb?.Def.GameStatus.HAND_END;
  }
  private publishWatch(context: RoomContext): void {
    if (this.current !== context || !context.ready || context.signal.aborted) return;
    const snapshot = this.project(this.roomData, context.target);
    // Watch controls update within the same hand. A recovery sync would cancel collection and payout.
    snapshot.presentation = 'live';
    context.receive({ type: 'snapshot', snapshot });
  }
  private async watchPrice(type: DiamondConfigType, ext: number, times=0): Promise<number> {
    const privateUc=this.globalConfig.isChannelDiamondFreeMode;
    if(!privateUc)await this.diamonds.reqDiamondConfig(type);
    const price=this.diamonds.getPrice(privateUc?resolvePrivateUcDiamondConfigType(type):type,ext,this.roomData.snapshot?.roomInfo?.smallBlind??0,privateUc);
    return privateUc&&type===DiamondConfigType.DiamondConfigTypePayWatchOtherCard
      ? this.privateUc.applyTieredPrice(PrivateUcFee.ViewOnePlayer,price,times):price;
  }
  private async prepareSettlementWatch(context: RoomContext): Promise<void> {
    const state=this.roomData.snapshot,record=this.roomData.record,watch=this.roomData.watch,handNum=watch.handNum;
    if(!state||!record||!handNum||context.target.matchID>0)return;
    const basic={shareTable:record.shareTable,originType:record.originType,tribeID:record.tribeId};
    const seated=(state.myInfo?.seatId??0)>0;
    const wantPeek=watch.peek&&canWatchPlayerCards(basic,seated,this.globalConfig);
    const wantReveal=watch.reveal&&canWatchPublicCards(basic,seated,this.globalConfig);
    watch.peek=false;watch.reveal=false;this.publishWatch(context);
    const request=new SettlementWatchRequest(this.client,this.pb!);
    await Promise.all([
      wantPeek?(async()=>{
        const times=await request.peekTimes(context.target,context.signal);
        const type=record.viewPlayerCards===2?DiamondConfigType.DiamondConfigTypePayWatchOtherCard:DiamondConfigType.DiamondConfigTypePayWatchOtherCardWatchAll;
        const ext=record.viewPlayerCards===2?(seated?3:1):(seated?12:11)+10*Math.min(times,4);
        const cost=await this.watchPrice(type,ext,times);
        if(!this.watchCurrent(context,handNum))return;
        watch.peekPayTimes=times;watch.peekCost=cost;watch.peek=true;this.publishWatch(context);
      })().catch(error=>this.report(error)):undefined,
      wantReveal?(async()=>{
        let free=0;
        if(this.globalConfig.isChannelDiamondFreeMode&&this.globalConfig.viewPublicCards.freeCount>0){
          const result=await this.http.request<{free_count?:number}>('/api/roomcenter/history/view_public_cards/free_count',{}, {signal:context.signal,clubID:record.clubId});
          free=Number(result?.free_count)||0;
        }
        const viewAll=this.globalConfig.viewPublicCards.viewType===2;
        const cost=free>0?0:await this.watchPrice(viewAll?DiamondConfigType.DiamondConfigTypeViewPublicCardsAll:DiamondConfigType.DiamondConfigTypeViewPublicCards,viewAll?0:watch.revealRound*1000);
        if(!this.watchCurrent(context,handNum)||(this.roomData.snapshot?.handInfo?.publicCardsList.length??5)>=5)return;
        watch.revealCost=cost;watch.revealFree=free>0;watch.reveal=true;this.publishWatch(context);
      })().catch(error=>this.report(error)):undefined,
    ]);
  }
  private records?: RoomRecordsService;
  private emojis?: EmojiService;
  private preferences?: import('../data/TexasGamePersonalSettings.js').TexasGamePersonalSettings;
  constructor(
    private transport: HostTransport,
    options: { runtime?: HoldemRuntime; timeoutMs?: number; http?: HttpOptions; preferences?: import('../data/TexasGamePersonalSettings.js').TexasGamePersonalSettings } = {},
  ) {
    this.preferences = options.preferences;
    this.guestSitdown=new GuestSitdownFlow(transport,()=>this.session.isGuestAccount||this.session.userID<=0||!this.session.token);
    this.runtime = new ProtocolRuntime(options.runtime);
    void this.runtime.load().catch(() => undefined);
    this.http = new HttpClient(() => this.session.token, options.http);
    this.diamonds=new DiamondModel(async type=>{const result=await this.http.request<{data?:unknown}>('/api/config/diamond/config',{config_type:type});return result?.data??result;});
    this.client = new ProtocolClient(transport, () => this.session.token, options.timeoutMs, body => {
      const error = this.pb?.ServerMessageError.deserializeBinary(body).toObject();
      return new Error(error
        ? CPErrorCode.ServerErrorDescription(error.status) || error.message || `服务端拒绝房间请求（${error.status}）`
        : '服务端拒绝房间请求（99）');
    }, (code, queueMs) => this.current?.diagnostics?.packet(code, queueMs));
    this.off.push(this.client.subscribe((packet) => this.receive(packet)));
    this.off.push(this.client.onError((error) => this.recover(error)));
    this.off.push(
      transport.subscribe((message) => {
        if (['wsClosed','wsReconnecting','wsReconnected','wsReconnectFailed'].includes(message.action))
          this.current?.diagnostics?.connection(message.action);
        if (this.current?.entered && message.action === 'wsReconnectFailed') tableDiagnostic('dx.link', 2);
        if (this.current?.entered && message.action === 'wsReconnected') tableDiagnostic('dx.link', 1);
        const configPayload=message.payload as {raw?:Record<string,unknown>;items?:Parameters<PrivateUcChargeStore['setFromH5Sync']>[0]['items']}|undefined;
        if(message.action==='syncGlobalConfig' && configPayload?.raw)this.globalConfig.setConfig(configPayload.raw);
        if(message.action==='syncDiamondConfig' && configPayload?.raw){
          for(const type of [2,8,9,17,30,31])this.diamonds.setFromH5Sync(type,(configPayload.raw[type]??{}) as Record<number,DiamondConfig>);
        }
        if(message.action==='syncPrivateUcChargeConfig')this.privateUc.setFromH5Sync({items:configPayload?.items});
        const previousToken = this.session.token;
        const previousUser = this.session.userID;
        this.session.update(message.action, message.payload);
        if (message.action==='syncUser' && previousUser!==this.session.userID)
          this.current?.diagnostics?.destroy();
        if (message.action === 'syncUserClub' && this.current?.entered && this.roomData.snapshot && this.pb)
          this.current.receive({ type: 'snapshot', snapshot: this.project(this.roomData, this.current.target) });
        if (previousToken && previousToken !== this.session.token) {
          this.current?.diagnostics?.destroy();
          this.current = undefined;
          this.roomData.clear();
          this.diamonds.clearConfig();this.privateUc.setFromH5Sync({items:[]});this.globalConfig.setConfig({});
        }
        if (
          ['wsClosed', 'wsReconnecting', 'wsReconnectFailed'].includes(message.action) &&
          this.current?.entered
        ) {
          this.current.ready = false;
          this.disableActions(this.current);
        }
        if (message.action === 'wsReconnected' && this.current?.entered)
          void this.sync().catch((error) => this.report(error));
      }),
    );
  }
  getEmojis(): EmojiService | undefined {
    const c = this.current;
    if (!c?.entered || c.signal.aborted || !this.pb) return;
    if (!this.emojis || this.emojis.data !== this.roomData.emoji)
      this.emojis = new EmojiService(this.roomData, c.target, this.session, this.client, this.pb, this.http, c.signal, this.globalConfig, () => this.current === c && c.ready);
    return this.emojis;
  }
  getRecords(): RoomRecordsService | undefined {
    const c=this.current;
    if(!c?.entered || c.signal.aborted || !this.pb)return;
    if(!this.records || this.records.data!==this.roomData)
      this.records=new RoomRecordsService(this.roomData,c.target,this.session.userRID,this.client,this.pb,this.http,c.signal,this.transport,{global:this.globalConfig,diamonds:this.diamonds,privateUc:this.privateUc},this.session);
    return this.records;
  }
  private warmRoomPanels(context: RoomContext, refreshPanels = false): void {
    if (this.current !== context || context.signal.aborted || !context.entered) return;
    void this.getRecords()?.jackpotFeature.preload();
    void this.getRecords()?.preloadPanels(refreshPanels);
    if(!context.target.matchID){
      if(refreshPanels)context.panelFunds?.invalidate();
      void this.panelFunds(context).get().catch(()=>{});
    }
    const playerIDs = this.roomData.snapshot?.playersList.filter(player => player.seatId > 0).map(player => player.userRid) ?? [];
    void this.getRecords()?.prefetchPlayers(playerIDs).catch(error => {
      if (!(error instanceof Error && error.name === 'AbortError')) console.warn('[MX player profile] Prefetch failed', error);
    });
    void this.getEmojis()?.refresh().catch(error => {
      if (!(error instanceof Error && error.name === 'AbortError')) console.warn('[MX props] Prefetch failed', error);
    });
  }
  private report(error: unknown): void {
    if (error instanceof Error && error.name === 'AbortError') return;
    this.transport.send('showToast', {
      type: 'fail',
      message: error instanceof Error ? error.message : '房间同步失败',
    });
  }
  private async diamondBalance(signal:AbortSignal):Promise<number>{
    const result=await this.http.request<{diamonds_wallet?:{diamonds?:number}}>('/api/user/user_diamonds_wallet',{}, {signal});
    return Number(result.diamonds_wallet?.diamonds??0);
  }
  private assertBringInAllowed():void {
    if(this.session.forbid)throw new Error(i18nMgr.Get('UIForbidBringInTips'));
  }
  async refreshUser(signal?: AbortSignal): Promise<void> {
    const token=this.session.token,balanceRevision=this.session.diamondRevision;
    const { user } = await new UserInfoRequest(this.http).execute(signal);
    signal?.throwIfAborted();
    if(token!==this.session.token)throw new Error('登录状态已更换');
    this.session.update('syncUser', {
      uid: user.p_u_id ?? this.session.userID,
      sex: user.sex ?? this.session.sex,
      randomId: user.un_id,
      nickname: user.nickname,
      avatar: user.avatar,
      raw:{user:balanceRevision===this.session.diamondRevision?user:{...user,diamonds:undefined}},
    });
  }
  async enter(
    target: RoomTarget,
    signal: AbortSignal,
    receive: (update: TableUpdate) => void,
  ): Promise<TableSnapshot> {
    if (!this.session.token) throw new Error('未收到 H5 登录上下文，请从 H5 房间入口进入');
    this.current?.diagnostics?.destroy();
    this.mttLifecycle?.destroy(); this.mttLifecycle=undefined;
    const context: RoomContext = (this.current = {
      target,
      signal,
      receive,
      ready: false,
      entered: false,
      boundary: 1002,
      authoritySeen: false,
      packets: [],
    });
    signal.addEventListener(
      'abort',
      () => {
        context.diagnostics?.destroy();
        if (this.current === context) {
          this.current = undefined;
          this.roomData.clear();
        }
        context.packets = [];
      },
      { once: true },
    );
    const pb = (this.pb = await this.runtime.load());
    signal.throwIfAborted();
    this.router = new TexasMessageHandler(pb);
    const data = await new EnterRoomProcedure(this.client, pb, () => this.current === context).run(target, signal);
    signal.throwIfAborted();
    if (this.current !== context) throw new DOMException('房间会话已更换', 'AbortError');
    data.restoreSpecialOperations(pb.Def.Round.FLOP, pb.Def.Round.TURN);
    const snapshot = this.project(data,target);
    this.roomData.media?.destroy();
    this.roomData = data;
    context.diagnostics = TableDiagnostics.forHttp({roomID:target.roomID,matchID:target.matchID,
      roomType:target.roomType,gameType:data.record?.gameType??0}, this.http, signal,
      this.session.userID>0&&!this.session.isGuestAccount&&this.session.token?String(this.session.userID):undefined);
    if([2,3].includes(data.record?.antiCheatType??0)){
      data.media = new TableMedia(data,this.session.userRID,this.http,this.globalConfig,signal,message=>this.transport.send('showToast',{message}),target.matchID,async()=>{
        if(this.current===context&&this.roomData===data&&!signal.aborted)await this.requestStandup(context,signal);
      });
      if(this.preferences){
        void data.media.setOneKeyMute(this.preferences.oneKeyMute);
        void data.media.setOneKeyPowerSaving(this.preferences.oneKeyPowerSaving);
      }
    }
    if(data.mtt){
      const active=()=>this.current===context&&!signal.aborted;
      this.mttLifecycle=new MttRoomLifecycle(data,target,this.client,pb,this.transport,signal,active,
        async(roomID,observer)=>{
          if(!active())return;
          context.ready=false;context.boundary=1002;context.authoritySeen=false;context.packets=[];
          target.roomID=roomID;target.observer=observer;
          const response=await new EnterRoomRequest(this.client,pb).execute(target,signal);
          if(!active())return;
          if(observer&&response.myInfo?.seatId)throw new Error('赛事观战响应座位无效');
          data.snapshot=response;data.record!.rid=target.roomID;
          data.mtt!.observer=observer;data.mtt!.applySnapshot(response.mttInfo,response.mttProgress,response.myInfo);
          data.mtt!.syncHandState(response.gameStatus);data.mtt!.setTableTransferWaiting(false);
          data.restoreSpecialOperations(pb.Def.Round.FLOP,pb.Def.Round.TURN);
          context.ready=true;
          data.media?.sync();
          context.receive({type:'transfer',snapshot:this.project(data,target)});
          for(const packet of context.packets.splice(0))this.apply(packet,context);
        },()=>{if(active())context.receive({type:'snapshot',snapshot:this.project(data,target)});},
        ()=>{if(active()){
          tableDiagnostic('dx.leave', 8, 0);
          context.receive({type:'closed',roomID:target.roomID,matchID:target.matchID,reason:''});
        }});
      signal.addEventListener('abort',()=>this.mttLifecycle?.destroy(),{once:true});
    }
    this.updateTableSettings();
    data.media?.sync();
    context.entered = true;
    context.ready = true;
    this.transport.send('setHeartbeatMode', { mode: 'in-gameplay' });
    for (const packet of context.packets.splice(0)) {
      if (!context.ready) break;
      this.apply(packet, context);
    }
    this.maybeAgreePost(context);
    this.warmRoomPanels(context);
    return snapshot;
  }
  private receive(packet: Packet): void {
    const context = this.current;
    if(context?.entered&&!context.signal.aborted&&packet.code===902){
      if(packet.roomID===context.target.roomID&&packet.matchID===context.target.matchID)AntiCheatRoomVideo(this.pb!.ServerMessageUtilAntiCheatRoomVideo.deserializeBinary(packet.body).toObject(),this.roomData.media);
      return;
    }
    if(context?.entered&&!context.signal.aborted&&this.pb&&packet.code===this.pb.Code.MSG_S_USER_USDT_ORDER_NOTIFY){
      const notice=this.pb.ServerMessageUserUsdtOrderNotify.deserializeBinary(packet.body).toObject();
      const service=this.getRecords()?.diamondPurchase;
      if(service&&UserUsdtOrderNotify(notice,service)){
        context.panelFunds?.invalidate();
        const keys:Record<number,string>={2:'UIClub_Text88',3:'UIClub_Text89',4:'UIClub_DoneCancel',5:'UIClub_Done3'};
        this.transport.send('showToast',{type:notice.status===2?'success':'fail',message:i18nMgr.Get(keys[notice.status]!)});
        void service.catalog().catch(()=>{});
      }
      return;
    }
    if(context&&!context.signal.aborted&&this.mttLifecycle?.global(packet))return;
    if (
      !context ||
      context.signal.aborted ||
      packet.roomID !== context.target.roomID ||
      packet.matchID !== context.target.matchID
    )
      return;
    if (packet.code === this.pb?.Code.MSG_S_LEAVE_NOTIFICATION) {
      const body = this.pb.ServerMessageLeaveNotification.deserializeBinary(packet.body).toObject();
      if(this.mttLifecycle?.leave(body))return;
      const reasons = this.pb.Def.LeaveReason;
      const cause = body.reason === reasons.LR_FORCE ? 2 : body.reason === reasons.LR_GAME_END ? 3
        : body.reason === reasons.LR_ACTIVE ? 1 : 4;
      tableDiagnostic('dx.leave', cause, body.reason);
      this.current = undefined;
      this.roomData.clear();
      context.receive({
        type: 'closed',
        roomID: packet.roomID,
        matchID: packet.matchID,
        reason: `房间已退出（${body.reason}）`,
      });
      return;
    }
    if (!context.ready) {
      if (packet.code === context.boundary) {
        // The full snapshot supersedes everything before this exact wire position.
        context.authoritySeen = true;
        context.packets = [];
      } else if (context.authoritySeen && this.router?.accepts(packet.code)) {
        if (context.packets.length >= 1000) {
          this.recover(new Error('房间消息积压，请重新进入'));
          return;
        }
        context.packets.push(packet);
      }
      return;
    }
    this.apply(packet, context);
  }
  private apply(packet: Packet, context: RoomContext): void {
    if (this.current !== context || context.signal.aborted || !this.router?.accepts(packet.code))
      return;
    const diagnostics = context.diagnostics, started = diagnostics ? performance.now() : 0;
    // Transaction: a malformed delta never leaves half-mutated seats behind.
    const code = this.pb!.Code;
    const phase = packet.code === code.MSG_S_START_INFO ? 'dx.deal'
      : packet.code === code.MSG_S_WINNER ? 'dx.winner'
      : packet.code === code.MSG_S_HAND_CLEAR ? 'dx.clear' : undefined;
    if (phase) tableDiagnostic(phase, 0);
    const original = this.roomData.snapshot;
    this.roomData.snapshot = structuredClone(original);
    try {
      const message = new MessageContext(this.roomData, this.pb!, this.session);
      if (!this.router.dispatch(packet, message)) {
        this.roomData.snapshot = original;
        if (phase) tableDiagnostic(phase, 2);
        return;
      }
      const snapshot = this.project(this.roomData,context.target);
      snapshot.presentation = message.presentation;
      if (message.presentation === 'deal')
        snapshot.dealOrder = [...(this.roomData.snapshot?.handInfo?.dealOrderList ?? [])];
      if (
        [
          this.pb!.Code.MSG_S_ACTION_ALL,
          this.pb!.Code.MSG_S_START_INFO,
          this.pb!.Code.MSG_S_HAND_CLEAR,
          this.pb!.Code.MSG_S_WINNER,
          this.pb!.Code.MSG_S_PUBLIC_CARDS,
          this.pb!.Code.MSG_S_AGREE_SECOND_PCS_TRIGGED,
          this.pb!.Code.MSG_S_INSURANCE_TRIGGED,
        ].some((code) => code === packet.code)
      )
        context.pendingTurn = undefined;
      this.updateTableSettings();
      this.roomData.media?.sync();
      // The router accepted this delta. The subscriber may render synchronously in receive().
      if (phase || packet.code === code.MSG_S_ACTION_ALL) tableUpdateExpected();
      if (packet.code === code.MSG_S_ACTION_ALL)
        applyActionBroadcast(packet, () => duringInput(message.inputTicket,()=>context.receive({ type: 'snapshot', snapshot })));
      else if(message.inputTicket) duringInput(message.inputTicket,()=>context.receive({ type: 'snapshot', snapshot }));
      else context.receive({ type: 'snapshot', snapshot });
      endBroadcast(message.inputTicket);
      if(packet.code===this.pb!.Code.MSG_S_WINNER)
        void this.prepareSettlementWatch(context);
      if(packet.code===this.pb!.Code.MSG_S_BUY_INSURANCE)
        void this.getRecords()?.refreshReport().catch(error=>this.report(error));
      this.maybeAgreePost(context);
      if (packet.code === this.pb!.Code.MSG_D_SEATED || packet.code === this.pb!.Code.MSG_S_SEATED_OTHERS)
        this.warmRoomPanels(context, packet.code === this.pb!.Code.MSG_D_SEATED);
      if (phase) tableDiagnostic(phase, 1);
    } catch (error) {
      if (phase) tableDiagnostic(phase, 3);
      this.roomData.snapshot = original;
      this.recover(error);
    } finally {
      diagnostics?.measure('apply', performance.now() - started);
    }
  }
  private disableActions(context: RoomContext): void {
    if (!this.pb || !this.roomData.snapshot) return;
    const snapshot = this.project(this.roomData,context.target);
    context.receive({
      type: 'snapshot',
      snapshot: { ...snapshot, actions: [], betting: undefined },
    });
  }
  private recover(error: unknown): void {
    this.report(error);
    const context = this.current;
    if (!context?.entered || context.signal.aborted) return;
    context.ready = false;
    this.disableActions(context);
    if (context.syncTask) context.resyncRequested = true;
    else void this.sync().catch((error) => this.report(error));
  }
  sync(location?: GPS.AsObject, signal?: AbortSignal): Promise<void> {
    const context = this.current;
    if (!context?.entered || context.signal.aborted) return Promise.resolve();
    signal?.throwIfAborted();
    if (context.syncTask) return location ? context.syncTask.then(() => {
      if (this.current !== context || context.signal.aborted) throw new DOMException('房间会话已更换', 'AbortError');
      return this.sync(location, signal);
    }) : context.syncTask;
    context.ready = false;
    context.boundary = location ? this.pb!.Code.MSG_D_ENTER_ROOM : this.pb!.Code.MSG_D_SYNC_ENTER;
    context.authoritySeen = false;
    context.packets = [];
    this.disableActions(context);
    const requestController = new AbortController();
    const cancelRequest = () => requestController.abort();
    context.signal.addEventListener('abort', cancelRequest, { once: true });
    signal?.addEventListener('abort', cancelRequest, { once: true });
    const task = (async () => {
      const requestSignal = requestController.signal;
      // GPS exists only on EnterRoom in the current protocol. Reconcile its full
      // snapshot before Seated so the server checks this seat attempt's location.
      const snapshot = location
        ? await new EnterRoomRequest(this.client, this.pb!).execute(context.target, requestSignal, location)
        : await new SyncEnterRequest(this.client, this.pb!).execute(context.target, requestSignal);
      requestSignal.throwIfAborted();
      if (this.current !== context || context.signal.aborted) return;
      const candidate = new ProtocolRoomData();
      candidate.record = this.roomData.record;
      candidate.mtt = this.roomData.mtt;
      candidate.snapshot = snapshot;
      const previous = this.roomData.snapshot;
      if (previous?.handInfo && previous.handInfo.handNum === snapshot.handInfo?.handNum &&
          previous.gameStatus === this.pb!.Def.GameStatus.HAND_PREFLOP &&
          snapshot.gameStatus === this.pb!.Def.GameStatus.HAND_PREFLOP)
        candidate.snapshot.preflopAnte = previous.preflopAnte ?? undefined;
      if(this.roomData.watch.handNum===snapshot.handInfo?.handNum&&snapshot.gameStatus===this.pb!.Def.GameStatus.HAND_END)
        Object.assign(candidate.watch,this.roomData.watch);
      else this.roomData.watch.clear();
      const mapped = this.project(candidate,context.target);
      // Keep room-scoped panel subscriptions/cache stable across authoritative resync.
      this.roomData.snapshot = snapshot;
      this.roomData.mtt?.applySnapshot(this.roomData.snapshot?.mttInfo,this.roomData.snapshot?.mttProgress,this.roomData.snapshot?.myInfo);
      if(this.roomData.snapshot)this.roomData.mtt?.syncHandState(this.roomData.snapshot.gameStatus);
      this.roomData.restoreSpecialOperations(this.pb!.Def.Round.FLOP, this.pb!.Def.Round.TURN);
      this.updateTableSettings();
      this.roomData.report.roomersFetched = false;
      context.pendingTurn = undefined;
      context.ready = true;
      this.roomData.media?.sync();
      context.receive({ type: 'snapshot', snapshot: mapped });
      const self=snapshot.playersList?.find(p=>p.seatId===snapshot.myInfo?.seatId);
      recovery(4,self?(self.isAutoop?2:1):0);
      this.maybeAgreePost(context);
      this.warmRoomPanels(context);
      for (const packet of context.packets.splice(0)) {
        if (!context.ready) break;
        this.apply(packet, context);
      }
    })();
    context.syncTask = task.finally(() => {
      context.signal.removeEventListener('abort', cancelRequest);
      signal?.removeEventListener('abort', cancelRequest);
      context.syncTask = undefined;
      if (context.resyncRequested && this.current === context && !context.signal.aborted) {
        context.resyncRequested = false;
        void this.sync().catch((error) => this.report(error));
      }
    });
    return context.syncTask;
  }
  async command(
    target: RoomTarget,
    action: Action,
    signal: AbortSignal,
    amount?: number,
    started = performance.now(),
  ): Promise<void> {
    const ticket=currentInput();
    const context = this.current;
    if (
      !context?.ready ||
      context.signal.aborted ||
      context.target.roomID !== target.roomID ||
      context.target.matchID !== target.matchID
    ) {
      ticket?.finish(17);
      throw new Error('房间正在同步，请稍后操作');
    }
    const mapper = new BettingMapper(this.pb!);
    const turn = mapper.map(this.roomData).betting?.id;
    if (!turn || context.pendingTurn || context.resolvingBetWallet) {
      ticket?.finish(!turn?18:context.pendingTurn?30:31);
      return;
    }
    const request = mapper.resolve(this.roomData, action, amount);
    // Do not confuse the lobby's selected club with the wallet actually bound to this table.
    if (this.roomData.record?.goldType === 1 && context.walletClubID === undefined) {
      context.resolvingBetWallet = true;
      let wallet;
      try {
        wallet = await new RoomWalletRequest(this.http).execute(target.roomID, signal);
      } finally {
        context.resolvingBetWallet = false;
      }
      if (!Number.isSafeInteger(wallet.club_id) || wallet.club_id < 0)
        throw new Error('带入钱包信息无效');
      if (
        this.current !== context ||
        signal.aborted || context.signal.aborted ||
        !context.ready ||
        mapper.map(this.roomData).betting?.id !== turn
      )
        throw new Error('操作时机已改变');
      context.walletClubID = wallet.club_id;
      const latest = mapper.resolve(this.roomData, action, amount);
      if (latest.action !== request.action || latest.amount !== request.amount)
        throw new Error('操作金额已改变');
    }
    context.pendingTurn = turn;
    const dispatch = performance.now();
    try {
      await duringInput(ticket,()=>new ActionRequest(this.client, this.pb!).execute(
        { ...target, clubID: context.walletClubID ?? 0 },
        request.action,
        request.amount,
        signal,
      ));
      actionFinished(action, started, dispatch, 0);
    } catch (error) {
      actionFinished(action, started, dispatch, signal.aborted ? 4 : 1);
      // A timeout may have executed remotely: reconcile before permitting another action.
      if (this.current === context && !signal.aborted)
        void this.sync().catch((error) => this.report(error));
      throw error;
    }
  }
  private seatContext(target: RoomTarget, seat?: number): RoomContext {
    const c = this.current;
    if(!c?.ready || c.signal.aborted || c.target.roomID !== target.roomID || c.target.matchID !== target.matchID)
      throw new Error('房间正在同步，请稍后重试');
    if(seat !== undefined) {
      if(!Number.isInteger(seat) || seat < 1 || seat > (this.roomData.record?.seatCount ?? 0)) throw new Error('座位无效');
      if(this.roomData.snapshot?.myInfo?.seatId) throw new Error('你已在座位上');
      if(this.roomData.snapshot?.playersList.some(p => p.seatId === seat)) throw new Error('该座位已被占用');
    }
    return c;
  }
  async prepareSeat(target: RoomTarget, seat: number, signal: AbortSignal): Promise<BuyInQuote> {
    if(seat===0)return this.prepareBringIn(target,signal);
    const c = this.seatContext(target, seat);
    if(this.session.isGuestAccount){this.guestSitdown.begin(target,seat);throw new SeatLoginRequired();}
    if(c.seatingBusy) throw new Error('坐下请求正在处理');
    const preparation=c.quotePreparation={};
    c.quote = undefined;
    await this.refreshUser(signal);
    this.assertBringInAllowed();
    try { await this.roomData.media?.prepareSeat(); }
    catch(error) {
      if(signal.aborted)throw error;
      throw new Error(i18nMgr.Get('MX_MediaPermission'));
    }
    signal.throwIfAborted();
    const result = await new RoomBringOutRequest(this.http).execute(target.roomID, signal);
    signal.throwIfAborted();
    if(this.seatContext(target, seat) !== c) throw new Error('房间会话已更换');
    this.tableSettingProvider ??= new GameplayTableSettingDataProvider(this.http,this.globalConfig);
    const permissions = await this.tableSettingProvider.getData(this.roomData.record!,target.clubID || this.roomData.record!.clubId,signal);
    signal.throwIfAborted();
    if(this.seatContext(target,seat)!==c)throw new Error('房间会话已更换');
    this.updateTableSettings();
    this.roomData.tableSettings.roomPermissions=permissions;
    const info = this.roomData.snapshot!.roomInfo!;
    const score = this.roomData.record?.goldType === 3;
    const diamond = this.roomData.record?.goldType === 4;
    const direct = score || diamond;
    const diamondBalance = diamond ? await this.diamondBalance(signal) : undefined;
    signal.throwIfAborted();
    if(this.seatContext(target,seat)!==c)throw new Error('房间会话已更换');
    if(!direct && this.roomData.record?.goldType !== 1) throw new Error('当前钱包类型的带入流程尚未接入');
    // Private packages must only fund from the entry club, including returns.
    // Normal alliance tables may use another member club's wallet.
    const channelClubID = this.globalConfig.isChannelDiamondFreeMode ? (target.clubID || this.roomData.record!.clubId) : 0;
    const wallets = (result.wallet ?? []).filter(w => !this.globalConfig.isChannelDiamondFreeMode || (channelClubID > 0 && w.club_id === channelClubID));
    if(!direct && !wallets.length) throw new Error('未找到可用的支付钱包');
    const last = result.last_bring_out;
    const compatible = last && (direct || wallets.some(w => w.club_id === last.club_id)) ? last : undefined;
    // CC Sitdown return-table branch: bring out plus fee, less deposit must be positive.
    const returnAmount = compatible && compatible.to_wallet + compatible.fee - info.deposit > 0
      ? compatible.to_wallet + compatible.fee : undefined;
    const bringToTable = returnAmount === undefined ? 0 : returnAmount - info.deposit;
    const autoReturn = returnAmount !== undefined && (
      direct || info.retainType === 0 || info.retainType === 2 ||
      (info.retainType === 1 && bringToTable >= info.limitRetainMinRate * info.smallBlind * 2)
    );
    if(!direct && returnAmount !== undefined && compatible && compatible.to_wallet > (wallets.find(w=>w.club_id===compatible.club_id)?.gold ?? 0))
      throw new Error('钱包余额不足以返场');
    if(info.antiCheatType === 4) throw new Error('当前人脸验证桌尚未支持');

    const limits = new BringInRules(info).caculateCanBringMinMax();
    // CC only restores the old amount on direct return. Its buy-in dialog uses
    // the normal selectable range when automatic retention requires more chips.
    const min = autoReturn ? returnAmount! : limits.minAmount, max = autoReturn ? returnAmount! : limits.maxAmount;
    if(!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min < 0 || max < min || limits.step <= 0)
      throw new Error('当前带入范围无效');
    const quote: BuyInQuote = { funding:diamond?'diamond':score?'score':'wallet',diamondBalance,scoreClubID:direct?(compatible?.club_id ?? (diamond?0:wallets.length===1?wallets[0]!.club_id:target.clubID ?? this.roomData.record!.clubId)):undefined,id:++this.quoteID,seat,roomName:this.roomData.record!.name,smallBlind:info.smallBlind,
      min,max,step:limits.step * BRING_IN_STEP_BB,wallets:direct?[]:wallets,deposit:limits.needDeposit ? info.deposit : 0,returnOrNew:result.return_table && (!last || compatible) ? 1 : 0,returnAmount,returnClubID:returnAmount !== undefined ? compatible?.club_id : undefined,
      canAuto:!direct && info.retainType === 0 && returnAmount === undefined,autoReturn,
      security:{ip:info.limitIp,gps:info.limitGps,delay:info.delaySeeCard,media:info.antiCheatType >= 2} };
    if(c.quotePreparation!==preparation)throw new Error('带入信息已失效，请重新打开');
    c.quote = quote;
    return structuredClone(quote);
  }
  async sitDown(target: RoomTarget, selection: BuyInSelection, signal: AbortSignal): Promise<void> {
    const c = this.seatContext(target), q = c.quote;
    if(!q || q.id !== selection.quoteID || c.seatingBusy) throw new Error('带入信息已失效，请重新选择座位');
    this.assertBringInAllowed();
    if(q.mode==='add') {
      if(this.roomData.snapshot?.myInfo?.seatId!==q.seat)throw new Error('座位已变更');
      const info=this.roomData.snapshot!.roomInfo!, mine=this.roomData.snapshot!.myInfo!;
      const limits=new BringInRules(info,mine.totalChips,this.roomData.snapshot!.playersList.find(p=>p.seatId===q.seat)?.deposit??0).caculateCanBringMinMax();
      if(selection.amount<limits.minAmount||selection.amount>limits.maxAmount)throw new Error('带入范围已改变，请重新打开');
    } else this.seatContext(target, q.seat);
    c.panelFunds?.invalidate();
    const wallet = q.wallets.find(w => w.club_id === selection.clubID);
    if((q.funding==='score'||q.funding==='diamond' ? selection.clubID!==(q.returnClubID??q.scoreClubID??0) : !wallet) || (q.returnClubID !== undefined && q.returnClubID !== selection.clubID)) throw new Error('支付钱包已变更');
    if(!Number.isSafeInteger(selection.amount) || selection.amount < q.min || selection.amount > q.max ||
       (selection.amount !== q.max && (selection.amount-q.min)%q.step !== 0)) throw new Error('带入金额超出范围');
    if(selection.autoAmount !== 0 && (!q.canAuto || !Number.isSafeInteger(selection.autoAmount) || selection.autoAmount < q.min || selection.autoAmount > q.max))
      throw new Error('自动补充金额无效');
    c.seatingBusy = true;
    try {
      if(q.funding==='diamond' && !q.autoReturn && !this.globalConfig.isChannelDiamondFreeMode && selection.amount > await this.diamondBalance(signal)*100)throw new Error(i18nMgr.Get('UISend_diamondsNo'));
      signal.throwIfAborted();
      if(this.seatContext(target)!==c || c.quote!==q)throw new Error('带入信息已失效');
      if(q.mode==='add') {
        await new BringInRequest(this.client,this.pb!).execute(target,selection.amount,!!this.roomData.record?.limitBringIn,signal);
        c.quote=undefined;
        if(selection.autoAmount>0) {
          try{await new SetAutoOnTableRequest(this.client,this.pb!).execute(target,selection.autoAmount,signal);}
          catch(error){this.report(new Error('补充筹码已成功，自动充值设置失败：'+(error instanceof Error?error.message:String(error))));}
        }
      } else {
        if (target.matchID === 0 && (this.roomData.snapshot?.roomInfo?.limitGps || this.roomData.record?.limitGpsOn)) {
          const location = await getRoomLocation(signal);
          signal.throwIfAborted();
          if(this.seatContext(target,q.seat)!==c || c.quote!==q)throw new DOMException('房间会话已更换', 'AbortError');
          await this.sync(location, signal);
          signal.throwIfAborted();
          if(this.seatContext(target,q.seat)!==c || c.quote!==q)throw new DOMException('房间会话已更换', 'AbortError');
        }
        const data = new SeatedDataBuilder().build(target,this.roomData.snapshot!.roomInfo!,q,selection);
        await new SeatedRequest(this.client,this.pb!).execute(target,data,signal);
      }
      if(this.current === c) {
        c.walletClubID = selection.clubID; c.quote = undefined;
        // Seated has already updated the authority and emitted the live seat move,
        // just as CC does. Immediate SyncEnter would cancel that move before the
        // buy-in dialog closes. Keep the existing add-chips reconciliation only.
        if(q.mode==='add') {
          c.panelFunds?.invalidate();this.records?.diamondPurchase.invalidate();
          await this.sync();
        }
      }
    } catch(error) {
      // A local GPS failure sent no room/seat request. Keep the quote so the same
      // Confirm button can retry after the user grants permission or acquisition recovers.
      if(this.current === c && !signal.aborted && !(error instanceof RoomLocationError)) { c.quote = undefined; void this.sync().catch(e=>this.report(e)); }
      throw error;
    } finally { c.seatingBusy = false; }
  }
  private async loadPanelFunds(c:RoomContext,signal:AbortSignal):Promise<{wallet:BuyInWallet;diamondBalance?:number}>{
    const diamond=this.roomData.record?.goldType===4;
    const [,wallet,balance]=await Promise.all([this.refreshUser(signal),diamond?Promise.resolve({club_id:0,gold:0,club_name:''}):new RoomWalletRequest(this.http).execute(c.target.roomID,signal),diamond?this.diamondBalance(signal):Promise.resolve(undefined)]);
    return {wallet,diamondBalance:balance};
  }
  private panelFunds(c:RoomContext):RoomPanelCache<{wallet:BuyInWallet;diamondBalance?:number}>{
    return c.panelFunds??=new RoomPanelCache(()=>this.loadPanelFunds(c,c.signal),c.signal);
  }
  private async prepareBringIn(target: RoomTarget, signal: AbortSignal): Promise<BuyInQuote> {
    const c=this.seatContext(target);
    if(c.seatingBusy)throw new Error('座位请求正在处理');
    const seat=this.roomData.snapshot?.myInfo?.seatId;
    if(!seat)throw new Error('请先坐下');
    const preparation=c.quotePreparation={};
    c.quote=undefined;
    const partner=partnerMode.matchesToken(this.session.token);
    if(!partner){await this.refreshUser(signal);this.assertBringInAllowed();}
    // Version D can receive external top-ups while the table stays open. Its
    // buy-in must bypass both cached funds and an older background preload.
    const {wallet,diamondBalance}=await (partner?this.loadPanelFunds(c,signal):this.panelFunds(c).get());
    this.assertBringInAllowed();
    signal.throwIfAborted();
    if(this.seatContext(target)!==c||this.roomData.snapshot?.myInfo?.seatId!==seat)throw new Error('座位已变更');
    const info=this.roomData.snapshot.roomInfo!,mine=this.roomData.snapshot.myInfo!,player=this.roomData.snapshot.playersList.find(p=>p.seatId===seat);
    const limits=new BringInRules(info,mine.totalChips,player?.deposit??0).caculateCanBringMinMax();
    if(limits.maxAmount<limits.minAmount||limits.step<=0)throw new Error('已达到当前最大带入额度');
    const score=this.roomData.record?.goldType===3,diamond=this.roomData.record?.goldType===4,direct=score||diamond;
    signal.throwIfAborted();
    if(this.seatContext(target)!==c)throw new Error('房间会话已更换');
    const q:BuyInQuote={funding:diamond?'diamond':score?'score':'wallet',diamondBalance,scoreClubID:direct?(wallet?.club_id??c.walletClubID??target.clubID??this.roomData.record!.clubId):undefined,mode:'add',id:++this.quoteID,seat,roomName:this.roomData.record!.name,smallBlind:info.smallBlind,
      min:limits.minAmount,max:limits.maxAmount,step:limits.step * BRING_IN_STEP_BB,wallets:direct?[]:[wallet],returnOrNew:0,
      deposit:limits.needDeposit?info.deposit-(player?.deposit??0):0,canAuto:!direct&&info.retainType===0,
      security:{ip:info.limitIp,gps:info.limitGps,delay:info.delaySeeCard,media:info.antiCheatType>=2}};
    if(c.quotePreparation!==preparation)throw new Error('带入信息已失效，请重新打开');
    c.quote=q;return structuredClone(q);
  }
  async storeChips(target:RoomTarget,amount:number,signal:AbortSignal):Promise<void> {
    const c=this.seatContext(target),s=this.roomData.snapshot!,info=s.roomInfo!,player=s.playersList.find(p=>p.seatId===s.myInfo?.seatId);
    if(c.seatingBusy||!player||info.retainType!==2)throw new Error('当前不能带出筹码');
    if(!new BringOutRules(player.chip,this.roomData.record!.retainMinRate,info.smallBlind).valid(amount))throw new Error('带出金额超出范围，请重新选择');
    c.seatingBusy=true;
    try{await new StoreChipsRequest(this.client,this.pb!).execute(target,amount,signal);if(this.current===c)await this.sync();}
    catch(error){if(this.current===c&&!signal.aborted)void this.sync().catch(e=>this.report(e));throw error;}
    finally{c.seatingBusy=false;}
  }
  async keepSeat(target:RoomTarget,keep:boolean,signal:AbortSignal):Promise<void> {
    const c=this.seatContext(target),duration=this.roomData.record?.keepSeatDuration??0;
    if(c.seatingBusy||!this.roomData.snapshot?.myInfo?.seatId)throw new Error('当前不能留座离桌');
    if(keep&&duration<=0)throw new Error('当前牌桌未配置留座时间');
    c.seatingBusy=true;
    try{
      await new KeepSeatRequest(this.client,this.pb!).execute(target,keep,duration,signal);
      if(!keep&&this.current===c&&!signal.aborted){
        const player=this.roomData.snapshot?.playersList.find(p=>p.seatId===this.roomData.snapshot?.myInfo?.seatId);
        if(player){player.keepSeatReason=this.pb!.Def.KeepSeatReason.KSR_NONE;player.keepSeatDeadline=0;player.keepSeatLeftTime=0;
          c.receive({type:'snapshot',snapshot:this.project(this.roomData,target)});}
      }
    }
    finally{c.seatingBusy=false;}
  }
  async addTime(target:RoomTarget,signal:AbortSignal):Promise<void> {
    const c=this.seatContext(target),s=this.roomData.snapshot!;
    const op=s.operatorList.find(o=>o.seatId===s.myInfo?.seatId && !o.isAgreeSecondPc);
    if(this.roomData.mtt?.delayTimeType===0||!op||op.delayTimes>=this.globalConfig.resolveGameDelayTimes(this.roomData.record?.limitDelayTimes))throw new Error('当前不能加时');
    await new AddTimeRequest(this.client,this.pb!).execute(target,op.delayTimes,signal);
    if(this.current!==c||signal.aborted)return;
    // The 1014 reply is also projected by TexasMessageHandler.AddTime.
  }
  async agreePost(target:RoomTarget,signal:AbortSignal):Promise<void> {
    this.seatContext(target);
    const s=this.roomData.snapshot!,p=s.playersList.find(p=>p.seatId===s.myInfo?.seatId);
    if(p?.status!==this.pb!.Def.CanPlayStatus.NEED_POST)return;
    await new AgreePostRequest(this.client,this.pb!).execute(target,signal);
  }
  async showdown(target:RoomTarget,cardIndex:number,signal:AbortSignal):Promise<void> {
    const c=this.seatContext(target),s=this.roomData.snapshot!,seat=s.myInfo?.seatId;
    const p=s.playersList.find(p=>p.seatId===seat);
    if(c.showdownPending||!p||(p.status!==this.pb!.Def.CanPlayStatus.NORMAL&&p.status!==this.pb!.Def.CanPlayStatus.AGREE_POST)||p.action===this.pb!.Def.Action.NONE||!Number.isInteger(cardIndex)||cardIndex<0||!p.cardsList[cardIndex]||p.cardsList[cardIndex]<=0)throw new Error('当前不能亮出这张牌');
    const hand=s.handInfo?.handNum;
    const previous=(p as typeof p & {showCardsSelection?:number[]}).showCardsSelection;
    const selection=p.cardsList.map((_,index)=>previous?.[index]===1?1:0);
    selection[cardIndex]=selection[cardIndex]===1?0:1;
    c.showdownPending=true;
    try{
      await new ShowdownRequest(this.client,this.pb!).execute(target,selection,signal);
      const latest=this.roomData.snapshot;
      if(this.current===c&&!signal.aborted&&latest&&latest.handInfo?.handNum===hand&&latest.myInfo?.seatId===seat){
        const current=latest.playersList.find(v=>v.seatId===seat) as (typeof p & {showCardsSelection?:number[]})|undefined;
        if(current&&current.cardsList.length===selection.length&&current.action!==this.pb!.Def.Action.NONE){current.showCardsSelection=selection;c.receive({type:'snapshot',snapshot:this.project(this.roomData,target)});}
      }
    }finally{c.showdownPending=false;}
  }
  async agreeSecondPcs(target:RoomTarget,agree:boolean,signal:AbortSignal):Promise<void>{
    this.seatContext(target);const vote=this.roomData.secondPcs;
    if(!vote.state.active||vote.state.pending||vote.state.deadline<=Date.now()/1000)return;
    vote.state={...vote.state,pending:true};
    const pb=this.pb!,room=new pb.Room();room.setRoomId(target.roomID);room.setMatchId(target.matchID);
    const body=new pb.ClientMessageAgreeSecondPcsActive();body.setRoom(room);body.setAgree(agree);
    try {await this.client.request(pb.Code.MSG_D_AGREE_SECOND_PCS_ACTIVE,target.roomID,target.matchID,body,pb.ServerMessageAgreeSecondPcsActive,signal);}
    catch(error){if(!signal.aborted)vote.state={...vote.state,pending:false};throw error;}
  }
  async joinSquid(target:RoomTarget,signal:AbortSignal):Promise<void>{
    this.seatContext(target);if(!this.roomData.squid.state.showJoin)return;
    const pb=this.pb!,room=new pb.Room();room.setRoomId(target.roomID);room.setMatchId(target.matchID);
    const body=new pb.ClientMessageSquidInActive();body.setRoom(room);body.setEnable(true);
    await this.client.request(pb.Code.MSG_D_SQUID_IN_ACTIVE,target.roomID,target.matchID,body,pb.ServerMessageSquidInActive,signal);
  }
  async buyInsurance(target:RoomTarget,buyList:import('@silenthill/agreement-web').PotInsuranceBuy.AsObject[],confirm:boolean,signal:AbortSignal):Promise<void>{
    this.seatContext(target);if(!this.roomData.insurance.state.operator)return;
    const pb=this.pb!,room=new pb.Room();room.setRoomId(target.roomID);room.setMatchId(target.matchID);
    const body=new pb.ClientMessageBuyInsuranceActive();body.setRoom(room);body.setConfirm(confirm);body.setStep(true);
    body.setBuyList(buyList.map(item=>{const buy=new pb.PotInsuranceBuy();buy.setPotId(item.potId);buy.setRound(item.round);buy.setActiveAmount(item.activeAmount);buy.setActiveOutsList(item.activeOutsList);buy.setPassiveAmount(item.passiveAmount);buy.setPassiveOutsList(item.passiveOutsList);buy.setInsurEv(item.insurEv);return buy;}));
    // Submit all pot drafts together; replies/broadcasts update the room-scoped state.
    this.client.send(pb.Code.MSG_D_BUY_INSURANCE_ACTIVE,target.roomID,target.matchID,body,signal);
  }
  async watchSettlement(target:RoomTarget,kind:'peek'|'reveal',signal:AbortSignal):Promise<void>{
    const context=this.seatContext(target),watch=this.roomData.watch,handNum=watch.handNum;
    if(!this.watchCurrent(context,handNum)||context.watchPending||!watch[kind])throw new Error('本手看牌操作已失效');
    context.watchPending=true;
    watch[kind]=false;this.publishWatch(context);
    const request=new SettlementWatchRequest(this.client,this.pb!);
    try{
      if(kind==='peek'){
        await request.peek(target,signal);
        // CC ViewPlayerCards acknowledges the purchase; ShowViewCards (1127) reveals opponents.
        if(this.current===context&&!signal.aborted)
          this.transport.send('showToast',{type:'success',message:i18nMgr.Get('UITexas_LookCardFlipSuccessTips',[],'翻牌成功，详情可去牌谱查看')});
      }else{
        const count=this.roomData.snapshot?.handInfo?.publicCardsList.length??0;
        if(count>=5)throw new Error('公共牌已经全部显示');
        const round=this.globalConfig.viewPublicCards.viewType===2?0:count===0?this.pb!.Def.Round.PREFLOP:count===3?this.pb!.Def.Round.FLOP:count===4?this.pb!.Def.Round.TURN:-1;
        if(round<0)throw new Error('公共牌状态无效');
        const result=await request.reveal(target,round,signal);
        if(this.watchCurrent(context,handNum)){
          const hand=this.roomData.snapshot!.handInfo!;
          hand.publicCardsList=mergeViewedPublicCards(hand.publicCardsList,result.publicCardsList);
          if(result.publicCards2List.length)hand.secondPublicCardsList=[...hand.publicCardsList.slice(0,5-result.publicCards2List.length),...result.publicCards2List];
          watch.revealRound=Number(result.round)||0;
          watch.reveal=hand.publicCardsList.length<5;
          this.publishWatch(context);
          if(watch.reveal)void this.prepareSettlementWatch(context);
        }
      }
    }catch(error){if(this.watchCurrent(context,handNum)){watch[kind]=true;this.publishWatch(context);}throw error;}
    finally{context.watchPending=false;}
  }
  async standup(target: RoomTarget, signal: AbortSignal): Promise<boolean> {
    const c = this.seatContext(target);
    if(!this.roomData.snapshot?.myInfo?.seatId) return false;
    if(c.standupTask)return c.standupTask;
    if(c.seatingBusy) throw new Error('座位请求正在处理');
    c.seatingBusy = true;
    try {
      return await this.requestStandup(c,signal);
    }
    finally { c.seatingBusy = false; }
  }
  private requestStandup(c:RoomContext,signal:AbortSignal):Promise<boolean> {
    if(c.standupTask)return c.standupTask;
    const data=this.roomData,seat=data.snapshot?.myInfo?.seatId;
    if(!seat)return Promise.resolve(false);
    if(data.snapshot?.myInfo?.willStandup)return Promise.resolve(true);
    const task=(async()=>{
      const pending=await new StandupRequest(this.client,this.pb!).execute(c.target,signal);
      if(pending&&this.current===c&&!signal.aborted&&this.roomData===data&&data.snapshot?.myInfo?.seatId===seat){
        data.snapshot.myInfo.willStandup=true;
        c.receive({type:'snapshot',snapshot:this.project(data,c.target)});
      }
      return pending;
    })().finally(()=>{if(c.standupTask===task)c.standupTask=undefined;});
    c.standupTask=task;return task;
  }
  destroy(): void {
    this.current?.diagnostics?.destroy();
    this.guestSitdown.cancel();
    this.mttLifecycle?.destroy();
    this.off.forEach((off) => off());
    this.client.destroy();
    this.current = undefined;
    this.roomData.clear();
    this.session.clear();
  }
}
