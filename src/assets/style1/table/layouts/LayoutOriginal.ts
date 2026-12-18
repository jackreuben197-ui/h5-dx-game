import { SeatPosition, SeatPositionCaculator } from './seat-layout.js';
import { desktopScale } from './landscape-layout.js';
import { desktopPositions,desktopContent,desktopControls } from './desktop-layout.js';
import { sideBetAnchor, legacyBalanceBottom, betHalfHeight, betGap, betEdges } from './seat-bet-layout.js';
import { handCardCount } from '../../../../logic/HandCardCount.js';
import handCardsConfig from '../components/HandCardsView/config.json' with { type: 'json' };
import roomInfoConfig from '../components/RoomInfoView/config.json' with { type: 'json' };
import desktop from './desktop.json' with { type: 'json' };
import type { TableSnapshot } from '../../../../core/types.js';
import type { SeatPlacement } from '../../../../ui/TableLayout.js';
/** Display coordinates only. Changing this class never changes seat IDs or protocol data. */
import type { TableLayout, LayoutContentOptions, LayoutContent, LayoutControls } from '../../../../ui/TableLayout.js';
export class LayoutOriginal implements TableLayout {
  readonly id: string = 'original';
  get compactRoomInfo(): boolean { return true; }
  unit = 1;
  menuScale = 1;
  protected viewportBottom = 0;
  protected viewportHeight = 0;
  protected get roomInfoWidth(): number {
    if(this.landscape)return roomInfoConfig.layout.landscapeWidth;
    // Use the visible frame so classic's shorter stage keeps the same screen width.
    const scale=Math.min(this.width*this.unit/440,this.viewportHeight/782);
    return roomInfoConfig.layout.portraitWidth*scale/this.unit;
  }
  width = 1440;
  height = 2688;
  suggest = 1;
  landscape = false;
  origin = { x: 720, y: 1000 };
  private seats = new SeatPositionCaculator();
  resize(width: number, height: number, landscape: boolean, viewportBottom=height-57): void {
    this.landscape = landscape;
    this.viewportBottom=viewportBottom;
    this.viewportHeight=height;
    this.menuScale=1;
    // As in CC, stretch seat anchors and scale artwork uniformly within its
    // reference frame. Do not subtract operation/menu tracks from the PC frame.
    this.unit = landscape ? desktop.avatarSize / desktop.avatarDesignSize*desktopScale(width,height) : width / height > 0.75 ? height / 2688 : width / 1440;
    this.width = width / this.unit;
    this.height = height / this.unit;
    this.suggest = landscape ? desktop.suggestScale : Math.min(1, Math.max(this.height / 2688, 0.85));
    const offset = this.suggest < 1 ? 20 : 100;
    this.seats.initWithContainer(
      this.width > this.height ? this.width * 0.8 : this.width - (this.id === 'original' ? 0 : 40),
      this.height - (this.landscape ? 0 : 200 * this.suggest) - offset * this.suggest,
      -offset * this.suggest,
    );
    this.origin = landscape
      ? { x: this.width*desktop.board[0]!/desktop.designWidth, y: this.height*desktop.board[1]!/desktop.designHeight }
      : { x: this.width / 2, y: 1000 * this.suggest };
  }
  positions(state: TableSnapshot, publicCardScale=1): Map<number, SeatPlacement> {
    if(this.landscape)return desktopPositions(this,state);
    this.seats.arrageSeatPositions(state.seatCount);
    const positions = this.seats.getPositions(state.seatCount);
    const result = new Map<number, SeatPlacement>();
    for (let id = 1; id <= state.seatCount; id++) {
      const slot = (id - (state.mySeat || 1) + state.seatCount) % state.seatCount,
        position = positions[slot]!,
        p = this.seats.getPosition(position);
      const mine = id === state.mySeat,
        left = [SeatPosition.BottomLeft, SeatPosition.MiddleLeft, SeatPosition.TopLeft].includes(
              position,
            );
      const face = mine || state.players.find((v) => v.seat === id)?.cards.some((v) => v > 0);
      // Top display slots bet to the lower left, leaving the dealer at lower right.
      // Only the bottom-center slot keeps the dealer beside its nameplate.
      const dealer = this.id === 'original'
        ? slot === 0 ? [-145, 120]
          : [SeatPosition.TopMiddleLeft,SeatPosition.TopMiddle,SeatPosition.TopMiddleRight].includes(position)
            ? [140, 170] : [0, 230.55]
        : mine
        ? [-320, 30]
        : left || position >= SeatPosition.TopRight
            ? [0, 215]
            : [65, 220];
      // SeatPlayer.onUpdatePosition coordinates, with CC's upward y converted to DOM.
      let betX = 0, betY = -180, betIconX = -25;
      if (mine) { betX = 175; betY = -360; }
      else if (left) { betX = 190; betY = 70; }
      else if (position === SeatPosition.TopMiddleLeft) { betX = -65; betY = 215; }
      else if ([SeatPosition.TopMiddle, SeatPosition.TopMiddleRight].includes(position)) { betX = -85; betY = 215; betIconX = 133; }
      else if ([SeatPosition.TopRight, SeatPosition.MiddleRight, SeatPosition.BottomRight].includes(position)) { betX = -180; betY = 70; betIconX = 133; }
      const betAnchor=mine?'center':left?'left':[SeatPosition.TopRight,SeatPosition.MiddleRight,SeatPosition.BottomRight].includes(position)?'right':'center';
      const visualScale=p.scale;
      if(betAnchor!=='center')betX=(betAnchor==='left'?1:-1)*sideBetAnchor(visualScale,this.unit);
      const topBet=[SeatPosition.TopMiddleLeft,SeatPosition.TopMiddle,SeatPosition.TopMiddleRight].includes(position);
      if(!mine&&topBet)betY=Math.max(betY,legacyBalanceBottom+betHalfHeight+betGap(visualScale,this.unit));
      result.set(id, {
        betX, betY, betIconX, betAnchor,
        x: this.width / 2 + p.position.x,
        y: -p.position.y + (this.id !== 'original' && position === SeatPosition.BottomMiddle ? 20 : 0),
        scale: p.scale,
        edge: mine?'bottom':left?'left':p.position.x>0?'right':'top',
        microphoneSide: p.position.x<0?'left':'right',
        cardsX: face ? 0 : left ? 160 : -160,
        cardsY: face
          ? mine
            ? -235
            : 0
          : -5,
        cardScale: face && !mine ? 0.65 : 1,
        dealerX: dealer[0]!,
        dealerY: dealer[1]!,
      });
    }
    if(!this.landscape&&this.id==='original'){
      for(const [id,p] of result){
        // Original design uses the base avatar size.
        // Keep CC's seat anchors; hand and bet styling remain independent.
        if(id===state.mySeat){
          p.cardScale*=1.1;p.cardsY=-184;
          // Short screens scale the avatar below the independent action buttons.
          p.betX+=this.width*this.unit>=this.viewportHeight*.75?64:32;p.betY-=32;
        }
      }
      if(state.community?.length){
        const content=this.content({dual:!!state.secondCommunity?.length,boardSize:publicCardScale,jackpotHeight:0});
        const boards=state.secondCommunity?.length?[content.board,content.secondBoard]:[content.board];
        const scale=content.board.scale??1;
        const top=Math.min(...boards.map(board=>board.y-88*scale));
        const bottom=Math.max(...boards.map(board=>board.y+88*scale));
        for(const [id,p] of result){
          if(id===state.mySeat)continue;
          const x=p.x+p.betX*p.scale,y=p.y+p.betY*p.scale,half=betHalfHeight*p.scale;
          const [left,right]=betEdges(p);
          if(x+right*p.scale>content.board.x-365*scale&&x+left*p.scale<content.board.x+365*scale&&y+half>top-12&&y-half<bottom+12){
            const above=top-half-12,below=bottom+half+12;
            p.betY=((Math.abs(y-above)<Math.abs(y-below)?above:below)-p.y)/p.scale;
          }
        }
      }
    }
    if(!this.landscape){
      const bottomSeat=result.get(state.mySeat||1);
      const menuTop=(this.viewportBottom-2)/this.unit;
      if(bottomSeat&&this.id==='original'){
        if(state.mySeat){
          // Preserve the current hand/bet/dealer spacing from the avatar lowering,
          // while the avatar itself follows CC's anchor. Only clip at navigation.
          const handAnchor=Math.min(bottomSeat.y-20*this.suggest,menuTop-170*bottomSeat.scale);
          const lift=Math.max(0,Math.min(32*bottomSeat.scale,menuTop-handAnchor-152.5*bottomSeat.scale));
          bottomSeat.y=Math.min(bottomSeat.y,menuTop-152.5*bottomSeat.scale);
          bottomSeat.controlsY=bottomSeat.y-lift;
          bottomSeat.cardsY-=lift/bottomSeat.scale;
          bottomSeat.betY-=lift/bottomSeat.scale;
          bottomSeat.dealerY-=lift/bottomSeat.scale;
        }else if(state.players.some(player=>player.seat===1)){
          bottomSeat.y=Math.min(bottomSeat.y,menuTop-198*bottomSeat.scale);
        }
      }else if(bottomSeat){
        // The spectator's bottom seat also shows the nickname above the balance.
        const popupBottom=state.mySeat?170:198;
        bottomSeat.y=Math.min(bottomSeat.y,menuTop-popupBottom*bottomSeat.scale);
      }
    }
    return result;
  }

  protected lowerHeroAvatar(seat:SeatPlacement,drop:number,handLift=0):void {
    seat.controlsY=seat.y;
    seat.y+=drop;
    seat.cardsY-=drop/seat.scale+handLift;
    seat.betY-=drop/seat.scale;
    seat.dealerY-=drop/seat.scale;
  }

  content({dual, boardSize, jackpotHeight, textSize=1}: LayoutContentOptions): LayoutContent {
    if(this.landscape)return desktopContent(this,{dual,boardSize,jackpotHeight,textSize});
    const l=this;
    const scale=l.suggest*(dual?.85:1)*(this.id==='original'?1.4:1);
    const gap=176*scale*boardSize+24;
    // Leave room for the middle side seats' bets without entering the
    // original quick-bet arc below the board group.
    const center=l.height*(dual?.48:.525);
    // The original Figma places the middle group below the top player's
    // nameplate. Keep that space even when Jackpot is disabled.
    const infoFont=l.height/l.width<1.5?28:38;
    const infoClearance=infoFont*2.2+12;
    const featureScale=Math.min(l.suggest,l.height/3115);
    // Keep the original feature slot above the pot even on short screens.
    const featureY=Math.min(l.height*.272,l.height*.301-(77*featureScale+60)/2-12);
    return {
      board:{x:l.width/2,y:center-(dual?gap/2:0),scale:scale*boardSize},
      secondBoard:{x:l.width/2,y:center+gap/2,scale:scale*boardSize},
      total:{x:l.width/2,y:l.height*.301},pool:{x:l.width/2,y:l.height*.339},
      info:{x:l.width/2,y:dual?center+gap/2+88*scale*boardSize+infoClearance:Math.min(l.height*.426,center-88*scale*boardSize-infoClearance)},
      styles:{'--mx-room-info-width':`${this.roomInfoWidth}px`,'--mx-jackpot-y':`${featureY}px`,'--mx-jackpot-scale':String(featureScale),'--mx-calltime-y':`${l.height*.367}px`,'--mx-original-info-font':`${infoFont}px`},
    };
  }
  protected handButtonOutset(state:TableSnapshot,own:SeatPlacement):number {
    const count=Math.max(handCardCount(state.gameType??0),state.players.find(player=>player.seat===state.mySeat)?.cards.length??0);
    const spread=own.handSpread??handCardsConfig.layout.faceStripWidth;
    // Keep the two-card clearance as the overlapping strip grows for Omaha.
    // Room rules reserve the same space before the cards arrive.
    return spread*(.5-1/count)*own.cardScale*own.scale*this.unit/2;
  }
  controls(state: TableSnapshot, buttonSize: number): LayoutControls {
    if(this.landscape)return desktopControls(this,state,buttonSize);
    const own=this.positions(state).get(state.mySeat);
    if(!own)return {styles:{}};
    const controlsY=own.controlsY??own.y;
    const top=(controlsY-164*own.scale)*this.unit-28;
    // Original buttons use a 137px face on a 1242px-wide design, independent of avatar scaling.
    const scale=this.id==='original'?137/137*(this.width*this.unit/1242)*buttonSize:own.scale*this.unit*buttonSize;
    let sideOffset=78*this.width*this.unit/440;
    if(this.id==='original')sideOffset+=this.handButtonOutset(state,own);
    const originalStyles:Record<string,string>={};
    if(this.id==='original'){
      // Reserve the amount bubble above the track when confirmation stays on the raise entry.
      const bubbleAboveTrack=(502.108-833/2)*scale;
      const trackBottom=top+28-(200+137*.85)*scale;
      const trackHeight=Math.min(833*scale,Math.max(1,trackBottom-bubbleAboveTrack-154*scale/2-8));
      originalStyles['--mx-original-raise-height']=`${trackHeight}px`;
      originalStyles['--mx-original-raise-info-offset']=`${trackHeight/2+bubbleAboveTrack}px`;
      // CC's BetButtonContainer follows the bottom seat's scale, rather than
      // the 1242px main-button reference. Its operation anchor is 210 above
      // that seat; MX's main-button anchor is 164 above it.
      const quickScale=own.scale*this.unit*buttonSize;
      const quickLift=(210-164)*own.scale*this.unit;
      Object.assign(originalStyles,{
        '--mx-op-quick-width':`${144*quickScale}px`,'--mx-op-quick-height':`${143*quickScale}px`,
        '--mx-op-quick-font':`${20*quickScale}px`,'--mx-op-quick-ratio-font':`${40*quickScale}px`,
        '--mx-op-quick-value-font':`${34*quickScale}px`,
      });
      const quickPoints:Record<number,readonly [number,number][]>={
        3:[[-245,330],[0,395],[245,330]],
        5:[[-335,220],[-190,370],[0,380],[190,370],[335,220]],
      };
      for(const [count,points] of Object.entries(quickPoints))for(const [index,[x,y]] of points.entries()){
        originalStyles[`--mx-quick-${count}-${index}-x`]=`${x*quickScale}px`;
        // Wide portrait and short split windows shrink seats independently of
        // the main buttons. Keep central quick bets above the raise hit area.
        const halfWidths=(137*scale+144*quickScale)/2;
        const clearRaise=Math.abs(x*quickScale)<halfWidths
          ? 200*scale+(137*scale+143*quickScale)/2+4 : 0;
        originalStyles[`--mx-quick-${count}-${index}-y`]=`${Math.max(y*quickScale+quickLift,clearRaise)}px`;
      }
    }
    return {scale,styles:{
      top:`${top}px`, '--mx-operation-row-y':`${top}px`,
      '--mx-op-fold-x':`${-sideOffset}px`,'--mx-op-main-x':`${sideOffset}px`,
      '--mx-quick-5-0-x':`${-325*scale}px`,'--mx-quick-5-4-x':`${325*scale}px`,
      '--mx-quick-5-2-y':`${380*scale}px`,
      '--mx-raise-center-y':`${(controlsY-910*own.scale)*this.unit}px`,
      ...originalStyles,
    }};
  }
}
