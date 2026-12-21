import type {TableLayout,SeatPlacement} from '../../../../ui/TableLayout.js';
import type {TableSnapshot} from '../../../../core/types.js';
import {betEdges,betHalfHeight,profileBalanceBottom,legacyBalanceBottom} from './seat-bet-layout.js';
export interface BettingBoardBounds {x:number;top:number;bottom:number;halfWidth:number;}
/** Per-display-seat corrections exclusively for the two new portrait betting layouts. */
export function adjustBettingSeats(layout:TableLayout,seats:Map<number,SeatPlacement>,state:TableSnapshot,board:BettingBoardBounds,u:number,quickTop:number):void{
  const others=[...seats].filter(([id])=>id!==state.mySeat);
  const side=others.filter(([,p])=>p.x<layout.width*.2||p.x>layout.width*.8);
  const bottomY=side.length?Math.max(...side.map(([,p])=>p.y)):0;
  const topSideY=side.length?Math.min(...side.map(([,p])=>p.y)):0;
  const profileLocal=199/(layout.id==='classic'?60:layout.id==='balanced'?60.13:48);
  const infoTop=layout.id==='original'?63.45:layout.id==='classic'?30.25*profileLocal:layout.id==='balanced'?35*profileLocal:29*profileLocal;
  const infoBottom=layout.id==='original'?legacyBalanceBottom:profileBalanceBottom(layout.id,profileLocal);
  for(const [id,p]of others){
    const face=state.players.find(v=>v.seat===id)?.cards.some(v=>v>0);
    if(!face){
      const leftSide=p.x<layout.width*.2,local=u/(p.scale*layout.unit);
      const width=(layout.id==='original'?18:16.2)*local,height=(layout.id==='original'?25:23.7)*local;
      const count=Math.max(2,state.players.find(v=>v.seat===id)?.cards.length??2),pitch=width*.44;
      const groupWidth=width+(count-1)*pitch;
      p.styles={...p.styles,'--mx-new-back-x':`${layout.id==='balanced'||leftSide?99.5-groupWidth:-99.5}px`,
        '--mx-new-back-y':`${infoTop-height-local}px`,'--mx-new-back-width':`${width}px`,
        '--mx-new-back-height':`${height}px`,'--mx-new-back-pitch':`${pitch}px`};
    }
    const local=u/(p.scale*layout.unit);
    if(layout.id==='balanced'){
      // Every opponent uses the same lower-left corner; backs occupy the other corner.
      p.dealerX=-20*local;p.dealerY=20*local;
      p.styles={...p.styles,'--mx-new-mic-lift':`${12*local}px`};
    }
    if(layout.id==='original'&&p.x>layout.width*.2&&p.x<layout.width*.8&&!face){
      p.styles={...p.styles,'--mx-new-back-x':'-96px'};
    }
    if(layout.id==='oval'&&p.x>layout.width*.2&&p.x<layout.width*.8){
      // Top marker is alongside the stack, clear of total pot and main pot.
      p.dealerX=43.505*local;p.dealerY=(infoTop+infoBottom)/2;
    }
  }
  for(const [,p]of side){
    const right=p.x>layout.width/2,dir=right?-1:1,local=u/(p.scale*layout.unit);
    const lower=Math.abs(p.y-bottomY)<2*local*p.scale;
    const middle=!lower&&p.y>topSideY+10*local*p.scale;
    p.betAnchor=right?'right':'left';p.betIconX=right?133:-25;
    const extent=right?betEdges(p)[1]:-betEdges(p)[0];
    p.betX=dir*(199/2+extent+5*local);
    p.betY=layout.id==='original'?-199/2-betHalfHeight-5*local:0;
    if((layout.id==='balanced'||layout.id==='oval')&&middle){
      // Both middle seats clear the entire five-card footprint by six design pixels.
      p.betY=(board.bottom-p.y)/p.scale+betHalfHeight+6*local;
    }
    if(layout.id==='original'){
      const pad=4*u/layout.unit,[edgeLeft,edgeRight]=betEdges(p);
      const betLeft=p.x+(p.betX+edgeLeft)*p.scale,betRight=p.x+(p.betX+edgeRight)*p.scale;
      const betCenterY=p.y+p.betY*p.scale,betHalf=betHalfHeight*p.scale;
      if(betRight>board.x-board.halfWidth-pad&&betLeft<board.x+board.halfWidth+pad&&betCenterY+betHalf>board.top-pad&&betCenterY-betHalf<board.bottom+pad){
        const belowY=(board.bottom+pad-p.y)/p.scale+betHalfHeight;
        const aboveY=(board.top-pad-p.y)/p.scale-betHalfHeight;
        const maxBelowY=(quickTop-6*u/layout.unit-p.y)/p.scale-betHalfHeight;
        p.betY=lower&&belowY<=maxBelowY?belowY:aboveY;
      }
    }
    if(lower&&layout.id!=='classic')p.betY=Math.min(p.betY,(quickTop-6*u/layout.unit-p.y)/p.scale-betHalfHeight);
    if(lower&&state.seatCount>=6&&(layout.id==='balanced'||layout.id==='oval')){
      // Only the lower side pair (display seats 2/9 on a nine-seat table) lifts
      // above the avatar, near its nickname and clear of the outer quick bets.
      p.betY=Math.min(p.betY,-199/2-betHalfHeight-3*local);
    }
    if(layout.id!=='balanced'){p.dealerX=0;p.dealerY=infoBottom+44+3*local;}
  }
}
