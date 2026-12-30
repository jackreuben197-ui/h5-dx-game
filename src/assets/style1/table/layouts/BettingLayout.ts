import type { TableLayout, LayoutContentOptions } from '../../../../ui/TableLayout.js';
import type { BettingLayoutId } from '../../../../data/TexasGamePersonalSettings.js';
import type { TableSnapshot } from '../../../../core/types.js';
import { handCardCount } from '../../../../logic/HandCardCount.js';
import {adjustBettingSeats} from './betting-seat-layout.js';
import {betEdges} from './seat-bet-layout.js';
import metrics from './betting-layout.json' with {type:'json'};
/** Seated portrait betting area, shared by all table skins. The delegate retains
 * spectator, opponent and desktop geometry, including the selectable old layout. */
export class BettingLayout implements TableLayout {
  bettingLayout: BettingLayoutId = 'original';
  private bottom=0;
  private seated=false;
  private contentOrigin?: {x:number;y:number};
  constructor(private readonly base:TableLayout, private readonly minDesignHeight=600){}
  get id(){return this.base.id;}
  get compactRoomInfo(){return this.base.compactRoomInfo;}
  get elevatedActionBubbles(){return this.base.elevatedActionBubbles;}
  get elevatedBets(){return this.base.elevatedBets;}
  get unit(){return this.base.unit;}
  get width(){return this.base.width;}
  get height(){return this.base.height;}
  get suggest(){return this.base.suggest;}
  get menuScale(){return this.base.menuScale;}
  get landscape(){return this.base.landscape;}
  get origin(){return this.contentOrigin??this.base.origin;}
  resize(w:number,h:number,landscape:boolean,bottom=h-57){this.bottom=bottom;this.base.resize(w,h,landscape,bottom);}
  content(options:LayoutContentOptions){
    const content=this.base.content(options);
    this.contentOrigin=undefined;
    const center=metrics.center[this.id as keyof typeof metrics.center];
    if((options.seated??this.seated)&&!this.landscape&&this.bettingLayout!=='original'&&center){
      const {u}=this.area(),unit=u/this.unit;
      // The seated design reserves the lower 291px for betting. Center artwork
      // has its own Figma anchors, independent of that area's bottom anchor.
      const boardScale=content.board.scale??1;
      const gap=options.dual?(content.secondBoard.y-content.board.y):0;
      const boardY=center.boardTop*unit+88*boardScale;
      content.board.y=boardY-gap/2;
      content.secondBoard.y=boardY+gap/2;
      content.total.y=(center.potTop+center.potHeight/2)*unit;
      content.pool.y=center.poolY*unit;
      const boardBottom=(options.dual?content.secondBoard.y:content.board.y)+88*boardScale;
      const infoTop=Math.max(center.infoTop*unit,boardBottom+6*unit);
      content.info.y=infoTop+25.05*unit;
      Object.assign(content.styles,{
        '--mx-betting-stage-unit':`${unit}px`,
        '--mx-betting-pot-height':`${center.potHeight*unit}px`,
        '--mx-betting-pool-gap':`${center.sidePoolsGap*unit}px`,
      });
      this.contentOrigin={x:this.base.origin.x,y:boardY};
    }
    if((options.seated??this.seated)&&!this.landscape&&this.bettingLayout!=='original'&&this.id==='original'){
      const {u,top}=this.area(),unit=u/this.unit;
      const quickTop=top+(metrics.quickY-metrics.quickSize/2)*u;
      const maxBoardBottom=405.5*u+Math.max(0,quickTop-438.5*u)*.35;
      const bottom=Math.min(quickTop-33*u,maxBoardBottom)/this.unit;
      const gap=options.dual?content.secondBoard.y-content.board.y:0;
      const scale=content.board.scale??1;
      content.secondBoard.y=bottom-88*scale;
      content.board.y=content.secondBoard.y-gap;
      const boardTop=content.board.y-88*scale;
      const infoY=Math.min(300*unit,boardTop-28*unit);
      const poolY=Math.min(233*unit,infoY-42*unit);
      const totalY=Math.min(205*unit,poolY-28*unit);
      content.total.y=totalY;content.pool.y=poolY;content.info.y=infoY;
      Object.assign(content.styles,{'--mx-new-original-board-bottom':`${bottom}px`,
        '--mx-side-add-center-y':`${top+(metrics.avatarY+26)*u}px`,
        '--mx-jackpot-y':`${Math.max(138*unit,totalY-36*unit)}px`,
        '--mx-calltime-y':`${(poolY+infoY)/2}px`});
      this.contentOrigin={x:content.board.x,y:(content.board.y+content.secondBoard.y)/2};
    }
    if((options.seated??this.seated)&&!this.landscape&&this.bettingLayout!=='original'){
      const {u,top}=this.area();content.styles['--mx-side-add-center-y']=`${top+(metrics.avatarY+(this.id==='classic'?67:this.id==='original'?26:20))*u}px`;
    }
    if(!this.landscape&&this.bettingLayout!=='original'){
      const unit=this.area().u/this.unit;
      const jackpotScale=Number(content.styles['--mx-jackpot-scale']??this.suggest);
      const half=38.5*jackpotScale;
      const potHalf=content.styles['--mx-betting-pot-height']?parseFloat(content.styles['--mx-betting-pot-height'])/2:45;
      const upper=content.total.y-potHalf-8*unit-half;
      const current=parseFloat(content.styles['--mx-jackpot-y']??String(upper));
      content.styles['--mx-jackpot-y']=`${this.id==='original'?upper:Math.min(current,upper)}px`;
    }
    return content;
  }
  private active(state:TableSnapshot){return !this.landscape&&!!state.mySeat&&this.bettingLayout!=='original';}
  private area(){
    const u=Math.min(this.width*this.unit/metrics.referenceWidth,this.bottom/this.minDesignHeight);
    return {u,top:this.bottom+((this.id==='original'?0:3)-metrics.height)*u,center:this.width*this.unit/2};
  }
  positions(state:TableSnapshot,publicCardScale=1){
    this.seated=!!state.mySeat;
    const seats=this.base.positions(state,publicCardScale),p=seats.get(state.mySeat);
    if(!this.active(state)||!p)return seats;
    const centerLayout=metrics.center[this.id as keyof typeof metrics.center];
    if(centerLayout)for(const [seat,other]of seats){
      if(seat!==state.mySeat&&other.x>this.width*.2&&other.x<this.width*.8){
        const local=this.area().u/(other.scale*this.unit);
        other.y=(centerLayout.topAvatar+centerLayout.topAvatarHeight/2)*this.area().u/this.unit;
        if(this.id==='balanced'||this.id==='oval'){
          const direction=other.x<this.width/2?-1:1;
          const chipExtent=-betEdges({...other,betAnchor:'left'})[0];
          other.betAnchor=direction>0?'left':'right';
          other.betIconX=direction>0?-25:133;
          other.betX=direction*(199/2+chipExtent+13*local);
          other.betY=(22.0655-centerLayout.topAvatarHeight/2)*local;
          other.dealerX=direction*43.505*local;
          other.dealerY=(73.3083-centerLayout.topAvatarHeight/2)*local;
        }
      }
    }
    p.scale=metrics.avatarSize*this.area().u/(199*this.unit);
    const {u,top,center}=this.area(),local=(value:number)=>value*u/(p.scale*this.unit);
    // Reserve six-card strips too, keeping a gap beside the avatar and bet.
    const count=Math.max(handCardCount(state.gameType??0),2,state.players.find(p=>p.seat===state.mySeat)?.cards.length??2);
    const handWidth=metrics.cardWidth+metrics.cardSpread*(1-1/count)*metrics.cardWidth/120;
    const cardWidth=metrics.cardWidth*Math.min(1,130/handWidth);
    p.x=(center+(metrics.avatarX-220)*u)/this.unit;
    p.y=(top+metrics.avatarY*u)/this.unit;
    p.controlsY=p.y;
    p.cardsX=(center/this.unit-p.x)/p.scale;
    p.cardsY=local(metrics.cardsY-metrics.avatarY);
    p.cardScale=local(cardWidth)/120;
    p.handSpread=metrics.cardSpread;
    p.betX=local(308.574292-metrics.avatarX);
    p.betY=local(metrics.cardsY-metrics.avatarY);
    p.betAnchor='left';
    p.dealerX=local(20);p.dealerY=local(20);
    p.styles={
      '--mx-betting-hand-x':`${p.cardsX}px`,
      '--mx-betting-type-y':`${local(metrics.typeY-metrics.avatarY)}px`,
      '--mx-betting-rate-y':`${local(metrics.rateY-metrics.avatarY)}px`,
      '--mx-betting-info-y':`${local(156.83168-metrics.avatarY)}px`,
      '--mx-betting-local-unit':`${local(1)}px`,
      '--mx-betting-dealer-width':`${local(29.755566)}px`,
      '--mx-betting-dealer-height':`${local(29.766075)}px`,
      '--mx-betting-card-height':`${120*metrics.cardHeight/metrics.cardWidth}px`,
    };
    const content=this.content({seated:true,dual:!!state.secondCommunity?.length,boardSize:publicCardScale,jackpotHeight:0});
    const boardScale=content.board.scale??1,boardHalfH=(this.id==='original'?88:80.46)*boardScale;
    const board={x:content.board.x,top:content.board.y-boardHalfH,bottom:(state.secondCommunity?.length?content.secondBoard.y:content.board.y)+boardHalfH,halfWidth:365*boardScale};
    adjustBettingSeats(this,seats,state,board,this.area().u,(this.area().top+(metrics.quickY-metrics.quickSize/2)*this.area().u)/this.unit);
    return seats;
  }
  controls(state:TableSnapshot,buttonSize:number){
    if(!this.active(state))return this.base.controls(state,buttonSize);
    const {u,top,center}=this.area(),size=metrics.buttonSize*u*buttonSize;
    const sideWidth=(this.bettingLayout==='mixed'?metrics.sideWidth:metrics.buttonSize)*u*buttonSize;
    const sideHeight=(this.bettingLayout==='mixed'?metrics.sideHeight:metrics.buttonSize)*u*buttonSize;
    const rowY=top+metrics.sideY*u,quickY=(metrics.quickY+(60.9901009-metrics.quickSize)/2*(1-buttonSize)-metrics.sideY)*u;
    const trackHeight=Math.max(50,Math.min(180*u,rowY-size-60));
    const styles:Record<string,string>={left:`calc(${center}px - 35%)`,right:`calc(65% - ${center}px)`,top:`${rowY-28}px`,
      '--mx-operation-row-y':`${rowY-28}px`,'--mx-op-upper-y':`${(metrics.sideY-metrics.raiseY)*u}px`,
      '--mx-op-fold-x':`${-metrics.sideX*u}px`,'--mx-op-main-x':`${metrics.sideX*u}px`,
      '--mx-op-raise-size':`${size}px`,'--mx-op-fold-size':`${sideWidth}px`,
      '--mx-op-button-size':`${sideWidth}px`,'--mx-op-button-height':`${sideHeight}px`,
      '--mx-new-add-y':`${top+(metrics.avatarY+(this.id==='classic'?67:this.id==='original'?26:20))*u}px`,
      '--mx-betting-side-height':`${sideHeight}px`,'--mx-betting-font':`${14.93635*u*buttonSize}px`,
      '--mx-betting-radius':`${metrics.sideRadius*u*buttonSize}px`,'--mx-betting-ui-unit':`${u}px`,
      '--mx-betting-button-unit':`${u*buttonSize}px`,
      '--mx-fold-timer-scale':String(size/199),'--mx-oval-op-side-drop':'0px','--mx-quick-lift':'0px',
      '--mx-betting-quick-y':`${quickY}px`,'--mx-betting-timer-x':String(sideWidth/199),'--mx-betting-timer-y':String(sideHeight/199),'--mx-betting-timer-height':`${199*sideHeight/sideWidth}px`,'--mx-betting-timer-radius':`${this.bettingLayout==='mixed'?199*metrics.sideRadius/metrics.sideWidth:99.5}px`,'--mx-betting-quick-pitch':`${metrics.quickPitch*u}px`,
      '--mx-op-quick-width':`${metrics.quickSize*u*buttonSize}px`,'--mx-op-quick-height':`${metrics.quickSize*u*buttonSize}px`,
      '--mx-op-quick-font':`${7.14*u*buttonSize}px`,'--mx-op-quick-ratio-font':`${14.314*u*buttonSize}px`,'--mx-op-quick-value-font':`${12.447*u*buttonSize}px`,
      '--mx-raise-width':`${28*u}px`,'--mx-raise-thumb-height':`${12*u}px`,
      '--mx-raise-bubble-width':`${150*u}px`,'--mx-raise-bubble-height':`${44*u}px`,
      '--mx-betting-raise-chip-size':`${18*u}px`,'--mx-raise-font-size':`${18*u}px`,'--mx-raise-chip-size':`${18*u}px`,
      '--mx-raise-height':`${trackHeight}px`,
      '--mx-raise-info-offset':`${trackHeight/2+30*u}px`,
      '--mx-original-raise-info-offset':`${trackHeight/2+30*u}px`,
      '--mx-original-raise-height':`${trackHeight}px`,
    };
    return {scale:size/137,styles};
  }
}
