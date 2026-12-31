import type { TableSnapshot } from '../../../../../core/types.js';
import { i18nLabel } from '../../../../../i18n/i18nLabel.js';
import { i18nMgr } from '../../../../../i18n/i18nMgr.js';
import { componentBox } from '../../ComponentBox.js';
import { element } from '../../dom.js';
import { SpriteAtlas } from '../../SpriteAtlas.js';
import { handVisibilityLayout } from '../../layouts/hand-visibility-layout.js';
import config from './config.json' with {type:'json'};

/** A local display preference; card values and public showdown selection stay intact. */
export class HandVisibilityView {
  readonly root=componentBox(element('button','mx-hand-visibility mx-settlement-watch-button'),config);
  private title=element('span','mx-settlement-watch-title');
  private context='';
  private covered=false;
  constructor(private changed:(covered:boolean)=>void){
    this.root.type='button';
    const background=element('span','mx-settlement-watch-bg');
    SpriteAtlas.paint(background,config.paths.background);
    this.root.append(background,this.title);
    this.root.hidden=true;
    this.root.onclick=()=>{
      this.covered=!this.covered;
      this.refreshLabel();
      this.changed(this.covered);
    };
  }
  render(state:TableSnapshot):boolean {
    const player=state.players.find(p=>p.seat===state.mySeat);
    const available=!!state.mySeat&&!!player?.cards.some(card=>card>0);
    const context=JSON.stringify([state.roomID,state.matchID,state.mySeat,player?.userRid,state.handNum]);
    if(context!==this.context||!available)this.covered=false;
    this.context=context;
    this.root.hidden=!available;
    this.refreshLabel();
    return this.covered;
  }
  setCovered(covered:boolean):void {
    if(this.covered===covered)return;
    this.covered=covered;
    this.refreshLabel();
  }
  private refreshLabel():void {
    i18nLabel.bind(this.title,()=>this.covered?i18nMgr.Get('MX_OpenHand',[],'打开手牌'):i18nMgr.Get('MX_CoverHand',[],'盖住手牌'));
    this.root.setAttribute('aria-pressed',String(this.covered));
  }
  place(frame:DOMRect,navigation:DOMRect,watchRoot:HTMLElement,obstacles:readonly DOMRect[]):void {
    watchRoot.style.removeProperty('translate');
    watchRoot.style.removeProperty('--mx-watch-height');
    watchRoot.style.removeProperty('row-gap');
    this.root.style.removeProperty('--mx-watch-height');
    if(this.root.hidden)return;
    this.root.style.removeProperty('left');
    this.root.style.removeProperty('top');
    const button=this.root.getBoundingClientRect();
    const watch=watchRoot.getBoundingClientRect();
    const dockRight=!!this.root.closest('.mx-game[data-skin-family="fishbase"] .mx-table[data-orientation="portrait"]');
    const point=handVisibilityLayout({frame,navigation,watch,button,obstacles,dockRight});
    if(point.compactHeight!==undefined){
      this.root.style.setProperty('--mx-watch-height',point.compactHeight+'px');
      watchRoot.style.setProperty('--mx-watch-height',point.compactHeight+'px');
      watchRoot.style.rowGap='3px';
    }
    if(point.watchY!==undefined){
      // The purchase group is bottom anchored, so its top changes when compacted.
      watchRoot.style.translate=`0 ${point.watchY-watchRoot.getBoundingClientRect().top}px`;
    }
    this.root.style.left=`${point.x-frame.left}px`;
    this.root.style.top=`${point.y-frame.top}px`;
  }
  destroy():void {this.root.remove();}
}
