import { chipLabel } from './ChipLabel.js';
import { duringInput, inputKind, step } from '../../../core/InputDiagnostics.js';
import { observeInput } from './input-observer.js';
import { ActionButton } from './components/ActionButton/ActionButton.js';
import { SeatCountdownView } from './components/SeatCountdownView/SeatCountdownView.js';
import { SliderBetGesture } from './SliderBetGesture.js';
import defaultSettings, { TexasGamePersonalSettings } from '../../../data/TexasGamePersonalSettings.js';
import { ShortcutBet } from '../../../logic/ShortcutBet.js';
import { i18nLabel } from '../../../i18n/i18nLabel.js';
import { i18nMgr } from '../../../i18n/i18nMgr.js';
import { ChipFormatter } from '../../../logic/ChipFormatter.js';
import type { Action, TableSnapshot } from '../../../core/types.js';
import { element as node } from './dom.js';
import { AutoOperationView } from './components/AutoOperationView/AutoOperationView.js';
import { SpriteAtlas } from './SpriteAtlas.js';
import type { TableConfirmDialog } from './components/TableConfirmDialog/TableConfirmDialog.js';
/** Fixed-size operation track. Editing never overlays cards or resizes the table. */
export class ActionControls {
  readonly root = node('section', 'mx-operation');
  private foldCountdown=new SeatCountdownView(true);
  private quick = node('div','mx-operation-quick');
  private quickSignature='';
  private offSettings: () => void;
  private row = node('div', 'mx-operation-row');
  private editor = node('div', 'mx-raise-editor');
  private addTime = node('button','mx-add-time',()=>i18nMgr.Get('MX_AddTime',[],'加时'));
  private addTimeCurrency = node('span','mx-add-time-diamond');
  private auto: AutoOperationView;
  private amount = node('output', 'mx-raise-amount');
  private percent = node('span', 'mx-raise-percent');
  private raiseValue = node('span', 'mx-raise-value');
  private range = node('input', 'mx-raise-range');
  private confirmLabel = () => i18nMgr.Get('UITexas_confirm', [], '确定');
  private confirm = node('button', 'mx-raise-confirm', this.confirmLabel);
  private confirmValue = node('span', 'mx-raise-confirm-value');
  private buttons = new Map<Action, HTMLButtonElement>();
  private state?: TableSnapshot;
  private mode: 'actions' | 'raise' = 'actions';
  private key = '';
  private gesture = new SliderBetGesture();
  private offAccount: () => void;
  private submitted?: { key: string; action: Action };
  private offSubmit: () => void;
  private offAppearance: () => void;
  private busy = false;
  private disposed = false;
  private accountGeneration = 0;
  private opScale = 0.2;
  private readonly input = observeInput(this.root,this.buttons,()=>this.inputState());
  private inputState() {
    const s=this.state;
    return (this.busy?2:0) | (this.submitted?.key===this.key?4:0) | (this.mode==='raise'?8:0) |
      (s?.mySeat && s.actingSeat===s.mySeat?16:0) | (s?.actions.length?32:0);
  }
  constructor(
    private command: (action: Action, amount?: number) => Promise<void>,
    paint: (node: HTMLElement, path: string) => void,
    private confirmDialog: TableConfirmDialog,
    private addTimeCommand?:()=>Promise<void>,
    private settings: TexasGamePersonalSettings = defaultSettings,
    private readonly onSliderTick?: () => void,
    private readonly sliderAllInLabel?: string,
  ) {
    this.auto=new AutoOperationView((action,amount)=>this.submit(action,amount));
    this.offAccount=this.settings.on(TexasGamePersonalSettings.ACCOUNT_CHANGE,()=>{this.input.journal.reset();this.accountGeneration++;this.cancelDrag();this.mode='actions';this.state=undefined;this.busy=false;this.submitted=undefined;this.refresh();});
    const refreshSlider = () => {
      this.cancelDrag();
      this.refresh();
    };
    this.offSubmit = this.settings.on(TexasGamePersonalSettings.SLIDER_SUBMIT_CHANGE, refreshSlider);
    this.offAppearance = this.settings.on(TexasGamePersonalSettings.APPEARANCE_CHANGE, refreshSlider);
    this.offSettings=this.settings.on(TexasGamePersonalSettings.SHORTCUTS_CHANGGE,()=>this.refresh());
    i18nLabel.bind(this.root, () => i18nMgr.Get("MX_TableActions", [], "牌桌操作"), 'aria-label');
    for (const [action, label] of [
      ['fold', "UITexas_fold"],
      ['check', "UITexas_check"],
      ['call', "UITexas_call"],
      ['raise', "adaptation10045"],
      ['allin', "adaptation30074"],
      ['straddle', "UITexas_straddle"],
    ] as const) {
      const b=ActionButton.create(action,action==='fold'?undefined:()=>i18nMgr.Get(label),paint);
      if(action==='fold'){b.replaceChildren(node('span','mx-fold-label',()=>i18nMgr.Get(label)),this.foldCountdown.root);}
      this.buttons.set(action, b);
      this.row.append(b);
      b.onclick = () => {
        if (action === 'raise') {
          const ticket=this.input.journal.handle(inputKind(action),this.inputState());
          this.mode = 'raise';
          this.range.value = '0';
          this.amount.classList.add('mx-raise-initial');
          this.refresh();
          this.range.focus();
          ticket.finish(this.editor.hidden?25:0);
        } else if (action === 'fold' && this.state?.actions.includes('check')) {
          const ticket=this.input.journal.handle(inputKind(action),this.inputState());
          this.confirmDialog.open({
            owner: 'fold',
            title: () => i18nMgr.Get('adaptation20037', [], '确定弃牌？'),
            message: () => i18nMgr.Get('adaptation20038', [], '你可以让牌而不需要任何筹码'),
            cancel: () => i18nMgr.Get('adaptation10315', [], '让牌'),
            commit: () => i18nMgr.Get('adaptation10047', [], '弃牌'),
            onCancel: () => { void this.submit('check'); },
            onCommit: () => { void this.submit('fold'); },
          });
          ticket.finish(this.confirmDialog.root.hidden?25:0);
        } else
          void this.submit(action, action === 'allin' ? this.state?.betting?.allIn : undefined);
      };
    }
    const cancel = node('button', 'mx-operation-cancel', () => i18nMgr.Get("Wallet_Cancel", [], "取消"));
    cancel.type = 'button';
    cancel.onclick = () => this.close();
    const track = node('label', 'mx-raise-track');
    SpriteAtlas.paint(track,'raiseTrack');
    SpriteAtlas.paint(this.amount,'raiseBubble');
    const chip=node('span','mx-raise-chip');SpriteAtlas.paint(chip,'chip');
    this.amount.append(this.percent,chip,this.raiseValue);
    track.append(this.amount, this.range);
    this.editor.append(cancel, track, this.confirm);
    this.range.type = 'range';
    this.range.min = '0';
    this.range.step = '1';
    i18nLabel.bind(this.range, () => i18nMgr.Get("MX_RaiseAmount", [], "加注金额"), 'aria-label');
    this.range.onpointerdown = e => {
      if (e.button !== 0 || this.mode !== 'raise' || this.busy || !this.gesture.begin(e.pointerId,this.key,this.range.value)) return;
      e.preventDefault();
      this.range.focus({preventScroll:true});
      this.range.setPointerCapture(e.pointerId);
      this.root.classList.add('mx-raise-dragging');
      this.updateSliderPointer(e.clientY);
    };
    this.range.onpointermove = e => {
      if(!this.gesture.owns(e.pointerId))return;
      e.preventDefault();
      this.gesture.move(e.pointerId);
      const previous = this.range.value;
      this.updateSliderPointer(e.clientY);
      if (this.range.value !== previous) this.onSliderTick?.();
    };
    this.range.onpointercancel = this.range.onlostpointercapture = e => {
      if (this.gesture.owns(e.pointerId)) this.cancelDrag();
    };
    this.range.onpointerup = e => {
      if (!this.gesture.owns(e.pointerId)) return;
      this.updateSliderPointer(e.clientY);
      this.root.classList.remove('mx-raise-dragging');
      const completed=this.gesture.finish(e.pointerId,this.key,this.range.value);
      if (!completed || this.mode !== 'raise' || this.settings.tableSliderSubmit !== 'release') return;
      const selection = this.selection();
      if (selection) void this.submit(selection.action, selection.amount);
    };
    this.range.onblur=()=>this.cancelDrag();
    this.range.oninput = () => { this.amount.classList.remove('mx-raise-initial'); this.updateAmount(); };
    const thumb=node('span','mx-raise-thumb');SpriteAtlas.paint(thumb,'raiseThumb');track.append(thumb);
    this.confirm.type = 'button';
    this.confirm.append(this.confirmValue);
    SpriteAtlas.paint(this.confirm,'raise');
    this.confirm.onclick = () => {
      if(this.mode!=='raise')return;
      const selection = this.selection();
      if (selection) void this.submit(selection.action, selection.amount);
    };
    this.addTime.type='button';
    SpriteAtlas.paint(this.addTime,'operationExtra');
    const clock=node('span','mx-add-time-clock');SpriteAtlas.paint(clock,'addTimeClock');
    const duration=node('span','mx-add-time-duration','+30s');
    const cost=node('span','mx-add-time-cost');
    this.addTime.replaceChildren(node('span','mx-add-time-line'),node('span','mx-add-time-line'));
    this.addTime.children[0]!.append(clock,duration);
    this.addTime.children[1]!.append(this.addTimeCurrency,cost);
    this.addTime.onclick=()=>{if(!this.busy&&this.state?.canAddTime&&this.addTimeCommand)void this.addTimeCommand();};
    this.root.append(this.auto.root,this.quick,this.row, this.editor, this.addTime);
    this.root.onkeydown = (e) => {
      if (e.key === 'Escape' && !this.busy) {
        e.preventDefault();
        this.close();
      }
    };
    this.root.onclick = (e) => {
      if (!this.busy && this.mode === 'raise' && (e.target === this.root || e.target === this.editor)) this.close();
    };
    this.refresh();
  }
  private close() {
    this.cancelDrag();
    const previousMode = this.mode;
    this.mode = 'actions';
    this.refresh();
    this.buttons.get(previousMode === 'raise' ? 'raise' : 'fold')?.focus();
  }
  private updateSliderPointer(clientY:number):void {
    // Screen coordinates already include CSS zoom/transform and work on older mobile WebKit.
    const rect=this.range.getBoundingClientRect();
    if(rect.height<=0)return;
    const thumb=this.range.parentElement?.querySelector('.mx-raise-thumb')?.getBoundingClientRect();
    const inset=Math.min(rect.height/2-0.5,(thumb?.height??0)/2);
    const progress=Math.max(0,Math.min(1,(rect.bottom-inset-clientY)/(rect.height-2*inset)));
    this.range.value=String(Math.round(progress*Number(this.range.max)));
    this.amount.classList.remove('mx-raise-initial');
    this.updateAmount();
  }
  private selection(): { action: Action; amount: number } | undefined {
    const b = this.state?.betting;
    if (!b) return;
    const steps = Math.floor((b.max - b.min) / b.step),
      index = Number(this.range.value);
    if (index > steps && b.allIn !== undefined && this.state?.actions.includes('allin'))
      return { action: 'allin', amount: b.allIn };
    return { action: 'raise', amount: b.min + Math.min(index, steps) * b.step };
  }
  private updateAmount() {
    const v = this.selection();
    if (!v) return;
    const fraction = Number(this.range.value) / Math.max(1, Number(this.range.max));
    const percent = Math.round(fraction * 100);
    this.range.parentElement?.style.setProperty('--mx-raise-fraction', String(fraction));
    this.range.parentElement?.style.setProperty('--mx-raise-progress', `${percent}%`);
    // A rounded 100% is not necessarily the server's ALLIN action.
    const warning = v.action === 'allin' ? this.sliderAllInLabel : undefined;
    if (this.editor.hasAttribute('data-all-in') !== !!warning) {
      this.editor.toggleAttribute('data-all-in', !!warning);
      i18nLabel.bind(this.confirm, warning ? () => warning : this.confirmLabel);
    }
    this.percent.textContent = warning ?? `${percent}%`;
    chipLabel(this.raiseValue,ChipFormatter.format(v.amount, this.state?.smallBlind, this.state?.showBB));
    this.range.setAttribute('aria-valuetext', `${percent}% ${v.action === 'allin' ? i18nMgr.Get('adaptation30074', [], '全下') : i18nMgr.Get('adaptation10045', [], '加注')} ${this.raiseValue.textContent}`);
    this.confirmValue.textContent = this.raiseValue.textContent;
  }
  private async submit(action: Action, amount?: number) {
    const ticket=this.input.journal.handle(inputKind(action),this.inputState());
    const deadline=this.state?.countdowns?.find(c=>c.seat===this.state?.mySeat)?.deadline;
    if (this.disposed || this.busy || this.submitted?.key===this.key || !this.state?.actions.includes(action) || (deadline && deadline<=Date.now()/1000)) {
      ticket.finish(this.disposed?6:this.busy?7:this.submitted?.key===this.key?8:!this.state?.actions.includes(action)?9:10);
      return;
    }
    ticket.mark(step.submit);
    this.cancelDrag();
    const generation=this.accountGeneration;
    this.submitted={key:this.key,action};
    this.busy = true;
    this.mode = 'actions';
    this.refresh();
    try {
      await duringInput(ticket,()=>this.command(action, amount));
      if(!(ticket.flags & step.sent))ticket.finish(26);
    } catch(error) {
      ticket.finish(22);
      if(generation===this.accountGeneration)this.submitted=undefined;
      throw error;
    } finally {
      if (!this.disposed && generation===this.accountGeneration) {
        this.busy = false;
        this.refresh();
      }
    }
  }
  render(state: TableSnapshot) {
    const key = `${state.roomID}:${state.matchID}:${state.handNum}:${state.betting?.id ?? state.actions.join(',')}`;
    if(state.presentation==='sync'&&state.revision!==this.state?.revision)this.submitted=undefined;
    if (key !== this.key) {
      this.confirmDialog.close('fold');
      this.cancelDrag();
      this.mode = 'actions';
      this.range.value = '0';
      this.key = key;
    }
    this.state = state;
    if (!state.actions.includes('fold') || !state.actions.includes('check')) this.confirmDialog.close('fold');
    this.root.hidden = !state.mySeat;
    if (!state.actions.includes('raise') && this.mode === 'raise') {
      this.cancelDrag();
      this.mode = 'actions';
    }
    this.refresh();
  }
  cancelDrag(): void {
    this.gesture.cancel();
    this.root.classList.remove('mx-raise-dragging');
  }
  setScale(scale: number): void {
    if(scale!==this.opScale)this.cancelDrag();
    this.opScale = scale;
    const css = this.root.style;
    css.setProperty('--mx-op-button-size', `${ActionButton.config.w * scale}px`);
    css.setProperty('--mx-op-button-height', `${ActionButton.config.h * scale}px`);
    css.setProperty('--mx-fold-timer-scale',String(ActionButton.config.foldTimerSize*scale/ActionButton.config.timerDesignSize));
    css.setProperty('--mx-op-scale', String(scale));
    css.setProperty('--mx-raise-width', `${146*scale}px`);
    css.setProperty('--mx-raise-height', `${833*scale}px`);
    css.setProperty('--mx-raise-bubble-width', `${530*scale}px`);
    css.setProperty('--mx-raise-bubble-height', `${154*scale}px`);
    css.setProperty('--mx-raise-info-offset', `${502.108*scale}px`);
    css.setProperty('--mx-raise-font-size', `${60*scale}px`);
    css.setProperty('--mx-raise-chip-size', `${58*scale}px`);
    css.setProperty('--mx-raise-thumb-height', `${50*scale}px`);
    css.setProperty('--mx-raise-confirm-offset', `${521*scale}px`);
    css.setProperty('--mx-raise-confirm-font', `${40*scale}px`);
    css.setProperty('--mx-op-fold-size', `${ActionButton.config.foldTimerSize * scale}px`);
    css.setProperty('--mx-op-fold-x', `${-267.53 * scale}px`);
    css.setProperty('--mx-op-main-x', `${275.647 * scale}px`);
    css.setProperty('--mx-op-upper-y', `${200 * scale}px`);
    css.setProperty('--mx-op-straddle-y', `${155.812 * scale}px`);
    css.setProperty('--mx-op-auto-gap', `${500 * scale}px`);
    css.setProperty('--mx-op-quick-width', `${144 * scale}px`);
    css.setProperty('--mx-op-quick-height', `${143 * scale}px`);
    css.setProperty('--mx-op-quick-font', `${20*scale}px`);
    css.setProperty('--mx-op-quick-ratio-font', `${40*scale}px`);
    css.setProperty('--mx-op-quick-value-font', `${34*scale}px`);
  }
  private refresh() {
    this.root.dataset.mode = this.mode;
    this.root.dataset.sliderSubmit = this.settings.tableSliderSubmit;
    const submittedAction=this.submitted?.key===this.key?this.submitted.action:undefined;
    const items = this.state ? ShortcutBet.calculate(this.settings.tableShortcuts,this.state) : [];
    const layout: Record<number, readonly [number, number][]> = {
      1:[[-190,370]],2:[[-190,370],[190,370]],3:[[-250,300],[0,395],[250,300]],
      4:[[-300,240],[-120,370],[120,370],[300,240]],
      5:[[-350,240],[-190,370],[0,395],[190,370],[350,240]],
    };
    const signature=JSON.stringify([this.key,this.accountGeneration,items,this.state?.smallBlind,this.state?.showBB]);
    if(signature!==this.quickSignature){
    this.quickSignature=signature;this.quick.replaceChildren();
    for(const [index,item] of items.entries()){
      const button=node('button','mx-quick-bet');button.type='button';
      const surface=node('span','mx-quick-design-surface');
      const bg=node('span','mx-quick-bg');SpriteAtlas.paint(bg,'betPercent');
      const ratio=node('span','mx-quick-ratio');
      const title=node('span','mx-quick-title',()=>i18nMgr.Get('adaptation20005',[],'底池'));
      const valueBg=node('span','mx-quick-value-bg');SpriteAtlas.paint(valueBg,'betValue');
      const value=node('span','mx-quick-value');
      i18nLabel.bind(ratio,()=>item.label);
      chipLabel(value,()=>item.action==='allin'?'allin':ChipFormatter.format(item.amount,this.state?.smallBlind,this.state?.showBB));
      button.append(bg,surface,title,ratio,valueBg,value);
      button.dataset.slot=String(items.length===3?index+1:index);
      const point=layout[items.length]?.[index];
      if(point){
        button.style.left=`calc(50% + var(--mx-quick-${items.length}-${index}-x, calc(${point[0]}px * var(--mx-op-scale,.2))))`;
        button.style.top=`calc(50% - var(--mx-quick-${items.length}-${index}-y, calc(${point[1]}px * var(--mx-op-scale,.2))))`;
      }
      button.onclick=()=>{
        if(button.parentElement!==this.quick||this.quick.hidden||this.mode!=='actions')return;
        void this.submit(item.action,item.amount);
      };
      this.quick.append(button);
    }
    }
    this.quick.hidden=!this.quick.childElementCount||this.busy||!!submittedAction;
    const s = this.state,
      b = s?.betting,
      actions = submittedAction ? [] : s?.actions ?? [];
    const canRaise = !!b && b.step > 0 && b.max >= b.min && actions.includes('raise');
    this.row.dataset.allinSecondary = String(actions.includes('allin') && (actions.includes('check') || actions.includes('call')) && !canRaise);
    this.buttons.forEach((button, action) => {
      button.hidden =
        !actions.includes(action) ||
        (action === 'check' && actions.includes('call')) ||
        (action === 'raise' && !canRaise) ||
        (action === 'allin' && (canRaise || !b?.allIn));
      if (action === 'call') chipLabel(button, () => `${i18nMgr.Get("UITexas_call")}\n${ChipFormatter.format(b?.call ?? 0, s?.smallBlind, s?.showBB)}`);
      if (action === 'straddle') chipLabel(button, () => `${i18nMgr.Get('UITexas_straddle',[],'抓')}\n${ChipFormatter.format(b?.straddle??0,s?.smallBlind,s?.showBB)}`);
    });
    if (canRaise && b) {
      this.range.max = String(
        Math.floor((b.max - b.min) / b.step) +
          (actions.includes('allin') && b.allIn !== undefined ? 1 : 0),
      );
      this.updateAmount();
    }
    this.row.hidden = !actions.length;
    this.editor.hidden = this.mode !== 'raise';
    this.addTime.hidden=!s?.canAddTime||!actions.length||!this.addTimeCommand;
    if(s?.canAddTime){
      const currencyPath=SpriteAtlas.sourcePath(s.privateUc?'emojiUc':'recordDiamond');
      if(this.addTimeCurrency.dataset.sprite!==currencyPath)SpriteAtlas.paint(this.addTimeCurrency,currencyPath);
      this.addTime.setAttribute('aria-label',`${i18nMgr.Get('MX_AddTime',[],'加时')} +30s ${s.addTimeCost??0}`);
      const price=this.addTime.querySelector('.mx-add-time-cost');if(price)price.textContent=String(s.addTimeCost??0);
      const line=this.addTime.children[1] as HTMLElement;line.hidden=!!s.privateUc&&(s.addTimeCost??0)===0;
    }
    this.root
      .querySelectorAll<HTMLButtonElement | HTMLInputElement>('button,input')
      .forEach((e) => (e.disabled = (this.busy && !this.auto.root.contains(e)) ||
        (this.mode === 'raise' && e === this.buttons.get('raise'))));
    this.foldCountdown.render(s&&actions.includes('fold')&&!s.handEnded&&!this.busy?s.countdowns?.find(c=>c.seat===s.mySeat):undefined);
    // Close the current turn immediately, including before an acknowledgement or broadcast.
    if(s)this.auto.render(s,submittedAction);
    else this.auto.root.hidden=true;
    this.root.dataset.pending = String(this.busy);
  }
  destroy() {
    this.input.destroy();
    this.offSettings();
    this.offSubmit();
    this.offAppearance();
    this.offAccount();
    this.cancelDrag();
    this.auto.destroy();
    this.foldCountdown.destroy();
    this.disposed = true;
    this.root.remove();
  }
}
