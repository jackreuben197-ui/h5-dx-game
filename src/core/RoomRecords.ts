import type { GlobalConfigStore } from '../data/GlobalConfigStore.js';
import type { DiamondModel } from '../data/DiamondModel.js';
import type { PrivateUcChargeStore } from '../data/PrivateUcChargeStore.js';
import type { HistoryQuote } from './HistoryQuote.js';
import type { ProtocolRoomData } from '../data/ProtocolRoomData.js';
import type { TexasChatMessage } from '../data/TexasGameRoomDataChat.js';
import type { ReplayHandData } from '../data/ReplayHandData.js';
import type { TexasReportRoundMode } from '../data/TexasGameRoomDataReport.js';
import type { PlayerProfile } from './PlayerProfile.js';
/** Stable prompt codes for dx.leaveStep. */
export enum LeavePrompt {
    Direct = 0, CallTime = 1, Hand = 2,
    ClassicEmpty = 3, ClassicHeld = 4, BloodyEmpty = 5, BloodyHeld = 6,
}
/** Shared room data needed by live special operations, independent of history APIs. */
export interface SpecialOperations {
    readonly data: ProtocolRoomData;
    readonly config: Pick<RoomRecords['config'], 'global' | 'diamonds'>;
}
export interface RoomRecords {
    readonly diagnosticProfiles?: number;
    readonly media?: import('../media/TableMedia.js').TableMedia;
    readonly config: {
        global: GlobalConfigStore;
        diamonds: DiamondModel;
        privateUc: PrivateUcChargeStore;
    };
    readonly data: ProtocolRoomData;
    readonly userRID: number;
    readonly target: {
        roomID: number;
        matchID: number;
    };
    chatHistory?(older?:boolean,force?:boolean):Promise<void>;
    chatHistoryPage?(before:number):Promise<{messages:TexasChatMessage[];oldest:number|null;hasMore:boolean}>;
    sendChat?(text:string,danmu:boolean):Promise<void>;
    chatQuickMessages?():Promise<unknown>;
    diamondPurchase?: import('./DiamondPurchase.js').DiamondPurchase;
    safetyGuard?():void | Promise<void>;
    supportChat?():Promise<void>;
    playerStats(userRID: number): Promise<Record<string, number> | null>;
    playerProfile(userRID: number): Promise<PlayerProfile | null>;
    peekPlayerProfile?(userRID: number): PlayerProfile | undefined;
    savePlayerRemark(userRID: number, remark: string): Promise<void>;
    playerMuted(userRID: number): Promise<boolean>;
    setPlayerMuted(userRID: number, muted: boolean): Promise<void>;
    managePlayer(userRID: number, action: 'stand' | 'leave'): Promise<void>;
    disbandRoom?(): Promise<void>;
    subscribeDiamondBalance?(listener:(balance:number)=>void):()=>void;
    diamondBalance(): Promise<number>;
    giftDiamonds(userRID: number, amount: number): Promise<void>;
    refreshReport(): Promise<void>;
    jackpot(): Promise<void>;
    openJackpot?():void;
    mttRegistration?():void;
    mttReport?(section: import('./MttReport.js').MttReportSection, offset?: number): Promise<import('./MttReport.js').MttReportResult>;
    mttAddOn?():Promise<void>;
    mttAutoOp?(enable:boolean):Promise<void>;
    leavePrompt?(): LeavePrompt;
    leaveTable?(): boolean | void;
    insurance(): Promise<void>;
    round(mode: TexasReportRoundMode, round: number): Promise<number>;
    replay(hand: number, refresh?: boolean, stillCurrent?: () => boolean): Promise<ReplayHandData | null>;
    historyQuote(data: ReplayHandData): Promise<HistoryQuote>;
    peek(data: ReplayHandData): Promise<void>;
    reveal(data: ReplayHandData, round: number): Promise<void>;
    collected(data: ReplayHandData): Promise<boolean>;
    collect(data: ReplayHandData, remove: boolean, change: number): Promise<void>;
}
