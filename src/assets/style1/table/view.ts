import { connectProbe, kb, sendProbe, type CrashProbe } from '../../../core/CrashProbe.js';
import { TableHealth } from '../../../logic/TableHealth.js';
import { tableDiagnostic, tableRendered } from '../../../core/TableDiagnostics.js';
import { inputRendered } from '../../../core/InputDiagnostics.js';
import { LeavePrompt } from '../../../core/RoomRecords.js';
import { requestRoomLeave, roomLeavePrompt } from '../../../logic/RoomLeave.js';
import { atlasCache, spineStats } from '../effects/spine/SpineMetrics.js';
import { GameplayTableSettingView } from './components/GameplayTableSettingView/GameplayTableSettingView.js';
import type { TableDiagnostics } from '../../../logic/TableDiagnostics.js';
import { RecordDialogView } from './components/RecordDialogView/RecordDialogView.js';
import { TableRecordGestures } from './components/TableRecordGestures/TableRecordGestures.js';
import desktop from './layouts/desktop.json';
import {desktopScale} from './layouts/landscape-layout.js';
import { isIOSStandalone, supportsStageZoom, usesReducedTableRendering } from './layouts/stage-scaling.js';
import './layouts/stage-scaling.css';
import { InsuranceRulesView } from './components/InsuranceRulesView/InsuranceRulesView.js';
import { GameRulesView } from './components/GameRulesView/GameRulesView.js';
import { TableEffectAnchors } from '../effects/TableEffectAnchors.js';
import { bindTableAppearance, renderedTableAppearance } from './appearance/TableAppearanceContext.js';
import { classicFelt, cardBacks } from './appearance/TableSkin.js';
import { imageReady, imageStats, imageBreakdown } from './resources.js';
import { getBrand } from './appearance/BrandManifest.js';
import { TableMediaView } from './components/TableMediaView/TableMediaView.js';
import './media.css';
import { TableToolsView } from './components/TableToolsView/TableToolsView.js';
import { TableChatView } from './components/TableChatView/TableChatView.js';
import './mtt.css';
import { MttReportView } from './components/MttReportView/MttReportView.js';
import { MttTableStateView } from './components/MttTableStateView/MttTableStateView.js';
import './jackpot.css';
import { JackpotView } from './components/JackpotView/JackpotView.js';
import { CPErrorCode } from '../../../i18n/CPErrorCode.js';
import './mushroom-boom.css';
import { MushroomBoomView } from './components/MushroomBoomView/MushroomBoomView.js';
import { SquidView } from './components/SquidView/SquidView.js';
import './squid.css';
import './special-operations.css';
import { AgreeSecondPcsView } from './components/AgreeSecondPcsView/AgreeSecondPcsView.js';
import { InsuranceView } from './components/InsuranceView/InsuranceView.js';
import type { RoomEmojis } from '../../../core/RoomEmojis.js';
import { EmojiController } from '../../../logic/EmojiController.js';
import { EmojiView } from './components/EmojiView/EmojiView.js';
import { SeatEmojiView } from './components/SeatEmojiView/SeatEmojiView.js';
import './emoji.css';
import type { RoomRecords, SpecialOperations } from '../../../core/RoomRecords.js';
import { ReportController } from '../../../logic/ReportController.js';
import { HistoryController } from '../../../logic/HistoryController.js';
import { ReportView } from './components/ReportView/ReportView.js';
import { HistoryView } from './components/HistoryView/HistoryView.js';
import { PlayerInfoView } from './components/PlayerInfoView/PlayerInfoView.js';
import './records.css';
import './components/GameRulesView/layout.css';
import './player-info.css';
import { DeskBackgroundView } from './components/DeskBackgroundView/DeskBackgroundView.js';
import { AllInTestView } from './components/AllInTestView/AllInTestView.js';
import { OpeningSpineEffect } from '../effects/OpeningSpineEffect.js';
import { SpineEffects } from '../effects/SpineEffects.js';
import { SeatPositionMotion } from './SeatPositionMotion.js';
import defaultSettings, { TexasGamePersonalSettings as Settings } from '../../../data/TexasGamePersonalSettings.js';
import { AppearanceResources } from './AppearanceResources.js';
import { BringOutView } from './components/BringOutView/BringOutView.js';
import { PersonalSettingsView } from './components/PersonalSettingsView/PersonalSettingsView.js';
import { CardView } from './components/CardView/CardView.js';
import { i18nMgr } from '../../../i18n/i18nMgr.js';
import type { SeatingActions } from '../../../core/Seating.js';
import { BuyInController } from '../../../logic/BuyInController.js';
import { BuyInView } from './components/BuyInView/BuyInView.js';
import { StringHelper } from '../../../logic/StringHelper.js';
import { ChipFormatter } from '../../../logic/ChipFormatter.js';
import { TableSound } from '../audio/TableSound.js';
import { RoundMotion } from './RoundMotion.js';
import { SoundControlView } from './components/SoundControlView/SoundControlView.js';
import type { Action, TableSnapshot } from '../../../core/types.js';
import { TableData } from '../../../data/TableData.js';
import { TableInfoData } from '../../../data/TableInfoData.js';
import { TablePresenter } from '../../../logic/TablePresenter.js';
import { BindingScope } from '../../../binding/BindingScope.js';
import { bindEvent } from '../../../binding/bindEvent.js';
import type { SeatPositionMode } from '../../../ui/Components.js';
import type { LayoutControls, TableLayout } from '../../../ui/TableLayout.js';
import { BettingLayout } from './layouts/BettingLayout.js';
import { TableGeometry, sameControlLayout } from './layouts/TableGeometry.js';
import { effectiveDeskId, selectedSolidFelt, type TableUiConfig } from '../../../ui/TableUiConfig.js';
import { defaultTableUi } from './layouts/DefaultTableUi.js';
import { SeatView, type SeatComponent } from './components/SeatView/SeatView.js';
import { PublicCardsView } from './components/PublicCardsView/PublicCardsView.js';
import { PotView } from './components/PotView/PotView.js';
import { PotCollection } from './components/PotView/PotCollection.js';
import { NavigationView } from './components/NavigationView/NavigationView.js';
import { SettlementWatchView } from './components/SettlementWatchView/SettlementWatchView.js';
import { HandVisibilityView } from './components/HandVisibilityView/HandVisibilityView.js';
import { CardSqueezeView } from './components/CardSqueezeView/CardSqueezeView.js';
import { TableMenuView } from './components/TableMenuView/TableMenuView.js';
import { TableToastView } from './components/TableToastView/TableToastView.js';
import { RoomInfoView } from './components/RoomInfoView/RoomInfoView.js';
import { entryButtonsLayout } from './layouts/entry-buttons-layout.js';
import { TableConfirmDialog } from './components/TableConfirmDialog/TableConfirmDialog.js';
import { ActionControls } from './action-controls.js';
import { SpriteAtlas } from './SpriteAtlas.js';
import { element, place } from './dom.js';
import { resources } from './resources.js';
import type { TableComponents } from '../../../ui/TableComponents.js';
import './table.css';
import './settings.css';
import './dialog-glass.css';
import './appearance/appearance.css';
import './appearance/betting-layout.css';
import './layouts/desktop.css';
export { prepare } from './resources.js';
export class TableView {
  private detachDiagnostics?: () => void;
  private probe?: CrashProbe;
  private fallbackHealth?: TableHealth;
  private readProbe(p: CrashProbe, flush: boolean) {
    let h = this.options.diagnostics?.latestHealth;
    if (!h) {
      if (!this.fallbackHealth) {
        this.fallbackHealth = new TableHealth();
        this.fallbackHealth.start(this.root, '');
      }
      h = this.fallbackHealth.sample(Date.now(), performance.now());
    }
    const s = flush ? spineStats(this.root) : undefined;
    if (flush) {
      const records = this.options.records, data = records?.data;
      const breakdown = imageBreakdown(this.root);
      breakdown.cards += this.options.ui?.faceImageStats?.()?.bytes ?? 0;
      sendProbe('cr.assets', kb(breakdown.desk), kb(breakdown.cards), kb(breakdown.other), kb(breakdown.avatar),
        this.roundMotion?.activeCount ?? 0, this.root.getElementsByTagName('*').length);
      const rounds = data?.report;
      sendProbe('cr.images', h.images ?? 0, kb(h.decodedImageBytesEstimate ?? 0), h.cachedImages ?? 0,
        kb(h.cachedImageBytesEstimate ?? 0), kb(h.cachedSpineImageBytesEstimate ?? 0), h.canvases ?? 0,
        p.loads, p.hits, p.drops, Number(h.resourceScanTruncated));
      sendProbe('cr.cache', data?.chat?.messages.length ?? 0, data?.replay?.diagnosticHands ?? 0,
        records?.diagnosticProfiles ?? 0, rounds?.squidRoundMode === 'squid' ? rounds.squidRounds.size : 0,
        rounds?.squidRoundMode === 'mush' ? rounds.squidRounds.size : 0, this.sound.cachedCount,
        kb(this.sound.decodedBytes), this.sound.activeCount, this.roundMotion?.scheduledCount ?? 0, Number(!!records));
      const audio = records?.media?.diagnosticAudio?.();
      if (audio) sendProbe('cr.audio', ...audio);
    }
    p.sample(kb(h.decodedImageBytesEstimate ?? 0), kb(h.canvasBackingBytesEstimate ?? 0), flush,
      s?.contexts ?? 0, s?.textures ?? 0, kb(s?.bytes ?? 0), s?.active ?? 0);
  }
  readonly root = element('section', 'mx-table');
  private readonly reducedRendering = usesReducedTableRendering(this.root.ownerDocument);
  private frame = element('div', 'mx-table-frame');
  readonly below = element('div', 'mx-effects mx-effects-below');
  readonly above = element('div', 'mx-effects mx-effects-above');
  private effects?: SpineEffects;
  private opening?: OpeningSpineEffect;
  readonly data = new TableData();
  private presenter = new TablePresenter(this.data);
  private bindings = new BindingScope(this);
  private viewport = element('div', 'mx-viewport');
  private stage = element('div', 'mx-stage');
  private seats = element('div', 'mx-seats');
  private bets = element('div', 'mx-bets');
  private readonly collection = new PotCollection(this.reducedRendering);
  private actionBubbles=element('div','mx-action-bubbles');
  private roomInfo = new RoomInfoView();
  private info = this.roomInfo.root;
  private roomSettings?:GameplayTableSettingView;
  private roomSettingsDialog?:RecordDialogView;
  private previousTable?: TableSnapshot;
  private seatViews = new Map<number, SeatComponent>();
  private remarkNames = new Map<number,string>();
  private allInTest?: AllInTestView;
  private mttReport?: MttReportView;
  private report?: ReportView;
  private history?: HistoryView;
  private recordGestures?: TableRecordGestures;
  private gameRules = new GameRulesView();
  private insuranceRules: InsuranceRulesView;
  private playerInfo: PlayerInfoView;
  private emoji?: EmojiView;
  private seatEmoji?: SeatEmojiView;
  private layout: TableLayout;
  private layoutStyles = new Set<string>();
  private controlStyles = new Set<string>();
  private readonly geometry = new TableGeometry();
  private controlLayout?: LayoutControls;
  private controlRoot?: HTMLElement;
  private deskBackground = new DeskBackgroundView(() => this.layout.unit);
  private bringOut: BringOutView;
  requestSeat(seat:number):void {void this.buyIn.open(seat);}
  private buyIn: BuyInController;
  private buyInView: BuyInView;
  private showBB = false;
  private settings: Settings;
  private appearanceObserver?: MutationObserver;
  private personalSettings: PersonalSettingsView;
  private settingsOff: (() => void)[] = [];
  private appearanceGeneration = 0;
  private refreshAppearance:()=>Promise<void>=async()=>{};
  private get tableAppearance() { return renderedTableAppearance(this.root,this.settings); }
  private menu: TableMenuView;
  private toast = new TableToastView();
  private confirmDialog = new TableConfirmDialog();
  private secondPcs?: AgreeSecondPcsView;
  private insurance?: InsuranceView;
  private squid?:SquidView;
  private jackpot?:JackpotView;
  private mtt?:MttTableStateView;
  private chat?:TableChatView;
  private tableTools?:TableToolsView;
  private mushroomBoom?:MushroomBoomView;
  private readonly sound: TableSound;
  private readonly roundMotion?: RoundMotion;
  private soundControl: SoundControlView;
  private board: ReturnType<NonNullable<TableComponents['publicCards']>>;
  private secondBoard = new PublicCardsView(this.data.secondPublicCards);
  private pot: ReturnType<NonNullable<TableComponents['pot']>>;
  private controls: ReturnType<NonNullable<TableComponents['actions']>>;
  private media?: TableMediaView;
  private navigation: ReturnType<NonNullable<TableComponents['navigation']>>;
  private settlementWatch: SettlementWatchView;
  private cardSqueeze: CardSqueezeView;
  private handVisibility=new HandVisibilityView(covered=>{
    if(covered&&this.cardSqueeze.reopen(this.data.info.snapshot)){
      this.handVisibility.setCovered(false);
      this.coverHand(false);
      return;
    }
    this.coverHand(covered);
  });
  private resize: ResizeObserver;
  private entryFrame=0;
  private appliedDesk = 0;
  private appliedDeskImage?: string;
  private sampleResources(reason: number) {
    try {
      this.sound.sampleDiagnostics();
      const images = imageStats(), spine = spineStats(this.root);
      const faces = this.options.ui?.faceImageStats?.();
      if (faces) { images.count += faces.count; images.bytes += faces.bytes; }
      const tracks = this.options.records?.media?.diagnosticTrackCounts ?? [0, 0, 0];
      tableDiagnostic('dx.resources', reason, images.count, Math.round(images.bytes / 1024),
        atlasCache.count, Math.round(atlasCache.bytes / 1024), spine.textures, Math.round(spine.bytes / 1024),
        this.sound.cachedCount, Math.round(this.sound.decodedBytes / 1024), spine.contexts);
      tableDiagnostic('dx.scene', reason, spine.active, this.root.getElementsByTagName('*').length,
        this.root.querySelectorAll('.mx-round-flight,.mx-collecting-chip').length, ...tracks,
        this.roundMotion?.activeCount ?? 0, this.roundMotion?.scheduledCount ?? 0, this.sound.activeCount);
    } catch { /* Ignore unavailable metrics during teardown. */ }
  }
  private panelObserver?: MutationObserver;
  private previousMode = -1;
  private readonly sampleTable = (event?: Event) => {
    if (!this.root.isConnected) return;
    const detail = (event as CustomEvent | undefined)?.detail;
    if (detail?.full !== false) this.sampleResources(detail?.reason === 2 ? 2 : event ? 1 : 0);
    this.sampleState();
  };
  private sampleState(): void {
    try {
      const appearance = this.tableAppearance;
      const media = this.options.records?.media;
      const data = this.options.records?.data;
      const room = data?.record;
      if (room) {
        const sub = room.subConfigsList ?? [];
        const flags = Number(room.squidBase > 0 || sub.some(v => v.squidBase > 0))
          | (Number(room.mushroomBase > 0 || room.mushroomMode > 0) << 1)
          | (Number(room.criticalHit > 0 || sub.some(v => v.criticalHit > 0)) << 2)
          | (Number(!!data.mtt) << 3);
        if (this.previousMode !== flags) {
          this.previousMode = flags;
          tableDiagnostic('dx.mode', flags);
        }
      }
      tableDiagnostic('dx.sample',
        ['original', 'classic', 'balanced', 'oval'].indexOf(appearance.layout) + 1,
        effectiveDeskId(appearance, this.settings.deskType, this.options.ui?.staticDesks),
        Number(this.reducedRendering), Number(!!media?.config.isInVideoRoom),
        Number(!!media?.joined), Number(!!media?.microphoneActive),
        this.roundMotion?.activeCount ?? 0, this.roundMotion?.scheduledCount ?? 0,
        this.sound.activeCount, this.sound.cachedCount);
    } catch { /* Media may be tearing down. */ }
  }
  private entryObserver=new ResizeObserver(()=>this.queueEntryButtons());
  private onVisible = () => {
    if (!document.hidden) this.relayout();
    else { this.opening?.cancelObscuredSquid(); this.roundMotion?.cancel(3); this.clearPotCollection(); }
  };
  constructor(
    command: (action: Action, amount?: number) => Promise<void>,
    leave: () => void,
    navigate?: (action: 'report' | 'replay' | 'emoji' | 'effect' | 'voice' | 'camera') => void,
    private options: { diagnostics?: TableDiagnostics; ui?: TableUiConfig; preferences?: Settings; specialOperations?: SpecialOperations; emojis?: RoomEmojis; records?: RoomRecords; testControls?: HTMLElement; layout?: 'portrait' | 'auto'; components?: TableComponents; seating?: SeatingActions } = {},
  ) {
    this.settings=options.preferences??defaultSettings;
    this.sound = new TableSound(options.ui?.tableSounds, options.ui?.synchronizedRoundMotion,
      options.ui?.chipArt ? () => this.tableAppearance.chipStyle === 'classic' : undefined);
    if (options.ui?.synchronizedRoundMotion) {
      this.root.classList.add('mx-round-motion');
      this.roundMotion = new RoundMotion(this.stage, this.sound, this.collection, (amount, bigBlind) =>
        this.tableAppearance.chipStyle === 'classic' ? undefined : options.ui?.chipArt?.(amount, bigBlind, 'bet'));
    }
    if (this.reducedRendering) this.root.dataset.reducedRendering = 'true';
    else this.effects = new SpineEffects(this.above, options.ui?.effects?.seats);
    const clips = options.ui?.effects?.opening;
    if (clips && (!this.reducedRendering || clips.squid.lightweight || clips.critical.lightweight)) {
      this.opening = new OpeningSpineEffect(this.above, clips, this.reducedRendering, () =>
        this.report?.root.hidden === false || this.history?.root.hidden === false ||
        this.playerInfo?.root.hidden === false || this.report?.profileRoot.hidden === false);
    }
    if (options.ui?.chipArt) this.root.dataset.chipStyle = this.settings.appearance.chipStyle;
    this.layout=(options.ui??defaultTableUi).createLayout(this.tableAppearance.layout);
    this.showBB=this.settings.showBB;
    bindTableAppearance(this.root,this.settings);
    this.root.style.setProperty('--mx-accent',getBrand(this.settings.brandID).accent);
    this.personalSettings=new PersonalSettingsView(this.settings, options.ui);
    const repaint=(root:HTMLElement)=>{
      const paint=(card:HTMLElement)=>CardView.paint(card,Number(card.dataset.cardValue),card.dataset.smallBack==='true');
      if(root.matches('.mx-card[data-card-value]'))paint(root);
      root.querySelectorAll<HTMLElement>('.mx-card[data-card-value]').forEach(paint);
    };
    this.appearanceObserver=new MutationObserver(records=>records.forEach(record=>record.addedNodes.forEach(node=>{if(node instanceof HTMLElement)repaint(node);})));
    this.appearanceObserver.observe(this.root,{subtree:true,childList:true});
    // New previews start muted; an explicitly saved sound choice takes priority.
    if (import.meta.env.DEV && !this.settings.hasSavedSoundPreference) this.settings.soundOn = false;
    this.soundControl = new SoundControlView(this.sound,this.settings);
    // CC keeps the sound switch in personal settings, not as a table overlay.
    this.soundControl.root.hidden = true;
    const components = options.components ?? {};
    this.bringOut=new BringOutView(async amount=>{if(!options.seating?.storeChips)throw new Error('当前入口不支持带出');await options.seating.storeChips(amount);});
    this.buyIn = new BuyInController(options.seating); this.buyInView = new BuyInView(this.buyIn,options.records,this.confirmDialog);
    const roomSettings=this.roomSettings=new GameplayTableSettingView(this.buyIn.settings);
    const roomDialog=this.roomSettingsDialog=new RecordDialogView(()=>i18nMgr.Get('UITableSetting_title'),()=>{roomSettings.show(null);roomDialog.show(false);});
    roomDialog.root.classList.add('mx-room-details');roomDialog.footer.hidden=true;roomDialog.body.append(roomSettings.root);
    this.info.type='button';this.info.onclick=()=>{roomSettings.show('rules');roomDialog.show(true);};
    this.root.append(roomDialog.root);

    this.playerInfo = new PlayerInfoView(options.records, options.emojis, (userRID, remark, nickname) => {
      if (remark) this.remarkNames.set(userRID, remark); else this.remarkNames.delete(userRID);
      for (const seat of this.seatViews.values()) {
        const data = this.data.seats.get(Number(seat.root.dataset.seat));
        const state = data.state;
        if (state.player?.userRid === userRID && !state.mine) data.state = {...state, player: {...state.player, name: remark || nickname}};
      }
    }, this.confirmDialog, options.ui?.profilePropIcons, options.ui?.profileProps);
    this.seats.onclick = event => {
      const returnButton=(event.target as HTMLElement).closest<HTMLElement>('.mx-return-game');
      if(returnButton){
        if(options.records?.data.mtt){void options.records.mttAutoOp?.(false).catch(e=>this.toast.show(e));return;}
        const state=this.data.info.snapshot,p=state?.players.find(v=>v.seat===state.mySeat);
        if(p){
          if(p.chips>0&&p.keepSeatReason!==3)void options.seating?.keepSeat?.(false).catch(error=>this.toast.show(error));
          else void this.buyIn.open(0);
        }
        return;
      }
      const card=(event.target as HTMLElement).closest<HTMLElement>('.mx-seat-mine .mx-card-slot');
      if(card){
        if(card.closest('.mx-seat-hand-covered'))return;
        const index=Number(card.dataset.cardIndex);
        if(Number.isInteger(index))void options.seating?.showdown?.(index).catch(error=>this.toast.show(error));
        return;
      }
      const avatar = (event.target as HTMLElement).closest<HTMLElement>('.mx-avatar-hit');
      if (avatar) {
        if (this.probe) sendProbe('cr.avatar', 1);
        const seatID = Number(avatar.closest<HTMLElement>('.mx-seat')?.dataset.seat);
        const player = this.data.info.snapshot?.players.find(item => item.seat === seatID);
        if (player) void this.playerInfo.open(player);
        return;
      }
      const seat = (event.target as HTMLElement).closest<HTMLElement>('.mx-empty-seat');
      if(seat&&options.records?.data.mtt){if(options.records.data.mtt.observer)options.records.mttRegistration?.();return;}
      if(seat && !this.data.info.snapshot?.matchID && !this.data.info.snapshot?.mySeat) void this.buyIn.open(Number(seat.dataset.seat));
    };
    this.seats.onkeydown = event => { if(event.key==='Enter'||event.key===' ') { const seat=(event.target as HTMLElement).closest<HTMLElement>('.mx-empty-seat'); if(seat){event.preventDefault();seat.click();} } };
    this.board =
      components.publicCards?.(this.data.publicCards) ?? new PublicCardsView(this.data.publicCards);
    this.pot = components.pot?.(this.data.pot) ?? new PotView(this.data.pot, options.ui?.chipArt);
    if (options.ui?.chipArt && this.pot instanceof PotView) this.pot.setClassicChips(this.settings.appearance.chipStyle === 'classic');
    this.controls = components.actions?.(command) ?? new ActionControls(command, SpriteAtlas.paint, this.confirmDialog,
      options.seating?.addTime, this.settings, () => this.sound.cue('sliderTick'), options.ui?.sliderAllInLabel);
    this.settlementWatch=new SettlementWatchView(kind=>options.seating?.watchSettlement?.(kind)??Promise.reject(new Error('当前入口不支持看牌')),
      error=>this.toast.show(error));
    this.cardSqueeze=new CardSqueezeView(this.settings,{
      handCardBounds:()=>{
        const mine=this.data.info.snapshot?.mySeat;
        const seat=mine?this.seatViews.get(mine):undefined;
        return Array.from(seat?.root.querySelectorAll('.mx-hole-cards .mx-card-slot > .mx-card')??[],
          card=>card.getBoundingClientRect());
      },
      onStateChange:(mode,fliesToSeat)=>{
        if(fliesToSeat)this.root.dataset.squeezeFlight='true';
        else delete this.root.dataset.squeezeFlight;
        if(mode==='idle'){
          delete this.root.dataset.squeeze;
          this.queueEntryButtons();
        }else{
          this.root.dataset.squeeze=mode;
          if(mode==='active')this.controls.cancelDrag?.();
        }
      },
    });
    const ruleData = (options.records ?? options.specialOperations)?.data;
    this.insuranceRules = new InsuranceRulesView(ruleData);
    if (options.records) {
      this.mttReport = new MttReportView(options.records);
      this.report = new ReportView(new ReportController(options.records), () => this.showBB);
      this.history = new HistoryView(new HistoryController(options.records), () => this.showBB);
    }
    if (options.emojis) {
      this.emoji = new EmojiView(new EmojiController(options.emojis, options.ui?.effects?.groups[0]?.id), options.ui?.effects);
      this.seatEmoji = new SeatEmojiView(options.emojis, new TableEffectAnchors(this.root,id=>options.emojis!.seatForUser(id)).avatar, this.sound, options.ui?.effects);
    }
    const onNavigate = (action: 'report' | 'replay' | 'emoji' | 'effect' | 'voice' | 'camera') => {
      if(action==='report'&&options.records?.data.mtt){this.emoji?.controller.close();this.history?.controller.close();this.mttReport?.open();return;}
      if (action === 'report' && this.report) { this.emoji?.controller.close(); this.history?.controller.close(); this.report.open(); }
      else if (action === 'replay' && this.history) { this.emoji?.controller.close(); this.report?.controller.close(); this.history.open(); }
      else if (action === 'emoji' && this.emoji) {
        this.report?.controller.close(); this.history?.controller.close();
        if (!this.emoji.open()) this.toast.show(i18nMgr.Get('adaptation10016', [], '请先坐下'));
      } else if((action==='camera'||action==='voice'||action==='effect')&&options.records?.media)void options.records.media.toggle(action).catch(error=>this.toast.show(error));
      else navigate?.(action);
    };
    this.navigation = components.navigation?.(onNavigate) ?? new NavigationView(onNavigate);
    const syncMediaPreferences=()=>{
      const media=options.records?.media;
      if(!media)return;
      void media.setOneKeyMute(this.settings.oneKeyMute).catch(error=>this.toast.show(error));
      void media.setOneKeyPowerSaving(this.settings.oneKeyPowerSaving).catch(error=>this.toast.show(error));
    };
    if(options.records?.media){syncMediaPreferences();this.media=new TableMediaView(options.records.media,this.root,error=>this.toast.show(error));this.frame.append(this.media.root);}
    const catalog = options.ui?.staticDesks;
    const currentDeskId = () => effectiveDeskId(this.tableAppearance, this.settings.deskType, catalog);
    const initialFelt = selectedSolidFelt(this.tableAppearance, catalog, this.settings.deskType);
    let skinDesk = initialFelt ? undefined : catalog?.image(currentDeskId());
    if (initialFelt) {
      this.root.dataset.felt = 'solid';
      this.root.style.backgroundColor = this.tableAppearance.feltColor;
      catalog?.applyPotTint?.(this.root.style, this.tableAppearance.feltColor);
      if (catalog?.feltSurface) this.root.style.setProperty('--mx-felt-surface', catalog.feltSurface(this.tableAppearance));
      this.root.style.setProperty('--mx-felt-image', `url("${initialFelt}")`);
    }
    this.root.style.backgroundImage = initialFelt ? 'none' : `url("${skinDesk ?? resources.desk}")`;
    const requestLeave = () => {
      const data = (options.records ?? options.specialOperations)?.data;
      const prompt = options.records?.leavePrompt?.() ?? roomLeavePrompt(data);
      requestRoomLeave(options.records, prompt, (onCommit, onCancel) => {
        const room = data?.record;
        const callTime = prompt === LeavePrompt.CallTime;
        const standard = prompt === LeavePrompt.Hand || prompt === LeavePrompt.BloodyEmpty || callTime;
        this.confirmDialog.open({
          owner: callTime ? 'calltime-leave' : 'room-leave',
          message: () => {
            if (callTime && room) return StringHelper.Format(i18nMgr.Get('UICallTimeQuitRoom'),
              [room.calltimeWinLine, room.calltimeLimit, room.calltimeWinLine]);
            if (prompt === LeavePrompt.Hand) return CPErrorCode.LanguageDescription(20003);
            if (prompt === LeavePrompt.ClassicEmpty) return i18nMgr.Get('UISquid_Tips4');
            if (prompt === LeavePrompt.BloodyEmpty) return i18nMgr.Get('UISquid_Tips3');
            return i18nMgr.Get('UIDelayLeaveTips');
          },
          cancel: () => standard ? CPErrorCode.LanguageDescription(10013) : i18nMgr.Get('UIPause_sdXLZk7S'),
          commit: () => callTime ? i18nMgr.Get('UITexas_LeaveTheTable')
            : standard ? CPErrorCode.LanguageDescription(10012) : i18nMgr.Get('UILeave'),
          onCommit, onCancel, onDismiss: onCancel,
        });
      }, leave, error => this.toast.show(error));
    };
    let disbanding=false;
    this.menu = new TableMenuView(requestLeave, () => {
        this.settings.setShowBBToStorage(!this.settings.showBB);
        this.showBB = this.settings.showBB;
        const snapshot = this.data.info.snapshot;
        if (snapshot) this.presenter.present({ ...snapshot, showBB: this.showBB, presentation: 'sync' });
        return this.showBB;
      }, options.seating ? async () => { if(this.squid)this.squid.standup();else await options.seating!.standup(); } : undefined, {
        settings:()=>this.personalSettings.open(),
        rules: insurance => {
          if (insurance) this.insuranceRules.open();
          else {
            const state = this.data.info.snapshot;
            this.gameRules.open({
              gameType: state?.gameType,
              pokerType: state?.pokerType,
              criticalHit: !!ruleData?.snapshot?.roomInfo?.criticalHit,
            });
          }
        },
        bringIn:()=>this.buyIn.open(0),
        bringOut:()=>{const state=this.data.info.snapshot;if(state)this.bringOut.open(state);},
        keepSeat:async keep=>{if(options.records?.data.mtt){await options.records.mttAutoOp?.(true);return;}if(!options.seating?.keepSeat)throw new Error('当前入口不支持留座');await options.seating.keepSeat(keep);},
        disbandRoom:options.records?.disbandRoom?()=>this.confirmDialog.open({
          owner:'admin-disband',message:()=>i18nMgr.Get('UITexasRoomManagerOpTips2'),
          cancel:()=>CPErrorCode.LanguageDescription(10013),commit:()=>i18nMgr.Get('UI_Recharge_confirm'),onCancel:()=>{},
          onCommit:()=>{
            if(disbanding)return;disbanding=true;
            void options.records!.disbandRoom!().then(()=>{
              if(this.root.isConnected)this.toast.show(i18nMgr.Get('UITexasRoomManagerOpTips3'));
            }).catch(error=>{if(this.root.isConnected)this.toast.show(error);}).finally(()=>{disbanding=false;});
          },
        }):undefined,
      }, error=>this.toast.show(error));
    this.settingsOff.push(this.settings.on(Settings.SHOW_BB,()=>{
      this.showBB=this.settings.showBB;const snapshot=this.data.info.snapshot;
      if(snapshot)this.presenter.present({...snapshot,showBB:this.showBB,presentation:'sync'});
    }));
    const appearance=this.refreshAppearance=async()=>{
      const generation=++this.appearanceGeneration;
      try {
        const appearance=this.tableAppearance;
        const selectedFelt = selectedSolidFelt(appearance, catalog, this.settings.deskType);
        const solid = currentDeskId() === 0;
        const felt = selectedFelt ?? classicFelt;
        const deskId = currentDeskId();
        skinDesk = solid ? undefined : catalog?.image(deskId);
        const [url]=await Promise.all([AppearanceResources.desk(deskId, solid ? felt : skinDesk),AppearanceResources.cards(this.settings.tableCardType, options.ui?.retainFaceImages),appearance.cardBack==='original'?Promise.resolve():imageReady(cardBacks[appearance.cardBack]!)]);
        if(generation!==this.appearanceGeneration)return;
        if (skinDesk) this.root.dataset.skinDesk = String(deskId);
        else delete this.root.dataset.skinDesk;
        this.appliedDesk = skinDesk ? deskId : 0;
        this.appliedDeskImage = skinDesk;
        this.queueEntryButtons();
        this.root.dataset.felt=solid?'solid':'legacy';
        this.root.style.backgroundColor=solid?appearance.feltColor:'';
        if (solid && catalog?.feltSurface) this.root.style.setProperty('--mx-felt-surface', catalog.feltSurface(appearance));
        if (solid) catalog?.applyPotTint?.(this.root.style, appearance.feltColor);
        else this.root.style.removeProperty('--mx-felt-surface');
        this.root.style.backgroundImage=solid?'none':`url("${url}")`;
        this.root.style.setProperty('--mx-felt-image',`url("${url}")`);
        if (!catalog && !this.reducedRendering) void this.deskBackground.show(solid ? 0 : deskId, url);
        this.root.querySelectorAll<HTMLElement>('.mx-card[data-card-value]').forEach(card=>CardView.paint(card,Number(card.dataset.cardValue),card.dataset.smallBack==='true'));
        this.cardSqueeze.refreshAppearance();
      }catch(error){if(generation===this.appearanceGeneration)this.toast.show(error);}
    };
    this.settingsOff.push(this.settings.on(Settings.DESK_TYPE_CHANGE,()=>void appearance()),this.settings.on(Settings.POKER_CARD_TYPE_CHANGE,()=>void appearance()));
    const applyLayout=()=>{
      const a=this.tableAppearance;
      if (options.ui?.chipArt && this.root.dataset.chipStyle !== a.chipStyle) {
        this.root.dataset.chipStyle = a.chipStyle;
        const classic = a.chipStyle === 'classic';
        for (const seat of this.seatViews.values()) {
          if (seat instanceof SeatView) seat.setChipArt(classic ? undefined : options.ui.chipArt);
        }
        if (this.pot instanceof PotView) this.pot.setClassicChips(classic);
      }
      this.layout=(options.ui??defaultTableUi).createLayout(a.layout);
      this.root.dataset.tableLayout=this.layout.id;
      this.root.style.setProperty('--mx-table-text-scale',String(a.tableTextSize/100));
      this.resizeTable();
      const state=this.data.info.snapshot;if(state)this.onTable(state);
    };
    this.settingsOff.push(
      this.settings.on(Settings.ONE_KEY_MUTE_CHANGE,syncMediaPreferences),
      this.settings.on(Settings.ONE_KEY_POWER_SAVING_CHANGE,syncMediaPreferences),
      this.settings.on(Settings.APPEARANCE_CHANGE,()=>{
      applyLayout();void appearance();
      if (this.root.isConnected) this.sampleState();
    }),this.settings.on(Settings.ACCOUNT_CHANGE,()=>{this.personalSettings.close();syncMediaPreferences();applyLayout();void appearance();}));
    this.root.dataset.tableLayout=this.layout.id;
    this.root.style.setProperty('--mx-table-text-scale',String(this.tableAppearance.tableTextSize/100));
    void appearance();
    this.stage.append(
      this.below,
      this.seats,
      this.pot.total,
      this.pot.pool,
      this.info,
      this.board.root,
      this.secondBoard.root,
      this.bets,
      this.above,
      this.menu.root,
    );
    this.viewport.append(this.stage);
    this.frame.append(this.viewport, this.controls.root, this.actionBubbles, this.settlementWatch.root, this.handVisibility.root, this.cardSqueeze.root, this.navigation.root, this.soundControl.root);
    this.root.append(this.deskBackground.root, this.frame, this.menu.overlay, this.toast.root, this.buyInView.root, this.personalSettings.root, this.bringOut.root, this.sound.root);
    if (this.mttReport) this.root.append(this.mttReport.dialog.root);
    if (this.report && this.history) this.root.append(this.report.root, this.history.root);
    this.root.append(this.gameRules.root, this.insuranceRules.root);
    if (this.emoji && this.seatEmoji) this.root.append(this.emoji.root, this.seatEmoji.root);
    this.root.append(this.playerInfo.root);
    this.root.append(this.confirmDialog.root);
    if(options.records){this.tableTools=new TableToolsView(options.records,()=>void this.buyIn.open(0));this.frame.append(this.tableTools.root);}
    const specialOperations = options.specialOperations ?? options.records;
    if (specialOperations && options.seating) {
      this.secondPcs = new AgreeSecondPcsView(specialOperations, options.seating, error => this.toast.show(error));
      this.insurance = new InsuranceView(specialOperations, options.seating, error => this.toast.show(error));
      this.squid=new SquidView(specialOperations,options.seating,this.confirmDialog,error=>this.toast.show(error),this.opening?.forKind('squid'),options.ui?.guideArt,()=>this.queueEntryButtons());
      this.stage.append(this.squid.root);
      this.jackpot=new JackpotView(specialOperations.data,()=>options.records?.openJackpot?.(),()=>queueMicrotask(()=>{if(this.root.isConnected)this.resizeTable();}),message=>this.toast.show(message));
      this.stage.append(this.jackpot.root);
      if (options.records) {
        const chat = this.chat = new TableChatView(options.records,e=>this.toast.show(e),options.ui?.effects);
        if (options.ui?.chatOverlaySetting) {
          const syncOverlay = () => chat.danmu.setEnabled(this.settings.chatOverlayEnabled);
          syncOverlay();
          this.settingsOff.push(this.settings.on(Settings.CHAT_OVERLAY_CHANGE, syncOverlay));
        }
        this.frame.append(chat.button,chat.support,chat.danmu.root);
        this.root.append(chat.dialog.root);
      }
      if(options.records?.data.mtt){this.mtt=new MttTableStateView(options.records,e=>this.toast.show(e),()=>this.refreshRoomInfo());this.stage.append(this.mtt.root);}
      this.mushroomBoom=new MushroomBoomView(specialOperations.data,this.stage,this.opening?.forKind('critical'),options.ui?.guideArt);
      this.root.append(this.mushroomBoom.guide.surface.root);
      // Match the lower settlement layer so the shared mask stays on the upper dialog.
      this.root.prepend(this.squid.result.root);
      this.root.append(this.secondPcs.root, this.insurance.root,this.squid.intro.root);
    }
    if (import.meta.env.DEV && options.testControls && this.effects) {
      this.allInTest = new AllInTestView(this.effects, this.seatViews);
      options.testControls.append(this.allInTest.root);
    }
    if (this.history && this.report && this.mttReport) {
      this.recordGestures = new TableRecordGestures(this.root,
        { dialog: this.history.dialog, open: () => onNavigate('replay') },
        () => ({ dialog: options.records?.data.mtt ? this.mttReport!.dialog : this.report!.dialog, open: () => onNavigate('report') }));
    }
    this.bindings.bind({ table: this.data.info });
    this.resize = new ResizeObserver(() => {
      if (currentDeskId() && catalog?.image(currentDeskId()) !== skinDesk) {
        void appearance();
      }
      this.relayout();
    });
    this.resize.observe(this.root);
    this.resize.observe(this.frame);
    this.resize.observe(this.viewport);
    try { this.detachDiagnostics=options.diagnostics?.attach(this.root,()=>({
      layout:this.layout.id,orientation:this.root.dataset.orientation,deskType:this.settings.deskType,
      animatedDesk:this.tableAppearance.style!=='solid'&&DeskBackgroundView.animated(this.settings.deskType),
      standalone:isIOSStandalone(window),scaling:this.stage.style.zoom?'zoom':this.stage.style.transform.startsWith('scale(')?'transform':'uninitialized',reducedRendering:this.reducedRendering,
    })); } catch { /* Monitoring must never prevent entry. */ }
    this.entryObserver.observe(this.info);
    document.addEventListener('visibilitychange', this.onVisible);
    window.addEventListener('resize', this.onVisible);
    window.addEventListener('pageshow', this.onVisible);
    window.addEventListener('h5:viewport-stable', this.onVisible);
    window.addEventListener('h5:table-sample', this.sampleTable);
    this.probe = connectProbe((p, flush) => this.readProbe(p, flush));
    // Observe visibility only on known dialog roots. Never scan table content or read text.
    const panels = [this.report?.root, this.history?.root, this.playerInfo.root, this.report?.profileRoot,
      this.chat?.dialog.root, this.personalSettings.root, this.buyInView.root, this.squid?.result.root,
      this.squid?.intro.root, this.insurance?.root, this.secondPcs?.root, this.confirmDialog.root,
      this.mttReport?.dialog.root, roomDialog.root, this.emoji?.root, this.bringOut.root];
    let previous = 0;
    const changed = () => {
      let mask = 0;
      panels.forEach((root, i) => { if (root && !root.hidden) mask |= 1 << i; });
      if (this.menu.overlay.getAttribute('aria-hidden') === 'false') mask |= 1 << 16;
      if (mask !== previous) {
        previous = mask;
        this.opening?.cancelObscuredSquid();
        tableDiagnostic('dx.panels', mask);
      }
    };
    this.panelObserver = new MutationObserver(changed);
    for (const root of panels) if (root) this.panelObserver.observe(root, { attributeFilter: ['hidden'] });
    this.panelObserver.observe(this.menu.overlay, { attributeFilter: ['aria-hidden'] });
    changed();
  }
  render(state: TableSnapshot): void {
    if (this.data.info.snapshot === state) return;
    const diagnostic=this.options.diagnostics,started=diagnostic?performance.now():0;
    diagnostic?.update({roomID:state.roomID,matchID:state.matchID,handNum:state.handNum,mySeat:state.mySeat,actingSeat:state.actingSeat,gameType:state.gameType??0});
    try {
      const old = this.previousTable;
      this.presenter.present({ ...state, players: state.players.map(player => player.userRid && this.remarkNames.has(player.userRid) && player.seat !== state.mySeat ? {...player, name: this.remarkNames.get(player.userRid)!} : player), showBB: this.showBB });
      this.roundMotion?.render(old, state, [this.board.root, this.secondBoard.root], this.pot.total);
      tableRendered();
      inputRendered();
      if (!old) this.sampleTable();
    } finally { diagnostic?.measure('render',performance.now()-started); }
  }
  @bindEvent(TableInfoData.CHANGE, 'table')
  private onTable(state: TableSnapshot | null): void {
    if (!state) { this.queueEntryButtons(); return; }
    this.roundMotion?.prepare(this.previousTable, state, this.pot.total);
    this.updatePotCollection(state);
    if (this.playerInfo.currentSeat && !state.players.some(player => player.seat === this.playerInfo.currentSeat && player.userRid === this.playerInfo.currentUserRID)) this.playerInfo.close();
    // Host geometry has its own ResizeObserver/viewport/settings listeners.
    // Betting packets do not resize every dialog and remeasure the whole table.
    if (!this.previousTable || !!state.mySeat !== !!this.previousTable.mySeat || !!state.secondCommunity?.length !== !!this.previousTable.secondCommunity?.length) this.resizeTable();
    const positionMode = SeatPositionMotion.mode(this.previousTable, state);
    this.previousTable = state;
    for (const [id, view] of this.seatViews)
      if (id > state.seatCount) {
        view.destroy();
        this.seatViews.delete(id);
      }
    for (let id = 1; id <= state.seatCount; id++)
      if (!this.seatViews.has(id)) {
        const data = this.data.seats.get(id),
          delta = (group: HTMLElement) => this.deltaToOrigin(group);
        const art = this.tableAppearance.chipStyle === 'classic' ? undefined : this.options.ui?.chipArt;
        const view = this.options.components?.seat?.(data, delta) ?? new SeatView(data, delta, this.effects, art, this.options.ui?.avatarWinnerBadge, !this.reducedRendering);
        this.seatViews.set(id, view);
        this.seats.append(view.root);
      }
    this.placePlayersAndControls(state, positionMode);
    this.sound.present(state);
    this.navigation.render?.(state);
    this.media?.render();
    this.controls.render(state);
    this.centerOwnRingBet(state);
    this.settlementWatch.render(state);
    this.coverHand(this.handVisibility.render(state));
    this.cardSqueeze.sync(state);
    this.menu.render(state);
    this.chat?.syncPermissions();
    this.tableTools?.render(state);
    this.allInTest?.update(state);
    this.queueEntryButtons();
  }
  private updatePotCollection(state: TableSnapshot): void {
    const previous = this.previousTable;
    if (!previous || state.presentation === 'sync' || document.hidden || previous.roomID !== state.roomID
        || previous.matchID !== state.matchID || previous.handNum !== state.handNum) {
      this.clearPotCollection();
      return;
    }
    if (previous.handEnded || (!state.handEnded && state.community.length <= previous.community.length)
        || !previous.players.some(player => (player.roundBet ?? 0) > 0)) return;
    const deadline = this.roundMotion?.gather();
    if (!this.roundMotion) this.sound.playPotCollection();
    if (this.options.ui?.animatePotCollection) {
      const mainChip = this.pot.pool.querySelector<HTMLElement>('.mx-pool-main .mx-pot-chip');
      this.collection.play(this.stage, this.bets, mainChip?.getClientRects().length ? mainChip : this.pot.total, deadline);
    }
  }
  private clearPotCollection(): void {
    this.collection.cancel();
  }
  private relayout(): void {
    if (!this.resizeTable()) return;
    this.controls.cancelDrag?.();
    const state = this.data.info.snapshot;
    if (state) {
      this.placePlayersAndControls(state, 'static');
      this.centerOwnRingBet(state);
    }
  }
  private centerOwnRingBet(state: TableSnapshot): void {
    if (!state.mySeat || this.layout.landscape || !['balanced', 'oval'].includes(this.layout.id) ||
        !this.root.closest('[data-skin-family="fishbase"]')) return;
    const seat = this.seatViews.get(state.mySeat)?.root;
    const bet = seat?.querySelector<HTMLElement>('.mx-seat-bet');
    const quick = this.controls.root.querySelector('.mx-quick-bet:last-child .mx-quick-value');
    const call = this.controls.root.querySelector('.mx-operation-call:not([hidden]), .mx-operation-check:not([hidden])');
    if (!bet || !quick || !call || !seat) return;
    const upper = quick.getBoundingClientRect(), lower = call.getBoundingClientRect();
    const pill = bet.getBoundingClientRect();
    if (!upper.height || !lower.height || !pill.height || lower.top <= upper.bottom) return;
    const scale = this.layout.unit * Number(seat.dataset.scale);
    if (!(scale > 0)) return;
    // Seat placement restores the base coordinates each render. Measure the actual
    // controls so three/five shortcuts and the player's button size use the same rule.
    bet.style.top = (parseFloat(bet.style.top) + (upper.bottom + lower.top - pill.top - pill.bottom) / (2 * scale)) + 'px';
    bet.style.left = (parseFloat(bet.style.left) + (lower.left + lower.right - pill.left - pill.right) / (2 * scale)) + 'px';
  }
  private coverHand(covered:boolean):void {
    const mine=this.data.info.snapshot?.mySeat;
    for(const [id,seat] of this.seatViews)seat.setHandCovered?.(covered&&id===mine);
  }
  private placePlayersAndControls(state: TableSnapshot, positionMode: SeatPositionMode): void {
    const appearance = this.tableAppearance;
    this.layout.bettingLayout = appearance.bettingLayout;
    const mode = this.layout.landscape ? 'original' : appearance.bettingLayout;
    if (this.root.dataset.bettingLayout !== mode) this.root.dataset.bettingLayout = mode;
    // Custom layouts may depend on additional snapshot fields. Full sync and
    // seat rotations must still reconcile in-flight animations.
    const changed = !(this.layout instanceof BettingLayout) ||
      this.geometry.update(this.layout, state, appearance.publicCardSize, appearance.betButtonSize);
    const placeSeats = changed || positionMode !== 'update';
    if (placeSeats) {
      for (const [id, position] of this.layout.positions(state, appearance.publicCardSize / 100)) {
        const seat = this.seatViews.get(id);
        seat?.setActionLayer?.(this.layout.elevatedActionBubbles ? this.actionBubbles : null, this.layout.unit);
        seat?.setBetLayer?.(this.layout.elevatedBets ? this.bets : null);
        seat?.place(position, positionMode);
      }
    }
    this.refreshRoomInfo();
    const root = this.controls.root;
    if (!placeSeats && root === this.controlRoot) return;
    const controls = this.layout.controls(state, appearance.betButtonSize / 100);
    if (root === this.controlRoot && sameControlLayout(this.controlLayout, controls)) return;
    // Remove old orientation overrides before the component restores base sizes.
    this.applyLayoutStyles(root, {}, this.controlStyles);
    if(controls.scale!==undefined)this.controls.setScale?.(controls.scale);
    // Layout coordinates override the component's scaled default positions.
    this.applyLayoutStyles(root, controls.styles, this.controlStyles);
    this.controlLayout = controls;
    this.controlRoot = root;
  }
  private fitVisibleFrame(box: DOMRect): void {
    const host = window as Window & { __H5_KEYBOARD_OPEN__?: boolean; __H5_KEYBOARD_CLOSING__?: boolean };
    // H5 deliberately keeps its screen-height surface. Some iOS Home Screen
    // windows start below an opaque status bar, so only content must be shorter.
    if (!isIOSStandalone(window)) {
      this.frame.style.maxHeight = '';
      return;
    }
    // Keyboard geometry must not move seats or reset the navigation baseline.
    if (host.__H5_KEYBOARD_OPEN__ || host.__H5_KEYBOARD_CLOSING__) return;
    if (window.innerHeight > 0 && box.height > 0)
      this.frame.style.maxHeight = `${Math.max(0, window.innerHeight - box.top)}px`;
  }
  private resizeTable(): boolean {
    const box = this.root.getBoundingClientRect();
    this.fitVisibleFrame(box);
    const landscape = this.options.layout === 'auto' && box.width > this.frame.getBoundingClientRect().height;
    const orientation=landscape?'landscape':'portrait';
    const orientationChanged=this.root.dataset.orientation!==orientation;
    this.root.dataset.orientation=orientation;
    // Orientation styles must apply before measuring the safe content frame.
    const frameWidth = this.frame.clientWidth, frameHeight = this.frame.clientHeight;
    if (frameWidth <= 0 || frameHeight <= 0) return false;
    const surfaceWidth = this.root.clientWidth, surfaceHeight = this.root.clientHeight;
    const pcScale = landscape ? desktopScale(frameWidth, frameHeight) : 1;
    this.root.style.setProperty('--mx-pc-scale',String(pcScale));
    this.root.style.setProperty('--mx-table-text-scale',String(this.tableAppearance.tableTextSize/100));
    if(orientationChanged)void this.refreshAppearance();
    this.chat?.resize(surfaceWidth,surfaceHeight);
    this.root.style.setProperty('--mx-chat-unit',`${landscape?desktop.avatarSize/desktop.avatarDesignSize*pcScale:1/3}px`);
    this.personalSettings.onFrameResize(surfaceWidth,surfaceHeight);
    this.roomSettingsDialog?.onFrameResize(surfaceWidth,surfaceHeight);
    this.mttReport?.onFrameResize(surfaceWidth,surfaceHeight);
    this.report?.onFrameResize(surfaceWidth,surfaceHeight);
    this.history?.onFrameResize(surfaceWidth,surfaceHeight);
    this.playerInfo.onFrameResize(surfaceWidth,surfaceHeight);
    this.emoji?.onFrameResize(surfaceWidth,surfaceHeight);
    this.bringOut.onFrameResize(surfaceWidth,surfaceHeight);
    this.buyInView.onFrameResize(surfaceWidth,surfaceHeight);
    const viewportBox=this.viewport.getBoundingClientRect();
    const { width, height } = viewportBox;
    if (width <= 0 || height <= 0) return false;
    const navigationBox=this.navigation.root.getBoundingClientRect();
    // Read the visible menu edge; the design gap stays constant as the frame grows.
    const navigationGap=landscape?0:parseFloat(getComputedStyle(this.navigation.root).getPropertyValue('--mx-navigation-content-gap'))||0;
    const navigationTop=navigationBox.top-viewportBox.top-navigationGap;
    const contentBottom=!navigationBox.height?height:Math.min(landscape?height:frameHeight,navigationTop);
    const navigationInset=navigationBox.height ? frameHeight-navigationTop : 0;
    this.root.style.setProperty('--mx-navigation-inset',`${navigationInset}px`);
    this.geometry.invalidate();
    this.layout.resize(width, landscape ? height : frameHeight, landscape, contentBottom);
    this.root.style.setProperty('--mx-mic-reference-scale',String(Math.min(width/440,frameHeight/782)/this.layout.unit));
    const l = this.layout;
    l.bettingLayout=this.tableAppearance.bettingLayout;
    this.root.style.setProperty('--mx-stage-local-width', `${l.width}px`);
    this.root.style.setProperty('--mx-pc-stage-unit',String(l.unit));
    const fixedBoardSlots = l.id === 'classic' && !landscape;
    if (this.board instanceof PublicCardsView) this.board.setFixedSlots(fixedBoardSlots);
    // Only the first board has placeholder slots; the optional second run renders actual cards.
    this.secondBoard.setFixedSlots(false);
    this.root.style.setProperty('--mx-side-bubble-unit', `${landscape?desktop.avatarSize/desktop.avatarDesignSize*pcScale:l.id==='original'?1/3:1}px`);
    this.settlementWatch.resize(l.unit,landscape ? 0 : navigationInset);
    this.cardSqueeze.resize(frameWidth, frameHeight, landscape);
    this.menu.resize(l.unit, l.height, l.suggest, landscape);
    this.menu.root.style.setProperty('--mx-menu-scale',String(l.menuScale));
    this.squid?.resize(l.suggest);
    this.jackpot?.resize(l.width,l.height,l.suggest);
    this.mtt?.resize(l.width,l.height,l.suggest);
    queueMicrotask(()=>this.mushroomBoom?.mushroom.resize());
    this.toast.setScale(l.unit);
    // Layout zoom lets WebKit allocate composited surfaces at the displayed size.
    // A transform-only 1440px stage can retain full design-size, device-scale
    // backings for overlapping seats and feature layers on iOS.
    const layoutZoom = supportsStageZoom(this.root.ownerDocument);
    Object.assign(this.stage.style, {
      left: '0px',
      top: '0px',
      width: `${l.width}px`,
      height: `${l.height}px`,
      zoom: layoutZoom ? String(l.unit) : '',
      transform: layoutZoom ? 'none' : `scale(${l.unit})`,
    });
    const content=l.content({seated:!!this.data.info.snapshot?.mySeat,dual:!!this.data.info.snapshot?.secondCommunity?.length,
      boardSize:this.tableAppearance.publicCardSize/100,jackpotHeight:this.jackpot?.extraHeight??0,textSize:this.tableAppearance.tableTextSize/100});
    if (this.options.ui?.chipArt) {
      const scale = Math.min(frameWidth / (landscape ? 860 : 390), frameHeight / (landscape ? 400 : 844));
      const chipWidth = 20 * scale / l.unit;
      this.stage.style.setProperty('--mx-chip-width', `${chipWidth}px`);
      this.pot.pool.style.setProperty('--mx-pool-chip-width', `${chipWidth / (content.pool.scale ?? 1)}px`);
      // The single main pot follows the ribbon, even when the split-pot grid is above it on PC.
      this.pot.pool.style.setProperty('--dx-pool-offset-x', `${content.total.x - content.pool.x}px`);
      this.pot.pool.style.setProperty('--dx-pool-offset-y', `${content.total.y - content.pool.y}px`);
    }
    for(const [node,point] of [[this.board.root,content.board],[this.secondBoard.root,content.secondBoard],
      [this.pot.total,content.total],[this.pot.pool,content.pool],[this.info,content.info]] as const){
      place(node,point.x,point.y);
      node.style.transform=point.scale===undefined?'':`scale(${point.scale})`;
    }
    this.applyLayoutStyles(this.root,content.styles,this.layoutStyles);
    this.queueEntryButtons();
    return true;
  }
  private queueEntryButtons():void {
    if(this.entryFrame)return;
    this.entryFrame=requestAnimationFrame(()=>{
      this.entryFrame=0;
      const state=this.data.info.snapshot;
      const catalog=this.options.ui?.staticDesks;
      if(catalog?.updateRimLight){
        const actor=state && !state.handEnded && state.actingSeat && this.layout.id==='classic'
          ? this.seatViews.get(state.actingSeat)?.root : null;
        catalog.updateRimLight(this.root,this.appliedDesk,this.appliedDeskImage,actor || null,!!actor && state?.actingSeat===state?.mySeat);
      }
      if(!state||!this.root.isConnected)return;
      this.options.ui?.positionTopBet?.(this.root,this.pot.total);
      if (this.options.ui?.positionDealer?.(this.root,state.seatCount,state.mySeat || 1,!!state.secondCommunity?.length,state.gameType ?? 0)) {
        this.queueEntryButtons();
      }
      this.tableTools?.avoidNicknames(this.root);
      const handObstacles=[...this.seatViews.values()].flatMap(seat=>seat.sideControlsBounds?.()??[]);
      handObstacles.push(...(this.board instanceof PublicCardsView?this.board.cardBounds():[]),...this.secondBoard.cardBounds());
      for(const node of [this.tableTools?.root,this.chat?.support,this.chat?.button,this.menu.root,this.pot.total,this.pot.pool,
        ...this.controls.root.querySelectorAll('button')]){
        if(node)handObstacles.push(node.getBoundingClientRect());
      }
      const frame=this.frame.getBoundingClientRect();
      const contentFrame=new DOMRect(frame.left+this.frame.clientLeft,frame.top+this.frame.clientTop,this.frame.clientWidth,this.frame.clientHeight);
      this.handVisibility.place(contentFrame,this.navigation.root.getBoundingClientRect(),
        this.settlementWatch.root,handObstacles);
      const bounds=this.seatViews.get(state.mySeat||1)?.entryActionsBounds?.();
      const info=this.info.getBoundingClientRect(),stage=this.stage.getBoundingClientRect();
      if(!bounds||!info.height||!this.layout.unit)return;
      const mtt=!!this.mtt?.returnVisible;
      const obstacles=[...(this.board instanceof PublicCardsView?this.board.cardBounds():[]),...this.secondBoard.cardBounds(),
        this.pot.total.getBoundingClientRect(),this.pot.pool.getBoundingClientRect(),...(this.layout.landscape?(this.jackpot?.bounds()??[]):[])];
      const styles=entryButtonsLayout({info,stage,avatarTop:bounds.avatarTop,unit:this.layout.unit,seatScale:bounds.scale,
        join:!!this.squid?.joinVisible,returning:mtt||bounds.returnVisible,mtt,mttScale:this.layout.suggest,obstacles});
      for(const [name,value]of Object.entries(styles))this.root.style.setProperty(name,value);
      this.root.dataset.entryActions='true';
    });
  }
  private applyLayoutStyles(node: HTMLElement, values: Record<string,string>, previous: Set<string>): void {
    for(const name of previous)if(!(name in values))node.style.removeProperty(name);
    previous.clear();
    for(const [name,value] of Object.entries(values)){node.style.setProperty(name,value);previous.add(name);}
  }
  private refreshRoomInfo(): void {
    const state = this.data.info.snapshot;
    if (!state) return;
    this.roomInfo.render(() => {
      const m = this.options.records?.data.mtt;
      const blind = (sb: number, ante = 0) => `${StringHelper.GetLongString(sb)}/${StringHelper.GetLongString(sb * 2)}${ante > 0 ? `(${StringHelper.GetLongString(ante)})` : ''}`;
      const lines = [state.name, [i18nMgr.Get(`GameType_${state.gameType ?? 0}`), i18nMgr.Get(`PokerType_${state.pokerType ?? 0}`), i18nMgr.Get(`BetType_${state.limitBetType ?? 0}`)].join('-'), `${state.roomID}-${state.handNum}`,
        `${i18nMgr.Get(m ? 'UITexasReport_Text_MatchCurrBlindTip' : 'adaptation20006')} ${blind(state.smallBlind ?? 0, this.options.records?.data.snapshot?.roomInfo?.ante ?? 0)}`];
      if (m?.nextSmallBlind) {
        lines.push(`${i18nMgr.Get('UITexasReport_Text_MatchNextBlindTip')} ${blind(m.nextSmallBlind, m.nextAnte)}`);
        const seconds = m.getUpBlindRemainingSeconds();
        if (seconds > 0) lines.push(`${i18nMgr.Get('UITexasReport_Text_MatchZmsysjTip')} ${seconds}s`);
      }
      const squidLines = this.squid?.infoLines() ?? [];
      const extra = [...squidLines, ...(this.mushroomBoom?.infoLines() ?? []), ...(this.jackpot?.infoLines() ?? [])];
      const room = this.options.records?.data;
      const details = lines.slice(3);
      if ((room?.record?.insuranceOn ?? 0) > 0) details.push(i18nMgr.Get('UITexas_InsuranceMode'));
      if (room?.snapshot?.roomInfo?.delaySeeCard) details.push(i18nMgr.Get('adaptation20088'));
      return { compact: this.layout.compactRoomInfo, squid: squidLines.length > 0, name: state.name,
        game: i18nMgr.Get((state.pokerType ?? 0) === 2 ? 'PokerType_2' : (state.gameType ?? 0) > 0 ? 'UITexasInfo_Omaha' : 'GameType_0'),
        id: lines[2]!, details: details.concat(extra), legacy: lines.concat(extra) };
    });
    this.queueEntryButtons();
  }
  private deltaToOrigin(group: HTMLElement): { x: number; y: number } {
    const rect = group.getBoundingClientRect(),
      stage = this.stage.getBoundingClientRect(),
      scale = Number(group.closest<HTMLElement>('.mx-seat')?.dataset.scale ?? 1),
      l = this.layout;
    return {
      x: (l.origin.x - (rect.left + rect.width*Number(group.dataset.anchorX??0) - stage.left) / l.unit) / scale,
      y: (l.origin.y - (rect.top + rect.height*Number(group.dataset.anchorY??0) - stage.top) / l.unit) / scale,
    };
  }
  destroy(): void {
    window.removeEventListener('h5:table-sample', this.sampleTable);
    this.panelObserver?.disconnect();
    this.sampleResources(3);
    tableDiagnostic('dx.release', 0);
    this.roundMotion?.cancel(4);
    this.clearPotCollection();
    this.detachDiagnostics?.();
    this.recordGestures?.destroy();
    this.entryObserver.disconnect();
    cancelAnimationFrame(this.entryFrame);
    this.roomInfo.destroy();
    this.media?.destroy();
    this.secondPcs?.destroy();
    this.insurance?.destroy();
    this.squid?.destroy();
    this.mushroomBoom?.destroy();
    this.chat?.destroy();
    this.tableTools?.destroy();
    this.jackpot?.destroy();
    this.mtt?.destroy();
    this.appearanceGeneration++;
    this.deskBackground.destroy();
    this.appearanceObserver?.disconnect();
    this.settingsOff.forEach(off=>off());
    this.personalSettings.destroy();
    this.mttReport?.destroy();
    this.report?.destroy();
    this.history?.destroy();
    this.gameRules.destroy();
    this.roomSettings?.destroy();this.roomSettingsDialog?.destroy();
    this.insuranceRules.destroy();
    this.playerInfo.destroy();
    this.emoji?.destroy(); this.seatEmoji?.destroy();
    this.bringOut.destroy();
    this.resize.disconnect();
    document.removeEventListener('visibilitychange', this.onVisible);
    window.removeEventListener('resize', this.onVisible);
    window.removeEventListener('pageshow', this.onVisible);
    window.removeEventListener('h5:viewport-stable', this.onVisible);
    this.bindings.destroy();
    this.allInTest?.destroy();
    this.seatViews.forEach((v) => v.destroy());
    this.opening?.destroy();
    this.effects?.destroy();
    this.board.destroy();
    this.secondBoard.destroy();
    this.pot.destroy();
    this.controls.destroy();
    this.settlementWatch.destroy();
    this.cardSqueeze.destroy();
    this.handVisibility.destroy();
    this.navigation.destroy?.();
    this.buyIn.destroy();
    this.buyInView.destroy();
    this.soundControl.destroy();
    this.menu.destroy();
    this.toast.destroy();
    this.confirmDialog.destroy();
    this.sound.destroy();
    this.data.destroy();
    this.root.remove();
    this.sampleResources(4);
    this.probe?.flush();
    this.probe?.stop();
    this.fallbackHealth?.stop();
    tableDiagnostic('dx.release', 1);
  }
}
