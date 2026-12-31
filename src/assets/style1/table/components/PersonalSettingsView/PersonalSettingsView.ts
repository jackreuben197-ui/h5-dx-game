import { componentBox } from '../../ComponentBox.js';
import config from './config.json';
import { LayoutPreview } from '../../appearance/LayoutPreview.js';
import { cardBacks } from '../../appearance/TableSkin.js';
import { BettingLayoutPreview } from '../../appearance/BettingLayoutPreview.js';
import { renderedTableAppearance } from '../../appearance/TableAppearanceContext.js';
import defaultSettings, { TexasGamePersonalSettings as Settings, shortCutMode, TABLE_CARD_BACKS, TABLE_FELT_COLORS, TABLE_SIZE_STEPS, type TableLayoutId } from '../../../../../data/TexasGamePersonalSettings.js';
import { i18nMgr } from '../../../../../i18n/i18nMgr.js';
import { i18nLabel } from '../../../../../i18n/i18nLabel.js';
import { element } from '../../dom.js';
import { CardView } from '../CardView/CardView.js';
import { SpriteAtlas } from '../../SpriteAtlas.js';
import { DeskPreview } from '../DeskPreview/DeskPreview.js';
import { effectiveDeskId, legacyDeskIds, limitedDeskChoice, type TableUiConfig } from '../../../../../ui/TableUiConfig.js';
import { AppearanceResources } from '../../AppearanceResources.js';
import type { FeltColorFamily } from '../../../../../data/TexasGamePersonalSettings.js';
/** 牌桌个性设置。标题和标签页固定，选项在各自的内容区滚动。 */
export class PersonalSettingsView {
  readonly root = componentBox(element('div', 'mx-settings-overlay mx-dialog-overlay'),config);
  private body = element('div','mx-settings-body');
  private frameHeight=0;
  private panelHeight=0;
  private panel = element('section', 'mx-settings-panel mx-personal-settings mx-dialog-glass');
  private status = element('p', 'mx-settings-status');
  private pages: HTMLElement[] = [];
  private tabs: HTMLButtonElement[] = [];
  private desks: HTMLButtonElement[] = [];
  private deskExpand = element('button','mx-settings-expand');
  private cards: HTMLButtonElement[] = [];
  private shortcuts = element('div', 'mx-settings-shortcuts');
  private modes: HTMLButtonElement[] = [];
  private appearanceRefresh: (()=>void)[] = [];
  private submitModes: HTMLButtonElement[] = [];
  private refreshSwitches: (() => void)[] = [];
  private range = element('div', 'mx-settings-slider');
  private slider = element('input', 'mx-settings-range');
  private ratio = element('output', 'mx-settings-ratio');
  private selectedShortcut = 0;
  private generation = 0;
  private pendingChoice?: 'cards'|'desk';
  private off: (() => void)[] = [];
  private focus?: HTMLElement;
  constructor(private settings: Settings = defaultSettings, private readonly ui?: TableUiConfig) {
    this.root.hidden = true;
    this.panel.setAttribute('role','dialog'); this.panel.setAttribute('aria-modal','true');
    i18nLabel.bind(this.panel,()=>i18nMgr.Get('UIGameplaySetting_CardTableSetting'),'aria-label');
    i18nLabel.bind(this.panel,()=>i18nMgr.language,'data-language');
    const title=element('h2','',()=>i18nMgr.Get('UIGameplaySetting_CardTableSetting'));
    const tabs=element('div','mx-settings-tabs');tabs.setAttribute('role','tablist');
    ['UIGameplaySetting_CardTableSetting','UIGameplaySetting_QuickFillingSetting','UIGameplaySetting_SystemSetting'].forEach((key,i)=>{
      const tab=this.button(key,()=>this.selectTab(i));tab.setAttribute('role','tab');
      const mark=element('span','mx-settings-tab-selected');SpriteAtlas.paint(mark,config.paths.settingsTabSelected);mark.setAttribute('aria-hidden','true');tab.append(mark);
      tab.onkeydown=e=>{
        if(e.key!=='ArrowRight'&&e.key!=='ArrowLeft')return;
        e.preventDefault();
        const available=this.tabs.filter(button=>!button.hidden);
        const next=available[(available.indexOf(tab)+(e.key==='ArrowRight'?1:-1)+available.length)%available.length]!;
        this.selectTab(this.tabs.indexOf(next));
        next.focus({preventScroll:true});
      };
      tabs.append(tab);this.tabs.push(tab);
      const page=element('div',`mx-settings-page mx-settings-${['appearance','quick','system'][i]}`);page.setAttribute('role','tabpanel');this.pages.push(page);
    });
    const appearance=this.pages[0]!;
    const fixed=element('div','mx-settings-fixed');
    const options=element('div','mx-settings-appearance-options');
    const amountModes=element('div','mx-settings-modes mx-settings-option-pair');
    for(const [bb,key] of [[false,'MX_NumberAmount'],[true,'MX_BBAmount']] as const){const b=this.button(key,()=>this.settings.setShowBBToStorage(bb));amountModes.append(b);this.appearanceRefresh.push(()=>b.setAttribute('aria-pressed',String(this.settings.showBB===bb)));}
    const backHeading=this.heading('MX_CardBacks');
    fixed.append(this.heading('MX_AmountDisplay'),amountModes);
    const backs=element('div','mx-settings-backs');
    const featured = this.settings.featuredCardBacks;
    const featuredRow = featured.length ? element('div','mx-settings-backs mx-settings-featured-backs') : undefined;
    const backOptions = this.settings.originalCardBackPreview ? ['original', ...TABLE_CARD_BACKS] as const : TABLE_CARD_BACKS;
    for (const color of [...featured, ...backOptions]) {
      const b = element('button','mx-settings-back');
      b.type = 'button';
      if (color === 'original') i18nLabel.bind(b,()=>i18nMgr.Get('Fishbase_OriginalCardBack'),'aria-label');
      else b.setAttribute('aria-label',color);
      const img = element('img','');
      img.src = color === 'original' ? this.settings.originalCardBackPreview! : cardBacks[color]!;
      img.alt = '';
      b.append(img);
      b.onclick = () => this.settings.updateAppearance(this.settings.usesOriginalCardBackChoice ? {originalLayoutCardBack:color} : {cardBack:color});
      this.appearanceRefresh.push(()=>{
        b.hidden = color === 'original' && !this.settings.usesOriginalCardBackChoice;
        b.setAttribute('aria-pressed',String(this.settings.selectedCardBack === color));
      });
      const row = featuredRow && color !== 'original' && featured.includes(color) ? featuredRow : backs;
      row.append(b);
    }
    const deckHeading=this.heading('UITexasSetting_qAONskmY');

    const decks=element('div','mx-settings-decks');
    for(const type of [1,2] as const){
      const b=element('button','mx-settings-deck');b.type='button';b.setAttribute('aria-label',String(type));
      SpriteAtlas.paint(b,config.paths.settingsCardOption);const selected=element('span','mx-settings-card-selected');SpriteAtlas.paint(selected,config.paths.settingsCardSelected);b.append(selected);
      for(const value of (type===1?[10,56,42,28]:[57,41,22,13])){const card=element('span','mx-card');CardView.paint(card,value,false,type);b.append(card);}
      b.onclick=()=>{void this.choose(async()=>{await AppearanceResources.cards(type, this.ui?.retainFaceImages);return()=>this.settings.setPokerCardTypeToStorage(type);});};
      this.cards.push(b);decks.append(b);
    }
    const sizeHeading=this.heading('MX_DisplaySize');

    const sizes=element('div','mx-settings-sizes');
    for(const [field,key] of [['publicCardSize','MX_PublicCardSize'],['tableTextSize','MX_TableTextSize'],['betButtonSize','MX_BetButtonSize']] as const){
      const group=element('label','mx-settings-size');const label=element('span','',()=>i18nMgr.Get(key));const output=element('output','');const input=element('input','');input.type='range';input.min='0';input.max='4';input.step='1';i18nLabel.bind(input,()=>i18nMgr.Get(key),'aria-label');
      input.oninput=()=>this.settings.updateAppearance({[field]:TABLE_SIZE_STEPS[Number(input.value)]});
      this.appearanceRefresh.push(()=>{input.value=String(TABLE_SIZE_STEPS.indexOf(this.settings.appearance[field] as 100));output.textContent=`${this.settings.appearance[field]}%`;});group.append(label,output,input);sizes.append(group);
    }
    const layouts=element('div','mx-settings-layouts');
    for(const id of (['original','classic','balanced','oval'] as TableLayoutId[]).filter(id=>this.settings.availableLayouts.includes(id))){const b=element('button','');b.type='button';b.onclick=()=>this.settings.updateAppearance({layout:id});b.dataset.layout=id;b.append(new LayoutPreview(id,config.paths[`layout_${id}`]).root,element('span','',()=>i18nMgr.Get(`MX_Layout_${id}`)));this.appearanceRefresh.push(()=>b.setAttribute('aria-pressed',String(this.settings.appearance.layout===id)));layouts.append(b);}
    fixed.append(this.heading('MX_TableLayout'),layouts);
    if (ui?.chipArt) {
      const choices = element('div','mx-settings-modes mx-settings-option-pair mx-settings-chip-styles');
      for (const style of ['classic','professional'] as const) {
        const key = style === 'classic' ? 'Fishbase_ClassicChips' : 'Fishbase_ProfessionalChips';
        const button = element('button','');
        button.type = 'button';
        button.onclick = () => this.settings.updateAppearance({chipStyle:style});
        const icon = element('span','mx-settings-chip-preview');
        icon.setAttribute('aria-hidden','true');
        if (style === 'classic') SpriteAtlas.paint(icon,'raw/ui/chip.png');
        else icon.innerHTML = ui.chipArt(650,100,'bet');
        button.append(icon, element('span','',()=>i18nMgr.Get(key)));
        button.dataset.chipStyle = style;
        choices.append(button);
        this.appearanceRefresh.push(()=>button.setAttribute('aria-pressed',String(this.settings.appearance.chipStyle === style)));
      }
      options.append(this.heading('Fishbase_ChipStyle'), choices);
    }
    options.append(backHeading);
    if (featuredRow) options.append(featuredRow);
    options.append(backs,deckHeading,decks,sizeHeading,sizes,this.heading('MX_TableStyle'));
    appearance.append(fixed,options);
    this.appearanceRefresh.push(()=>{
      backHeading.hidden=backs.hidden=!this.settings.supportsLayoutCustomization && !this.settings.usesOriginalCardBackChoice;
      if (featuredRow) featuredRow.hidden=backs.hidden;
      sizeHeading.hidden=sizes.hidden=!this.settings.supportsDisplaySizes;
    });
    // 桌布类型和图片共用同一选择序号，切换类型后忽略在途图片的旧选择。
    const colors=element('div','mx-settings-colors');
    const palette = this.settings.feltPalette;
    if (palette?.length) {
      this.buildFeltPalette(colors, palette);
    } else {
      for(const color of TABLE_FELT_COLORS){const b=element('button','');b.type='button';b.style.backgroundColor=color;b.setAttribute('aria-label',color);b.onclick=()=>this.selectFelt(color);this.appearanceRefresh.push(()=>b.setAttribute('aria-pressed',String(this.settings.appearance.style==='solid'&&this.settings.appearance.feltColor===color)));colors.append(b);}
    }
    const pictures=element('div','mx-settings-pictures');
    const desks=element('div','mx-settings-desks');
    const catalog = ui?.staticDesks;
    for(const i of catalog?.ids ?? legacyDeskIds){
      const b=element('button','mx-settings-desk');b.type='button';
      const nameKey = catalog?.nameKey?.(i);
      const name = () => nameKey ? i18nMgr.Get(nameKey) : `Table ${i}`;
      i18nLabel.bind(b, name, 'aria-label');
      SpriteAtlas.paint(b,config.paths.settingsDeskOption);
      const selected=element('span','mx-settings-desk-selected');SpriteAtlas.paint(selected,config.paths.settingsDeskSelected);
      b.dataset.deskId = String(i);
      b.append(selected,new DeskPreview(i, catalog?.thumbnail(i)).root,element('span','mx-settings-desk-name',name));
      b.onclick=()=>{
        const layout = this.settings.appearance.layout;
        const shared = catalog?.limitedDeskIds?.includes(i);
        if (catalog?.forcedFeltByLayout?.[layout] && !shared) return;
        void this.choose(async()=>{
          await AppearanceResources.desk(i, catalog?.image(i));
          return()=>{
            if (this.settings.appearance.layout !== layout) return;
            const previous = limitedDeskChoice(this.settings.appearance, this.settings.deskType, catalog);
            this.settings.updateAppearance({style:'legacy', ...(catalog?.limitedDeskIds ? {limitedDeskId: shared ? i : previous} : {})});
            this.settings.setDeskTypeToStorage(i);
          };
        },'desk');
      };
      this.desks.push(b);desks.append(b);
    }
    const expand=this.deskExpand;
    const expandLabel=element('span','',()=>i18nMgr.Get('UIGameplaySetting_DesktopSettingTip'));
    const expandArrow=element('span','mx-settings-expand-arrow');expandArrow.setAttribute('aria-hidden','true');expand.append(expandLabel,expandArrow);expand.type='button';expand.setAttribute('aria-expanded',String(this.settings.deskType>4));
    expand.onclick=()=>{const open=expand.getAttribute('aria-expanded')!=='true';expand.setAttribute('aria-expanded',String(open));this.desks.forEach((b,i)=>b.hidden=i>=4&&!open);this.fitHeight();};
    this.desks.forEach((b,i)=>b.hidden=i>=4&&this.settings.deskType<=4);
    pictures.append(desks,expand);
    const colorHeading=element('h3','mx-settings-color-heading',()=>i18nMgr.Get('MX_FeltColor',[],'颜色选择'));
    options.append(pictures,colorHeading,colors);
    const solidChoice=this.button('MX_SolidFelt',()=>this.selectFelt());
    solidChoice.replaceChildren(element('span','mx-settings-desk-name',()=>i18nMgr.Get('MX_SolidFelt')));solidChoice.className='mx-settings-desk mx-settings-solid';
    const solidAnchor=this.desks.find(button=>Number(button.dataset.deskId)===catalog?.solidAfterDeskId) ?? this.desks[0];
    solidAnchor?.after(solidChoice);
    this.appearanceRefresh.push(()=>{
      const restricted = !!catalog?.forcedFeltByLayout?.[this.settings.appearance.layout];
      const solid = this.currentDesk() === 0;
      if (catalog?.limitedDeskIds) colors.hidden = colorHeading.hidden = !solid;
      const modern=this.settings.supportsLayoutCustomization;
      appearance.dataset.modern=String(modern);
      solidChoice.setAttribute('aria-pressed',String(solid));
      solidChoice.style.setProperty('--settings-felt-color',this.settings.appearance.feltColor);
      pictures.hidden=false;expand.hidden=true;
      this.desks.forEach(button => { button.hidden = restricted && !catalog?.limitedDeskIds?.includes(Number(button.dataset.deskId)); });
    });
    const quick=this.pages[1]!;
    const bettingPreviewAssets={
      heartCornerSm:config.paths.bettingPreviewHeartCornerSm,
      heartMainSm:config.paths.bettingPreviewHeartMainSm,
      clubCornerSm:config.paths.bettingPreviewClubCornerSm,
      clubMainSm:config.paths.bettingPreviewClubMainSm,
      foldOriginal:config.paths.bettingPreviewFoldOriginal,
      heartCornerLg:config.paths.bettingPreviewHeartCornerLg,
      heartMainLg:config.paths.bettingPreviewHeartMainLg,
      clubCornerLg:config.paths.bettingPreviewClubCornerLg,
      clubMainLg:config.paths.bettingPreviewClubMainLg,
      avatar:config.paths.bettingPreviewAvatar,
      foldRound:config.paths.bettingPreviewFoldRound,
      foldMixed:config.paths.bettingPreviewFoldMixed,
    };
    const bettingModes=element('div','mx-settings-betting-layouts');
    for(const [mode,key] of [['original','MX_BettingOriginal'],['round','MX_BettingRound'],['mixed','MX_BettingMixed']] as const){
      const b=element('button','mx-betting-layout-option');b.type='button';b.dataset.bettingLayout=mode;
      b.onclick=()=>this.settings.updateAppearance({bettingLayout:mode});
      const radio=element('span','mx-betting-layout-radio');radio.setAttribute('aria-hidden','true');
      b.append(radio,new BettingLayoutPreview(mode,bettingPreviewAssets).root,element('span','mx-betting-layout-label',()=>i18nMgr.Get(key)));
      bettingModes.append(b);
      this.appearanceRefresh.push(()=>b.setAttribute('aria-pressed',String(this.settings.appearance.bettingLayout===mode)));
    }
    quick.append(this.heading('MX_BettingLayout'),bettingModes);
    const submitHeading=this.heading('MX_SliderSubmit');
    const submitModes=element('div','mx-settings-modes mx-settings-submit-modes');
    for(const [mode,key] of [['release','MX_SliderRelease'],['confirm','MX_SliderConfirm']] as const){
      const b=this.button(key,()=>this.settings.setSliderSubmit(mode));
      this.submitModes.push(b);submitModes.append(b);
    }
    quick.append(submitHeading,submitModes,this.heading('UIGameplaySetting_QuickFillingSetting_GameButton'));
    this.appearanceRefresh.push(()=>{
      submitHeading.hidden=submitModes.hidden=!this.settings.supportsLayoutCustomization && !this.settings.usesOriginalCardBackChoice;
    });
    const modes=element('div','mx-settings-modes');
    for(const mode of [shortCutMode.Button3,shortCutMode.Button5]){
      const b=element('button','',()=>i18nMgr.Get('UIGameplaySetting_DesktopSetting_MultiButton',[mode===1?3:5]));b.type='button';
      b.onclick=()=>{this.selectedShortcut=0;this.settings.shortCutMode=mode;};this.modes.push(b);modes.append(b);
    }
    this.slider.type='range';this.slider.min='10';this.slider.max='100';this.slider.step='1';
    i18nLabel.bind(this.slider,()=>i18nMgr.Get('UIGameplaySetting_CustomPotTip'),'aria-label');
    this.slider.oninput=()=>this.settings.setCustomPotRatio(this.selectedShortcut,Number(this.slider.value));
    const custom=element('div','mx-settings-custom');
    const handle=element('span','mx-settings-range-handle');SpriteAtlas.paint(handle,config.paths.sliderHandle);handle.setAttribute('aria-hidden','true');
    const track=element('span','mx-settings-range-track');track.setAttribute('aria-hidden','true');
    this.range.append(track,this.ratio,handle,this.slider);
    const limits=element('div','mx-settings-range-limits');
    limits.append(element('span','','10%'),element('span','','100%'));
    custom.append(this.heading('UIGameplaySetting_CustomPotTip'),this.range,limits);
    const reset=this.button('MX_ResetQuickSettings',()=>{this.selectedShortcut=0;this.settings.resetQuickSettings();});reset.className='mx-settings-reset';quick.append(modes,this.shortcuts,custom,reset);
    const system=this.pages[2]!;
    const addSwitch = (id: string, key: string, get: () => boolean, set: (enabled: boolean) => void, description?: string) => {
      const row = element('div','mx-settings-system-row');
      const button = element('button','mx-settings-switch');
      row.dataset.setting = button.dataset.setting = id;
      button.type = 'button';
      button.setAttribute('role','switch');
      i18nLabel.bind(button,()=>i18nMgr.Get(key),'aria-label');
      button.onclick = () => set(!get());
      const state = element('span','mx-settings-switch-state');
      this.refreshSwitches.push(() => {
        button.setAttribute('aria-checked',String(get()));
        i18nLabel.bind(state,()=>i18nMgr.Get(description ?? (get()?'UICreateRoom_Opened':'UIMineSixCloseHas')));
      });
      const header = element('div','mx-settings-system-header');
      header.append(element('span','mx-settings-system-label',()=>i18nMgr.Get(key)),button);
      row.append(header,state);
      system.append(row);
    };
    addSwitch('sound','UITexasSetting_LrI45uIK',()=>this.settings.soundOn,v=>this.settings.setSoundOnToStorage(v));
    addSwitch('cardSqueeze','MX_CardSqueeze',()=>settings.cardSqueeze,v=>settings.setCardSqueezeToStorage(v));
    if (ui?.chatOverlaySetting) addSwitch('chatOverlay','Fishbase_ChatOverlay',()=>this.settings.chatOverlayEnabled,v=>this.settings.setChatOverlayEnabled(v));
    addSwitch('oneKeyMute','UIGameplaySetting_OneKeyMute',()=>settings.oneKeyMute,v=>settings.setOneKeyMuteToStorage(v),'MX_OneKeyMuteDesc');
    addSwitch('oneKeyPowerSaving','UIGameplaySetting_OneKeyPowerSaving',()=>settings.oneKeyPowerSaving,v=>settings.setOneKeyPowerSavingToStorage(v),'MX_OneKeyPowerSavingDesc');
    this.body.append(...this.pages);
    this.status.setAttribute('role','status');this.panel.append(title,tabs,this.body,this.status);this.root.append(this.panel);
    this.root.onclick=e=>{if(e.target===this.root)this.close();};
    this.root.onkeydown=e=>{
      if(e.key==='Escape'){e.stopPropagation();this.close();}
      if(e.key==='Tab'){const items=[...this.panel.querySelectorAll<HTMLElement>('button,input')].filter(n=>n.getClientRects().length&&!(n as HTMLButtonElement).disabled);const first=items[0],last=items.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}
    };
    for(const event of [Settings.APPEARANCE_CHANGE,Settings.SLIDER_SUBMIT_CHANGE,Settings.DESK_TYPE_CHANGE,Settings.POKER_CARD_TYPE_CHANGE,Settings.SHORTCUTS_CHANGGE,Settings.SOUND_ON_CHANGE,Settings.CARD_SQUEEZE_CHANGE,Settings.CHAT_OVERLAY_CHANGE,Settings.ONE_KEY_MUTE_CHANGE,Settings.ONE_KEY_POWER_SAVING_CHANGE,Settings.SHOW_BB])this.off.push(this.settings.on(event,()=>this.refresh()));
    this.off.push(this.settings.on(Settings.ACCOUNT_CHANGE,()=>{this.generation++;this.selectedShortcut=0;this.close();this.refresh();}));
    this.selectTab(0);this.refresh();
  }
  private button(key:string,click:()=>void):HTMLButtonElement{const b=element('button','',()=>i18nMgr.Get(key));b.type='button';b.onclick=click;return b;}
  private heading(key:string):HTMLElement{return element('h3','',()=>i18nMgr.Get(key));}
  private buildFeltPalette(container: HTMLElement, palette: readonly FeltColorFamily[]): void {
    const families = element('div', 'mx-felt-families');
    const brightness = element('div', 'mx-felt-shades');
    let family = palette[0]!;
    let shade = 2;
    const familyButtons = palette.map(option => {
      const button = element('button', 'mx-felt-family');
      button.type = 'button';
      const swatch = option.shades[option.swatchIndex ?? 2]!;
      button.style.setProperty('--felt-swatch', swatch);
      button.setAttribute('aria-label', swatch);
      button.onclick = () => this.selectFelt(option.shades[shade]);
      families.append(button);
      return button;
    });
    const shadeButtons = family.shades.map((_, index) => {
      const button = element('button', 'mx-felt-shade');
      button.type = 'button';
      button.onclick = () => this.selectFelt(family.shades[index]);
      brightness.append(button);
      return button;
    });
    container.append(families, brightness);
    this.appearanceRefresh.push(() => {
      const { feltColor } = this.settings.appearance;
      const solid = this.currentDesk() === 0;
      family = palette.find(option => option.shades.includes(feltColor) || option.legacyColors?.includes(feltColor)) ?? palette[0]!;
      const index = family.shades.indexOf(feltColor);
      shade = index < 0 ? 2 : index;
      familyButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(solid && palette[i] === family)));
      shadeButtons.forEach((button, i) => {
        // Show the saved legacy tint until the player explicitly picks a new one.
        const color = i === shade ? feltColor : family.shades[i]!;
        button.style.setProperty('--felt-swatch', color);
        button.setAttribute('aria-label', `${i + 1}/5 · ${color}`);
        button.setAttribute('aria-pressed', String(solid && i === shade));
      });
    });
  }
  private selectTab(index:number):void{
    if(this.tabs[index]?.hidden)index=0;
    this.pages.forEach((p,i)=>p.hidden=i!==index);
    this.tabs.forEach((b,i)=>{b.setAttribute('aria-selected',String(i===index));b.tabIndex=i===index?0:-1;});
    this.body.scrollTop=0;this.fitHeight();
  }
  private async choose(load:()=>Promise<()=>void>,kind:'cards'|'desk'='cards'):Promise<void>{const generation=++this.generation;this.pendingChoice=kind;this.status.textContent='';this.panel.setAttribute('aria-busy','true');try{const apply=await load();if(generation===this.generation)apply();}catch(e){if(generation===this.generation)this.status.textContent=e instanceof Error?e.message:String(e);}finally{if(generation===this.generation){this.pendingChoice=undefined;this.panel.removeAttribute('aria-busy');}}}
  private selectFelt(color?: string):void{
    // A direct color choice supersedes any numbered cloth still loading.
    if(this.pendingChoice==='desk'){this.generation++;this.pendingChoice=undefined;this.panel.removeAttribute('aria-busy');}
    this.status.textContent='';
    const catalog = this.ui?.staticDesks;
    const restricted = catalog?.forcedFeltByLayout?.[this.settings.appearance.layout];
    this.settings.updateAppearance({
      ...(restricted ? {} : {style:'solid' as const}),
      ...(catalog?.limitedDeskIds ? {limitedDeskId:0} : {}),
      feltColor:color ?? this.settings.appearance.feltColor,
    });
  }
  private currentDesk(): number {
    return effectiveDeskId(renderedTableAppearance(this.root,this.settings), this.settings.deskType, this.ui?.staticDesks);
  }
  private refresh():void{
    this.appearanceRefresh.forEach(refresh=>refresh());
    // Legacy tables also retain the quick-bet mode and ratio controls.
    this.tabs[1]!.hidden=false;
    this.submitModes.forEach((b,i)=>b.setAttribute('aria-pressed',String(this.settings.tableSliderSubmit===(i===0?'release':'confirm'))));
    const selected = this.currentDesk();
    this.desks.forEach(b=>b.setAttribute('aria-pressed',String(!b.hidden && Number(b.dataset.deskId) === selected)));
    this.cards.forEach((b,i)=>b.setAttribute('aria-pressed',String(i+1===this.settings.pokerCardType)));
    this.modes.forEach((b,i)=>b.setAttribute('aria-pressed',String(i+1===this.settings.shortCutMode)));
    this.refreshSwitches.forEach(refresh => refresh());
    // 修改底池比例时复用按钮节点，保留焦点。
    if(this.shortcuts.children.length!==this.settings.shortCuts.length){
      this.shortcuts.replaceChildren(...this.settings.shortCuts.map((_,i)=>{
        const b=element('button','mx-settings-shortcut');b.type='button';
        b.append(element('span','mx-settings-pot-label',()=>i18nMgr.Get('adaptation20005')),element('span','mx-settings-pot-ratio'));
        b.onclick=()=>{this.selectedShortcut=i;this.refresh();};return b;
      }));
    }
    this.settings.shortCuts.forEach((cut,i)=>{
      const b=this.shortcuts.children[i]!;
      b.setAttribute('aria-pressed',String(i===this.selectedShortcut));
      b.querySelector('.mx-settings-pot-ratio')!.textContent=cut.name;
    });
    const percent=Math.round((this.settings.shortCuts[this.selectedShortcut]?.percent??0.5)*100);
    this.slider.value=String(percent);this.ratio.textContent=`${percent}%`;
    this.slider.setAttribute('aria-valuetext',this.ratio.textContent);
    const progress=(Number(this.slider.value)-10)/90;
    this.range.style.setProperty('--ratio-position',`calc(${progress*100}% + ${(0.5-progress)*config.layout.thumbWidth} * var(--settings-unit))`);
    this.fitHeight();
  }
  onFrameResize(width:number,height:number):void{
    // 短横屏同时限制缩放，给固定区下方保留可操作的滚动空间。
    this.frameHeight=height;
    const scale=Math.min(width/config.layout.screenWidth,config.layout.maxScale,(height-config.layout.heightGap)/config.layout.minimumHeight);
    const panelWidth=Math.min(width-config.layout.widthGap,config.layout.designWidth*scale);
    this.panelHeight=Math.min(height-config.layout.heightGap,panelWidth*config.layout.designHeight/config.layout.designWidth);
    this.root.style.setProperty('--dialog-width',`${panelWidth}px`);
    this.root.style.setProperty('--settings-unit',`${panelWidth/config.layout.unitWidth}px`);
    this.fitHeight();
  }
  private fitHeight():void {
    if(!this.frameHeight||this.root.hidden)return;
    const compact=false;
    this.panel.dataset.compact=String(compact);
    this.panel.style.height=compact?'auto':`${this.panelHeight}px`;
    this.root.dataset.short='false';
    const fixed=this.panel.offsetHeight-this.body.clientHeight;
    this.root.dataset.short=String(fixed+this.body.scrollHeight>this.frameHeight-config.layout.heightGap);
  }
  open():void{
    this.ui?.prepareDeckPreviews?.();
    this.focus=document.activeElement instanceof HTMLElement?document.activeElement:undefined;
    this.root.hidden=false;this.selectTab(0);this.tabs[0]?.focus({preventScroll:true});
  }
  close():void{this.generation++;this.pendingChoice=undefined;this.panel.removeAttribute('aria-busy');this.root.hidden=true;this.focus?.focus({preventScroll:true});}
  destroy():void{this.generation++;this.off.forEach(off=>off());this.root.remove();}
}
