import config from './config.json';
import { handValueTypeToString, type HandValueType } from '../../../../../logic/HandValueType.js';
import { localFrame } from '../../LocalFrame.js';
import { SeatEffectView } from '../SeatEffectView/SeatEffectView.js';
import type { SeatEffects } from '../../../effects/SeatEffects.js';
import { SeatPositionMotion, type SeatPositionMode } from '../../SeatPositionMotion.js';
import { BindingScope } from '../../../../../binding/BindingScope.js';
import { bindEvent } from '../../../../../binding/bindEvent.js';
import { SeatData, type SeatState } from '../../../../../data/SeatData.js';
import { element, place } from '../../dom.js';
import { SpriteAtlas } from '../../SpriteAtlas.js';
import { SeatBetView } from '../SeatBetView/SeatBetView.js';
import type { TableUiConfig } from '../../../../../ui/TableUiConfig.js';
import { SeatIdentityView } from '../SeatIdentityView/SeatIdentityView.js';
import { HandCardsView } from '../HandCardsView/HandCardsView.js';
import type { SeatPlacement } from '../../../../../ui/TableLayout.js';
export type { SeatPlacement } from '../../../../../ui/TableLayout.js';
import type { SeatComponent } from '../../../../../ui/Components.js';
import { sameSeatPlacement, sameSeatRenderState } from '../../SeatRenderState.js';
export type { SeatComponent } from '../../../../../ui/Components.js';
export class SeatView implements SeatComponent {
  readonly root = element('article', 'mx-seat');
  readonly frame=localFrame(this.root,config.w,config.h,config.anchor.x,config.anchor.y);
  private position = new SeatPositionMotion(this.root);
  private actionRoot=element('div','mx-seat-action');
  private actionPosition=new SeatPositionMotion(this.actionRoot);
  private actionUnit=0;
  private identity: SeatIdentityView;
  private cards: HandCardsView;
  private bet: SeatBetView;
  private betRoot = element('div', 'mx-seat-bets');
  private betPosition = new SeatPositionMotion(this.betRoot);
  private dealer = element('span', 'mx-dealer');
  private bindings = new BindingScope(this);
  private previous?: SeatState;
  private placement?: SeatPlacement;
  private handCovered=false;
  private effects: SeatEffectView;
  constructor(data: SeatData, originDelta: (group: HTMLElement) => { x: number; y: number }, effects?: SeatEffects, chipArt?: TableUiConfig['chipArt'], avatarWinnerBadge = false, animateDeal = true) {
    this.bet = new SeatBetView(chipArt);
    this.root.dataset.seat = String(data.id);
    this.betRoot.dataset.seat = String(data.id);
    localFrame(this.betRoot,config.w,config.h,config.anchor.x,config.anchor.y);
    this.actionRoot.dataset.seat=String(data.id);
    this.identity = new SeatIdentityView(data.id, avatarWinnerBadge);
    place(this.identity.root,config.identity.x,config.identity.y);
    this.cards = new HandCardsView(originDelta, animateDeal);
    SpriteAtlas.paint(this.dealer, config.paths.dealer);
    this.root.append(this.identity.root, this.cards.root, this.bet.root, this.dealer);
    this.effects = new SeatEffectView(data.id, this.root, effects,this.actionRoot, avatarWinnerBadge);
    this.bindings.bind({ seat: data });
  }
  @bindEvent(SeatData.CHANGE, 'seat')
  private onSeat(state: SeatState): void {
    const old = this.previous;
    if (sameSeatRenderState(old, state)) { this.previous = state; return; }
    this.root.classList.toggle('mx-seat-mine', state.mine);
    this.root.classList.toggle('mx-seat-hand-covered',state.mine&&this.handCovered);
    this.root.classList.toggle('mx-seat-acting', !!state.acting);
    this.root.classList.toggle('mx-seat-has-cards', !!state.player?.cards.length);
    this.root.classList.toggle('mx-empty-seat', !state.player);
    this.root.classList.toggle('mx-seat-revealed',!state.mine&&!!state.player?.cards.some(card=>card>0));
    this.root.setAttribute('role',state.player?'group':'button');
    this.root.setAttribute('aria-label',state.player?`座位 ${this.root.dataset.seat}`:`空座 ${this.root.dataset.seat}`);
    this.root.tabIndex=state.player?-1:0;
    const handType = state.player?.settlement?.handValueType ?? state.player?.settlement?.win?.handValueType;
    if (!state.mine && handType && state.player?.cards.length && state.player.cards.every(card => card > 0)) {
      this.cards.root.dataset.revealedHandType = handValueTypeToString(handType as HandValueType);
    } else delete this.cards.root.dataset.revealedHandType;
    this.identity.render(state, old);
    this.bet.render(state);
    this.dealer.hidden = !state.dealer;
    // Unrelated pot/operator changes must not restart an existing card animation.
    if (
      !old ||
      state.presentation === 'sync' ||
      state.handNum !== old.handNum ||
      state.player?.userRid !== old.player?.userRid ||
      old.mine !== state.mine ||
      old.player?.folded !== state.player?.folded ||
      old.player?.cards.join() !== state.player?.cards.join()
    )
      this.cards.render(state, old);
    this.cards.emphasize(state);
    this.cards.selection(state);
    this.effects.render(state);
    this.previous = state;
  }
  place(p: SeatPlacement, mode: SeatPositionMode = 'static'): void {
    if (mode === 'update' && sameSeatPlacement(this.placement, p)) return;
    for(const key of Object.keys(this.placement?.styles??{})){this.root.style.removeProperty(key);this.bet.root.style.removeProperty(key);}
    for(const [key,value] of Object.entries(p.styles??{})){this.root.style.setProperty(key,value);this.bet.root.style.setProperty(key,value);}
    this.root.classList.toggle('mx-seat-new-backs',!!p.styles?.['--mx-new-back-x']);
    this.placement = { ...p };
    this.position.place(p, mode);
    if(this.betRoot.parentElement)this.betPosition.place(p,mode);
    if(this.actionUnit)this.actionPosition.place({
      x:(p.x+(config.identity.x-config.w*config.anchor.x)*p.scale)*this.actionUnit,
      y:(p.y+(config.identity.y-config.h*config.anchor.y)*p.scale)*this.actionUnit,
      scale:p.scale*this.actionUnit,
    },mode);
    this.root.dataset.scale = String(p.scale);
    this.root.style.setProperty('--mx-seat-world-x',`${p.x}px`);
    this.root.style.setProperty('--mx-seat-world-y',`${p.y}px`);
    this.root.style.setProperty('--mx-seat-local-scale',String(p.scale));
    this.betRoot.style.setProperty('--mx-seat-local-scale',String(p.scale));
    this.root.dataset.edge = p.edge;
    for (const layer of [this.root, this.actionRoot]) {
      layer.classList.toggle('mx-spectator-hand', p.spectatorHandLeft !== undefined);
      if (p.spectatorHandLeft !== undefined) layer.style.setProperty('--mx-spectator-hand-left', p.spectatorHandLeft + 'px');
    }
    this.root.dataset.microphoneSide = p.microphoneSide ?? (p.edge==='left'?'left':'right');
    this.root.style.setProperty('--mx-hero-avatar-drop',`${(p.y-(p.controlsY??p.y))/p.scale}px`);
    place(this.cards.root, config.identity.x+p.cardsX, config.identity.y+p.cardsY);
    this.cards.setSpread(p.handSpread,p.backHandSpread);
    // A deal or fold in flight has a translation measured in the old frame.
    if (mode === 'static' && this.previous && this.cards.root.getAnimations().length) {
      this.cards.render({ ...this.previous, presentation: 'sync' });
      this.cards.emphasize(this.previous);
    }
    this.cards.root.style.setProperty('--card-scale', String(p.cardScale));
    place(this.dealer, config.identity.x+p.dealerX, config.identity.y+p.dealerY);
    this.bet.root.toggleAttribute('data-lower-side', !!p.lowerSideBet);
    this.bet.place(config.identity.x+p.betX, config.identity.y+p.betY, p.betIconX, p.betAnchor);
    this.identity.refreshInfoLayout();
  }
  setChipArt(art: TableUiConfig['chipArt']): void {
    this.bet.setChipArt(art);
    if (this.previous) this.bet.render(this.previous);
  }
  entryActionsBounds():{avatarTop:number;returnVisible:boolean;scale:number} {
    return {avatarTop:this.identity.getAvatarBounds().top,returnVisible:!this.identity.returnButton.hidden,scale:Number(this.root.dataset.scale??1)};
  }
  setHandCovered(covered:boolean):void {
    this.handCovered=covered;
    this.root.classList.toggle('mx-seat-hand-covered',covered&&!!this.previous?.mine);
    this.cards.setCovered(covered);
  }
  sideControlsBounds():readonly DOMRect[] {
    return [...this.identity.sideControlsBounds(),
      ...Array.from(this.cards.root.children,slot=>slot.getBoundingClientRect()),
      this.dealer.getBoundingClientRect()].filter(rect=>rect.width>0&&rect.height>0);
  }
  setActionLayer(layer:HTMLElement|null,unit:number):void {
    if (this.actionUnit !== (layer ? unit : 0) || (layer && this.actionRoot.parentElement !== layer)) this.placement = undefined;
    this.actionUnit=layer?unit:0;
    this.identity.setActionLayer(layer?this.actionRoot:null);
    if(layer){
      if(this.actionRoot.parentElement!==layer)layer.append(this.actionRoot);
    }else{
      this.actionPosition.cancel();
      this.actionRoot.remove();
    }
  }
  setBetLayer(layer:HTMLElement|null):void {
    if(layer){
      if(this.betRoot.parentElement!==layer)this.placement=undefined;
      if(this.betRoot.parentElement!==layer)layer.append(this.betRoot);
      if(this.bet.root.parentElement!==this.betRoot)this.betRoot.append(this.bet.root);
    }else{
      if(this.bet.root.parentElement!==this.root)this.placement=undefined;
      if(this.bet.root.parentElement!==this.root)this.root.append(this.bet.root);
      this.betPosition.cancel();
      this.betRoot.remove();
    }
  }
  cancel(): void {
    this.effects.cancel();
    this.position.cancel();
    this.betPosition.cancel();
    this.actionPosition.cancel();
    this.cards.cancel();
  }
  destroy(): void {
    this.effects.destroy();
    this.position.cancel();
    this.betPosition.cancel();
    this.betRoot.remove();
    this.actionPosition.cancel();
    this.actionRoot.remove();
    this.bindings.destroy();
    this.cards.destroy();
    this.identity.destroy();
    this.root.remove();
  }
}
