import { writeDx } from '../core/CrashProbe.js';
import type { GuestSitdownFlow } from '../logic/GuestSitdownFlow.js';
import { tableDiagnostic } from '../core/TableDiagnostics.js';
import { i18nMgr } from '../i18n/i18nMgr.js';
import type { HostMessage, HostTransport } from './HostTransport.js';
import type { ClientState, RoomTarget } from '../core/types.js';
import type { GameClient } from '../GameClient.js';
import { partnerMode } from './PartnerMode.js';
/** H5 menu events -> application entry. No DOM creation or protocol decoding here. */
export class H5EntryController {
  private off: () => void;
  private token = '';
  private currentClubID = 0;
  private userRID = 0;
  private port = 0;
  private ready = false;
  private restoreAttempted = false;
  private restoring?: RoomTarget;
  private hadTableSession = false;
  private disposed = false;
  private returnPath = '/home';
  private partnerId = 0;
  private partnerEntryMode = 0;
  private readonly resumeKey = 'mx.seated-table.v1';
  // Only remember a successful operation. A storage failure must remain retryable.
  private resumeValue: string | null | undefined;
  private saveResume(value: string | null): void {
    if (this.resumeValue === value) return;
    if (this.resumeValue === undefined) this.resumeValue = sessionStorage.getItem(this.resumeKey);
    if (this.resumeValue === value) return;
    if (value === null) sessionStorage.removeItem(this.resumeKey);
    else writeDx(sessionStorage, this.resumeKey, value, 9);
    this.resumeValue = value;
  }
  stateChanged(state: ClientState): void {
    if(this.disposed||state.phase==='destroyed')return;
    this.guest?.stateChanged(state,seat=>this.game.requestSeat(seat));
    if(state.phase==='error'){
      queueMicrotask(()=>{
        if(this.disposed||this.game.getState()!==state)return;
        if (state.error) this.toast(state.error);
        tableDiagnostic('dx.leave', 5, 0);
        this.game.leave();
        if (this.partnerId > 0 && this.partnerEntryMode === 2) {
          this.transport.send('h5Show', { reason: 'partnerLeaveTable', partnerId: this.partnerId, entryMode: this.partnerEntryMode });
        } else {
          this.transport.send('h5Navigate',{path:this.returnPath,replace:true,ensureVisible:true});
        }
      });
    }
    const leaving=state.phase==='hidden'&&this.hadTableSession;
    if(state.phase!=='hidden')this.hadTableSession=true;
    else this.hadTableSession=false;
    try {
      if(state.phase==='table'&&state.table?.mySeat&&state.target&&this.userRID&&this.port)
        this.saveResume(JSON.stringify({userRID:this.userRID,port:this.port,target:state.target,returnPath:this.returnPath}));
      else if(leaving||state.phase==='error'||(state.phase==='table'&&!state.table?.mySeat))
        this.saveResume(null);
    } catch { /* Storage restrictions do not prevent normal table entry. */ }
  }
  private validReturnPath(value: unknown): string {
    return typeof value==='string'&&value.startsWith('/')&&!value.startsWith('//')&&!/[\\\r\n]/.test(value)?value:'/home';
  }
  private matchesRestoreSocket(url: unknown): boolean {
    if(typeof url!=='string')return false;
    try {
      const socket = new URL(url);
      if (typeof location !== 'undefined' && socket.host === location.host && socket.pathname === `/mx-ws:${this.port}`) return true;
      return Number(socket.port) === this.port;
    } catch { return false; }
  }
  private restore(): void {
    if(this.partnerId>0&&partnerMode.initializing)return;
    if(this.restoreAttempted||!this.ready||!this.token||!this.userRID||this.game.getState().phase!=='hidden')return;
    this.restoreAttempted=true;
    try {
      const saved=JSON.parse(sessionStorage.getItem(this.resumeKey)??'null');
      const t=saved?.target;
      if(saved?.userRID!==this.userRID){this.saveResume(null);return;}
      if(!t||!Number.isSafeInteger(t.roomID)||t.roomID<=0||!Number.isSafeInteger(t.matchID)||t.matchID<0||!Number.isSafeInteger(t.roomType)||!Number.isInteger(saved.port)||saved.port<=0)return;
      this.returnPath=this.validReturnPath(saved.returnPath);
      this.restoring=t;this.port=saved.port;
      this.transport.send('wsConnect',{port:this.port,roomId:t.roomID,matchId:t.matchID});
    } catch { /* No valid saved room. */ }
  }
  constructor(
    private transport: HostTransport,
    private game: GameClient,
    private guest?:GuestSitdownFlow,
  ) {
    this.off = transport.subscribe((message) => this.receive(message));
  }
  private receive(message: HostMessage): void {
    const raw = message.payload,
      p = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    if(message.action==='tableSitdownAuth'){
      if(this.guest?.auth(p.state)&&p.state==='switching'){
        tableDiagnostic('dx.leave', 6, 0);
        this.game.leave();
      }
      return;
    }
    if(message.action==='syncPartnerMode'){
      this.partnerId=Number(p.partnerId)||0;
      this.partnerEntryMode=Number(p.entryMode)||0;
      partnerMode.set(p, key => this.transport.send('partnerFeatureAction', { key }));
      this.restore();
      return;
    }
    if(message.action==='exitTable')this.guest?.cancel();
    if(message.action==='syncUser'){this.userRID=Number(p.randomId)||0;this.restore();}
    if(message.action==='wsOpen'&&this.restoring&&this.matchesRestoreSocket(p.url)){
      const target=this.restoring;this.restoring=undefined;
      // H5 emits wsOpen immediately before REGISTER; defer entry until that send completes.
      queueMicrotask(()=>{
        if(this.token&&this.game.getState().phase==='hidden'){
          tableDiagnostic('dx.entry', 3);
          void this.game.enter(target);
        }
      });
    }
    if(message.action==='enterTable'||message.action==='enterMtt'){
      if(this.game.getState().phase==='hidden')
        this.returnPath=this.validReturnPath(typeof location==='undefined'?undefined:location.hash.slice(1));
      this.restoring=undefined;this.restoreAttempted=true;
      this.port=Number(p.websocketPort)||this.port;
    }
    if (message.action === 'syncCurrentClub') {
      const id = Number(p.clubId);
      this.currentClubID = Number.isSafeInteger(id) && id > 0 ? id : 0;
    }
    if (
      ['h5Ready', 'syncToken', 'enterTable', 'enterMtt'].includes(message.action) &&
      typeof p.token === 'string'
    ) {
      if (this.token && this.token !== p.token) {
        tableDiagnostic('dx.leave', 6, 0);
        this.game.leave();
      }
      partnerMode.clearForToken(p.token);
      if (!p.token || (this.token && this.token !== p.token && !partnerMode.matchesToken(p.token))) { this.partnerId = 0; this.partnerEntryMode = 0; }
      this.token = p.token;
      this.restore();
    }
    if (message.action === 'syncLanguage' && typeof p.locale === 'string') i18nMgr.setLanguage(p.locale);
    if (message.action === 'syncGlobalConfig' && p.raw && typeof p.raw === 'object') {
      const channel = (p.raw as Record<string, unknown>).channel_package_diamond_free_mode;
      if (typeof channel === 'boolean') i18nMgr.setClubLinkMode(channel);
    }
    if (message.action === 'h5Ready') {
      this.ready=true;this.restore();
      this.transport.send('ccAck', { ok: true, message: 'MX ready' });
      const safe = p.safeArea as Record<string, unknown> | undefined;
      for (const side of ['top', 'right', 'bottom', 'left']) {
        const inset = safe?.[side];
        if (typeof inset !== 'number' || !Number.isFinite(inset) || inset < 0) continue;
        // Safari's handshake samples the current screen. CSS env() tracks subsequent folds.
        const value = safe?.source === 'safari' || inset === 0
          ? '' : `max(env(safe-area-inset-${side}, 0px), ${inset}px)`;
        this.game.element.style.setProperty(`--mx-safe-${side}`, value);
      }
    }
    if (message.action === 'exitTable' || (message.action === 'syncToken' && p.token === '')) {
      this.restoring=undefined;
      try{this.saveResume(null);}catch{}
      tableDiagnostic('dx.leave', message.action === 'exitTable' ? 7 : 6, 0);
      this.game.leave();
      return;
    }
    if (message.action === 'enterMtt') {
      const info = p.matchInfo as Record<string, unknown> | undefined;
      // Older H5 bridge messages provide the identifier in matchInfo, as CC reads it.
      const matchID = Number(p.matchId ?? info?.match_id), roomID = Number(p.roomId ?? 0);
      if (!Number.isSafeInteger(matchID) || matchID <= 0 || !Number.isSafeInteger(roomID) || roomID < 0 || !this.token) {
        this.toast('赛事入桌参数不完整'); return;
      }
      const current=this.game.getState();
      if(current.target?.matchID===matchID&&['loading','entering','table'].includes(current.phase)&&(roomID===0||current.target.roomID===roomID)){
        this.transport.send('h5Hide');
        return;
      }
      tableDiagnostic('dx.entry', 2);
      void this.game.enter({roomID, matchID, roomType:Number(info?.type ?? 512), observer:!!p.isLookOn, clubID:this.currentClubID || Number(info?.club_id ?? 0)});
      return;
    }
    if (message.action !== 'enterTable') return;
    try {
      const info = p.roomInfo as Record<string, unknown> | undefined;
      const roomID = Number(p.roomId ?? info?.rid),
        roomType = Number(info?.room_type),
        clubID = Number(p.clubId ?? info?.club_id ?? 0);
      if (
        !info ||
        !Number.isSafeInteger(roomID) ||
        roomID <= 0 ||
        Number(info.rid) !== roomID ||
        !Number.isSafeInteger(roomType) ||
        roomType < 0 ||
        typeof p.token !== 'string' ||
        !p.token ||
        !Number.isFinite(Number(p.websocketPort)) ||
        Number(p.websocketPort) <= 0
      )
        throw new Error('入桌参数不完整，请从 H5 房间列表进入');
      const current = this.game.getState();
      if (
        current.target?.roomID === roomID &&
        ['loading', 'entering', 'table'].includes(current.phase)
      )
        return;
      this.guest?.entering(roomID);
      tableDiagnostic('dx.entry', 1);
      void this.game.enter({ roomID, roomType, matchID: 0, clubID, observer: false });
    } catch (error) {
      this.toast(error instanceof Error ? error.message : '入桌参数错误');
    }
  }
  private toast(message: string): void {
    this.transport.send('showToast', { type: 'fail', message });
  }
  destroy(): void {
    this.guest?.cancel();
    this.disposed=true;
    this.off();
    this.token = '';
    this.currentClubID = 0;
    this.partnerId = 0;
    this.partnerEntryMode = 0;
    partnerMode.clear();
  }
}
