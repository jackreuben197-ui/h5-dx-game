// Ported from CC data/room/texas/TexasGamePersonalSettings.ts; engine hooks replaced only.
import { EventSource } from '../binding/EventSource.js';
import { observable } from '../binding/observable.js';
import LocalStorage from './LocalStorage.js';
const StorageKey = {
    SHOW_BB:'SHOW_BB',
    TEXAS_DESKTYPE:'TEXAS_DESKTYPE',
    TEXAS_POKERCARDTYPE:'TEXAS_POKERCARDTYPE',
    SOUND_IS_OPEN:'SOUND_IS_OPEN',
    CARD_SQUEEZE:'CARD_SQUEEZE',
    CHAT_OVERLAY_ENABLED:'CHAT_OVERLAY_ENABLED',
    MUTE_REMOTE_AUDIO:'MUTE_REMOTE_AUDIO',
    HIDE_REMOTE_VIDEO:'HIDE_REMOTE_VIDEO',
    ONE_KEY_MUTE:'ONE_KEY_MUTE',
    ONE_KEY_POWER_SAVING:'ONE_KEY_POWER_SAVING',
    TEXAS_SHORTCUTS_3:'TEXAS_SHORTCUTS_3',
    TEXAS_SHORTCUTS_5:'TEXAS_SHORTCUTS_5',
    TEXAS_SHORTCUTS_MODE:'TEXAS_SHORTCUTS_MODE',
    TABLE_APPEARANCE:'TABLE_APPEARANCE',
    TEXAS_SLIDER_SUBMIT:'TEXAS_SLIDER_SUBMIT',
    TEXAS_CUSTOM_POT_RATIOS:'TEXAS_CUSTOM_POT_RATIOS',
};
const AssetCollectionType = { SpriteFrameCard0:1, SpriteFrameCard1:2 } as const;
type PokerCardType = 1 | 2;
import { TABLE_SIZE_STEPS, TABLE_FELT_COLORS, TABLE_CARD_BACKS, type CardBackId } from '../config/AppearanceConfig.js';
export { TABLE_SIZE_STEPS, TABLE_FELT_COLORS, TABLE_CARD_BACKS } from '../config/AppearanceConfig.js';
export type TableLayoutId = 'original' | 'classic' | 'balanced' | 'oval';
export type BettingLayoutId = 'original' | 'round' | 'mixed';
export interface TableAppearance {
    chipStyle: 'classic' | 'professional';
    bettingLayout: BettingLayoutId;
    layout: TableLayoutId;
    style: 'legacy' | 'solid';
    /** Shared by layouts with a limited desk list. Zero selects the tintable felt. */
    limitedDeskId?: number;
    feltColor: string;
    cardBack: CardBackId | 'original';
    originalLayoutCardBack?: TableAppearance['cardBack'];
    publicCardSize: number;
    tableTextSize: number;
    betButtonSize: number;
}
const DEFAULT_CARD_BACK = 'red';
const defaultAppearance = (): TableAppearance => ({chipStyle:'professional',layout:'balanced',bettingLayout:'mixed',style:'solid',feltColor:TABLE_FELT_COLORS[0],cardBack:DEFAULT_CARD_BACK,publicCardSize:100,tableTextSize:100,betButtonSize:100});
export interface ShortCut {
    name: string;
    percent: number;
}

export enum shortCutMode {
    Button3 = 1,
    Button5 = 2
}

const TexasGameDfaultShortCutsList: ShortCut[] = [
    {
        name: '1/5',
        percent: 0.2
    },
    {
        name: '1/4',
        percent: 0.25
    },
    {
        name: '1/3',
        percent: 0.333
    },
    {
        name: '1/2',
        percent: 0.5
    },
    {
        name: '2/3',
        percent: 0.66
    },
    {
        name: '3/4',
        percent: 0.75
    },
    {
        name: '1.0',
        percent: 1
    },
    {
        name: '1.2',
        percent: 1.2
    },
    {
        name: '1.5',
        percent: 1.5
    },
    {
        name: '2',
        percent: 2
    }
] as const;

const defaultShortcuts3 = [3, 6, 7];

export interface FeltColorFamily {
    readonly shades: readonly [string, string, string, string, string];
    readonly swatchIndex?: number;
    readonly previousShades?: FeltColorFamily['shades'];
    readonly legacyColors?: readonly string[];
}

export class TexasGamePersonalSettings extends EventSource {
    static readonly APPEARANCE_CHANGE = 'APPEARANCE_CHANGE';
    static readonly ACCOUNT_CHANGE = 'ACCOUNT_CHANGE';
    @observable(TexasGamePersonalSettings.APPEARANCE_CHANGE)
    appearance: Readonly<TableAppearance> = defaultAppearance();
    get supportsLayoutCustomization(): boolean { return this.appearance.layout !== 'original'; }
    allowOriginalDisplaySizes = false;
    get supportsDisplaySizes(): boolean { return this.supportsLayoutCustomization || this.allowOriginalDisplaySizes; }
    originalCardBackPreview?: string;
    private featuredBacks: readonly CardBackId[] = [];
    get featuredCardBacks(): readonly CardBackId[] { return this.featuredBacks; }
    setFeaturedCardBacks(backs: readonly CardBackId[]): void {
        if (this.featuredBacks === backs) return;
        this.featuredBacks = backs;
        this.restoreDeskAppearance();
    }
    private get defaultCardBack(): CardBackId { return this.featuredBacks[0] ?? DEFAULT_CARD_BACK; }
    private knownCardBack(id: unknown): CardBackId | undefined {
        return this.featuredBacks.find(back => back === id) ?? TABLE_CARD_BACKS.find(back => back === id);
    }
    get usesOriginalCardBackChoice(): boolean { return !!this.originalCardBackPreview && this.appearance.layout === 'original'; }
    get selectedCardBack(): TableAppearance['cardBack'] {
        return this.usesOriginalCardBackChoice ? this.appearance.originalLayoutCardBack ?? this.defaultCardBack : this.appearance.cardBack;
    }
    get tableAppearance(): Readonly<TableAppearance> {
        if (this.supportsLayoutCustomization) return this.appearance;
        const cardBack = this.usesOriginalCardBackChoice ? this.selectedCardBack : DEFAULT_CARD_BACK;
        if (this.supportsDisplaySizes) return {...this.appearance, cardBack};
        return {...this.appearance, cardBack, publicCardSize:100, tableTextSize:100, betButtonSize:100};
    }
    get tableCardType(): PokerCardType { return this.pokerCardType; }
    get tableSliderSubmit(): 'release' | 'confirm' { return this.supportsLayoutCustomization || this.usesOriginalCardBackChoice ? this.sliderSubmit : 'confirm'; }
    get tableShortcuts(): readonly ShortCut[] { return this.shortCuts; }
    private accountID = 0;
    private defaultDeskId?: number;
    private palette?: readonly FeltColorFamily[];
    get feltPalette(): readonly FeltColorFamily[] | undefined { return this.palette; }
    setFeltPalette(palette: readonly FeltColorFamily[]): void {
        this.palette = palette;
        this.restoreDeskAppearance();
    }
    private get initialFelt(): string { return this.palette?.[0]?.shades[2] ?? this.defaultFelt; }
    setDefaultDesk(id: number): void {
        this.defaultDeskId = id;
        this.restoreDeskAppearance();
    }
    private saved: Record<string, unknown> = {};
    get revision(): number { return this.accountRevision; }
    private accountRevision = 0;
    private get scopeKey(): string { return `TABLE_PREFERENCES:v1:${this.brandID}:${this.accountID}`; }
    private read<T>(key: string, fallback: T): T {
        return this.brandID ? (this.saved[key] as T ?? fallback) : LocalStorage.getItem(key, fallback);
    }
    private write(key: string, value: unknown): void {
        if (!this.brandID) { LocalStorage.setItem(key,value); return; }
        this.saved[key]=value;
        if(this.accountID) LocalStorage.setItem(this.scopeKey,this.saved);
    }
    setAccount(userID: number): void {
        const id=Number.isSafeInteger(userID)&&userID>0?userID:0;
        if(id===this.accountID)return;
        this.accountID=id;this.accountRevision++;
        const stored=id?LocalStorage.getItem<unknown>(this.scopeKey,{}):{};
        this.saved=stored&&typeof stored==='object'&&!Array.isArray(stored)?stored as Record<string,unknown>:{};
        if(id && this.brandID==='mx' && !LocalStorage.getItem('TABLE_PREFERENCES_MIGRATED',false)) {
            for(const key of Object.values(StorageKey)) {
                const value=LocalStorage.getItem<unknown>(key,undefined);
                if(value!==undefined && !(key in this.saved))this.saved[key]=value;
            }
            LocalStorage.setItem(this.scopeKey,this.saved);
            LocalStorage.setItem('TABLE_PREFERENCES_MIGRATED',true);
        }
        this.init();this.emit(TexasGamePersonalSettings.ACCOUNT_CHANGE);
    }
    updateAppearance(patch: Partial<TableAppearance>): void {
        const next=this.validateAppearance({...this.appearance,...patch});
        if(JSON.stringify(next)===JSON.stringify(this.appearance))return;
        if (this.defaultDeskId !== undefined && next.style === 'legacy' && this.read(StorageKey.TEXAS_DESKTYPE, undefined) === undefined) {
            this.write(StorageKey.TEXAS_DESKTYPE, this.deskType);
        }
        this.write(StorageKey.TABLE_APPEARANCE,next);this.appearance=next;
    }
    private validateAppearance(value: unknown): TableAppearance {
        let p=(value&&typeof value==='object'?value:{}) as Partial<TableAppearance>;
        const layout=this.availableLayouts.includes(p.layout as TableLayoutId)?p.layout!:(this.availableLayouts.includes(this.defaultLayout)?this.defaultLayout:this.availableLayouts[0]??'original');
        const size=(v:unknown)=>TABLE_SIZE_STEPS.includes(v as 100)?v as number:100;
        if(p.feltColor==='#8b72b5')p={...p,feltColor:'#57427f'};
        let migrated = p.feltColor;
        if (typeof migrated === 'string' && this.palette) {
            const saved = migrated.toLowerCase();
            for (const family of this.palette) {
                const index = family.previousShades?.indexOf(saved) ?? -1;
                if (index >= 0 || family.legacyColors?.includes(saved)) {
                    migrated = family.shades[index >= 0 ? index : 2];
                    break;
                }
            }
        }
        const color = migrated;
        const known = typeof color === 'string' && (TABLE_FELT_COLORS.some(old => old === color) || this.palette?.some(family => family.shades.includes(color)));
        const limitedDesk = typeof p.limitedDeskId === 'number' && Number.isSafeInteger(p.limitedDeskId) && p.limitedDeskId >= 0
            ? {limitedDeskId: p.limitedDeskId} : {};
        const originalLayoutCardBack = p.originalLayoutCardBack === 'original' ? 'original' : this.knownCardBack(p.originalLayoutCardBack);
        const cardBack = this.knownCardBack(p.cardBack) ?? this.defaultCardBack;
        return {...limitedDesk,...(originalLayoutCardBack ? {originalLayoutCardBack} : {}),chipStyle:p.chipStyle==='classic'?'classic':'professional',layout,bettingLayout:p.bettingLayout==='original'||p.bettingLayout==='round'?p.bettingLayout:'mixed',style:p.style==='solid'?'solid':'legacy',feltColor:known ? color : this.initialFelt,cardBack,publicCardSize:size(p.publicCardSize),tableTextSize:size(p.tableTextSize),betButtonSize:size(p.betButtonSize)};
    }
    public static readonly SLIDER_SUBMIT_CHANGE = 'SLIDER_SUBMIT_CHANGE';
    @observable(TexasGamePersonalSettings.SLIDER_SUBMIT_CHANGE)
    public sliderSubmit: 'release' | 'confirm' = 'confirm';
    public setSliderSubmit(value: 'release' | 'confirm'): void {
        if (value === this.sliderSubmit) return;
        this.write(StorageKey.TEXAS_SLIDER_SUBMIT, value);
        this.sliderSubmit = value;
    }
    public resetQuickSettings(): void {
        this.customRatios = {};
        this.write(StorageKey.TEXAS_CUSTOM_POT_RATIOS, this.customRatios);
        this.setSliderSubmit('confirm');
        this.updateAppearance({bettingLayout:'mixed'});
        this.shortCut3ActionsIndex = [...defaultShortcuts3];
        this.shortCut5ActionsIndex = [2, 3, 4, 6, 7];
        this.shortCutMode = shortCutMode.Button3;
    }
    public static readonly SHOW_BB = 'SHOW_BB';
    public static readonly DESK_TYPE_CHANGE = 'DESK_TYPE_CHANGE';
    public static readonly POKER_CARD_TYPE_CHANGE = 'POKER_CARD_TYPE_CHANGE';
    public static readonly SOUND_ON_CHANGE = 'SOUND_ON_CHANGE';
    public static readonly CARD_SQUEEZE_CHANGE = 'CARD_SQUEEZE_CHANGE';
    public static readonly CHAT_OVERLAY_CHANGE = 'CHAT_OVERLAY_CHANGE';
    public static readonly ONE_KEY_MUTE_CHANGE = 'ONE_KEY_MUTE_CHANGE';
    public static readonly ONE_KEY_POWER_SAVING_CHANGE = 'ONE_KEY_POWER_SAVING_CHANGE';
    public static readonly SHORTCUT_MODE_CHANGE = 'SHORTCUT_MODE_CHANGE';
    public static readonly SHORTCUTS_CHANGGE = 'SHORTCUTS_CHANGGE';

    public setShowBBToStorage(b: boolean) {
        if (this.showBB == b) return;
        this.write(StorageKey.SHOW_BB, b);
        this.showBB = b;
    }

    @observable(TexasGamePersonalSettings.SHOW_BB)
    public showBB: boolean = false;

    public setDeskTypeToStorage(b: number) {
        if (this.deskType == b && (this.defaultDeskId === undefined || this.read(StorageKey.TEXAS_DESKTYPE, undefined) !== undefined)) return;
        this.write(StorageKey.TEXAS_DESKTYPE, b);
        this.deskType = b;
    }

    @observable(TexasGamePersonalSettings.DESK_TYPE_CHANGE)
    public deskType: number = 0;

    public setPokerCardTypeToStorage(b: PokerCardType) {
        if (this.pokerCardType == b) return;
        this.write(StorageKey.TEXAS_POKERCARDTYPE, b);
        this.pokerCardType = b;
    }

    @observable(TexasGamePersonalSettings.POKER_CARD_TYPE_CHANGE)
    public pokerCardType: PokerCardType = AssetCollectionType.SpriteFrameCard0;

    // The previous DX keys are read only as a fallback for existing accounts.
    public get muteRemoteAudio() { return this.oneKeyMute; }
    public get hideRemoteVideo() { return this.oneKeyPowerSaving; }
    public setMuteRemoteAudio(value: boolean) { this.setOneKeyMuteToStorage(value); }
    public setHideRemoteVideo(value: boolean) { this.setOneKeyPowerSavingToStorage(value); }

    @observable(TexasGamePersonalSettings.CHAT_OVERLAY_CHANGE)
    public chatOverlayEnabled = true;

    public setChatOverlayEnabled(enabled: boolean): void {
        if (enabled === this.chatOverlayEnabled) return;
        this.write(StorageKey.CHAT_OVERLAY_ENABLED, enabled);
        this.chatOverlayEnabled = enabled;
    }

    public setSoundOnToStorage(b: boolean) {
        if (b == this.soundOn) return;
        this.write(StorageKey.SOUND_IS_OPEN, b);
        this.soundOn = b;
    }

    @observable(TexasGamePersonalSettings.SOUND_ON_CHANGE)
    public soundOn: boolean = true;
    public get hasSavedSoundPreference(): boolean {
        return typeof this.read<unknown>(StorageKey.SOUND_IS_OPEN, undefined) === 'boolean';
    }

    public setCardSqueezeToStorage(b: boolean): void {
        const next = b !== false;
        if (next === this.cardSqueeze) return;
        this.write(StorageKey.CARD_SQUEEZE, next);
        this.cardSqueeze = next;
    }

    @observable(TexasGamePersonalSettings.CARD_SQUEEZE_CHANGE)
    public cardSqueeze: boolean = true;

    public setOneKeyMuteToStorage(b: boolean): void {
        const next = b === true;
        if (next === this.oneKeyMute) return;
        this.write(StorageKey.ONE_KEY_MUTE, next);
        this.oneKeyMute = next;
    }

    @observable(TexasGamePersonalSettings.ONE_KEY_MUTE_CHANGE)
    public oneKeyMute: boolean = false;

    public setOneKeyPowerSavingToStorage(b: boolean): void {
        const next = b === true;
        if (next === this.oneKeyPowerSaving) return;
        this.write(StorageKey.ONE_KEY_POWER_SAVING, next);
        this.oneKeyPowerSaving = next;
    }

    @observable(TexasGamePersonalSettings.ONE_KEY_POWER_SAVING_CHANGE)
    public oneKeyPowerSaving: boolean = false;
    @observable(TexasGamePersonalSettings.SHORTCUTS_CHANGGE)
    public shortCuts: ShortCut[] = [];
    private customRatios: Record<string, (number | null)[]> = {};
    public setCustomPotRatio(slot: number, percentage: number): void {
        if (!Number.isInteger(slot) || slot < 0 || slot >= this.shortCuts.length || !Number.isInteger(percentage) || percentage < 10 || percentage > 100) return;
        const stored = this.customRatios[this.shortCutMode];
        const ratios = Array.isArray(stored) ? [...stored] : [];
        if (ratios[slot] === percentage) return;
        ratios[slot] = percentage;
        this.customRatios = {...this.customRatios, [this.shortCutMode]: ratios};
        this.write(StorageKey.TEXAS_CUSTOM_POT_RATIOS, this.customRatios);
        this.shortCuts = this.applyCustomRatios(this.shortCuts, this.shortCutMode);
    }
    private applyCustomRatios(cuts: ShortCut[], mode: shortCutMode): ShortCut[] {
        const stored = this.customRatios[mode];
        const ratios = Array.isArray(stored) ? stored : [];
        return cuts.map((cut, i) => {
            const value = ratios?.[i];
            return typeof value === 'number' && Number.isInteger(value) && value >= 10 && value <= 100
                ? {name: `${value}%`, percent: value / 100} : cut;
        });
    }
    private _shortCutMode: shortCutMode = shortCutMode.Button3;
    public get shortCutMode() {
        return this._shortCutMode;
    }
    public set shortCutMode(s: shortCutMode) {
        this.write(StorageKey.TEXAS_SHORTCUTS_MODE, s);
        this._shortCutMode = s;
        this.emit(TexasGamePersonalSettings.SHORTCUT_MODE_CHANGE, s);
        this.refreshShortCuts();
    }
    private refreshShortCuts(): void {
        const indices = this._shortCutMode === shortCutMode.Button5 ? this._shortCut5ActionsIndex : this._shortCut3ActionsIndex;
        this.shortCuts = this.applyCustomRatios(indices.map(index => TexasGameDfaultShortCutsList[index]!), this._shortCutMode);
    }
    private _shortCut3ActionsIndex: number[] = [];
    public get shortCut3ActionsIndex() {
        return this._shortCut3ActionsIndex;
    }
    public set shortCut3ActionsIndex(nu: number[]) {
        this.write(StorageKey.TEXAS_SHORTCUTS_3, nu);
        this._shortCut3ActionsIndex = nu;
        if (this._shortCutMode === shortCutMode.Button3) this.refreshShortCuts();
    }
    private _shortCut5ActionsIndex: number[] = [];
    public get shortCut5ActionsIndex() {
        return this._shortCut5ActionsIndex;
    }
    public set shortCut5ActionsIndex(nu: number[]) {
        this.write(StorageKey.TEXAS_SHORTCUTS_5, nu);
        this._shortCut5ActionsIndex = nu;
        if (this._shortCutMode === shortCutMode.Button5) this.refreshShortCuts();
    }

    constructor(readonly brandID?: string, private readonly defaultFelt: string = TABLE_FELT_COLORS[0], readonly availableLayouts: readonly TableLayoutId[] = ['original','classic','balanced','oval'], private readonly defaultLayout: TableLayoutId = 'balanced') {
        super();
        this.init();
    }

    public getShortCut(index: number): ShortCut {
        return TexasGameDfaultShortCutsList[index]!;
    }

    public getAllShortCuts() {
        return TexasGameDfaultShortCutsList;
    }

    private validIndices(value: number[], fallback: number[]): number[] {
        return Array.isArray(value) && value.length === fallback.length && value.every(v => Number.isInteger(v) && v >= 0 && v < TexasGameDfaultShortCutsList.length) ? value : fallback;
    }
    private restoreDeskAppearance(): void {
        const saved = this.read<TableAppearance | undefined>(StorageKey.TABLE_APPEARANCE, undefined);
        const defaults = {...defaultAppearance(), layout:this.defaultLayout, feltColor:this.initialFelt, cardBack:this.defaultCardBack};
        if (this.defaultDeskId !== undefined) defaults.style = 'legacy';
        this.appearance = this.validateAppearance(saved ?? defaults);
        // Older clients could save numbered mode for desk 1 without writing a desk ID.
        const fallback = saved?.style === 'legacy' ? 1 : (this.defaultDeskId ?? 1);
        const desk = Number(this.read(StorageKey.TEXAS_DESKTYPE, fallback));
        this.deskType = Number.isSafeInteger(desk) && desk >= 1 ? desk : fallback;
    }
    private init() {
        this.restoreDeskAppearance();
        this.sliderSubmit = this.read<string>(StorageKey.TEXAS_SLIDER_SUBMIT, 'confirm') === 'release' ? 'release' : 'confirm';
        const custom = this.read<unknown>(StorageKey.TEXAS_CUSTOM_POT_RATIOS, {});
        this.customRatios = custom && typeof custom === 'object' && !Array.isArray(custom) ? custom as Record<string, (number | null)[]> : {};
        this._shortCut3ActionsIndex = this.validIndices(this.read(StorageKey.TEXAS_SHORTCUTS_3, defaultShortcuts3), [...defaultShortcuts3]);
        this._shortCut5ActionsIndex = this.validIndices(this.read(StorageKey.TEXAS_SHORTCUTS_5, [2, 3, 4, 6, 7]), [2, 3, 4, 6, 7]);
        // 按保存的配置恢复按钮数量，首次未配置时默认三按钮。
        this.shortCutMode = this.read<number>(StorageKey.TEXAS_SHORTCUTS_MODE, shortCutMode.Button3) === shortCutMode.Button5 ? shortCutMode.Button5 : shortCutMode.Button3;
        this.showBB = this.read<unknown>(StorageKey.SHOW_BB, false) === true;
        //初始化pokerCardType
        this.pokerCardType = this.read<number>(StorageKey.TEXAS_POKERCARDTYPE, 1) === 2 ? 2 : 1;
        //初始化声音
        this.soundOn = this.read<unknown>(StorageKey.SOUND_IS_OPEN, true) !== false;
        this.cardSqueeze = this.read<unknown>(StorageKey.CARD_SQUEEZE, true) !== false;
        this.chatOverlayEnabled = this.read<unknown>(StorageKey.CHAT_OVERLAY_ENABLED, true) !== false;
        this.oneKeyMute = this.read<unknown>(StorageKey.ONE_KEY_MUTE, this.read<unknown>(StorageKey.MUTE_REMOTE_AUDIO, false)) === true;
        this.oneKeyPowerSaving = this.read<unknown>(StorageKey.ONE_KEY_POWER_SAVING, this.read<unknown>(StorageKey.HIDE_REMOTE_VIDEO, false)) === true;
    }
}

const texasGamePersonalSettings = new TexasGamePersonalSettings();

export default texasGamePersonalSettings;
