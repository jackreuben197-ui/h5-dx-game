import { LayoutOriginal } from './LayoutOriginal.js';
import { portraitSideButtons } from './side-buttons-layout.js';
import { sideBetAnchor, classicSideBetAnchor, profileBalanceBottom, betHalfHeight, betGap, betEdges } from './seat-bet-layout.js';
import handCardsConfig from '../components/HandCardsView/config.json' with { type: 'json' };
import identityConfig from '../components/SeatIdentityView/config.json' with { type: 'json' };
import actionButtonConfig from '../components/ActionButton/config.json' with { type: 'json' };
import type { TableLayoutProfile } from './TableLayoutProfile.js';
import type { TableSnapshot } from '../../../../core/types.js';
import type { SeatPlacement } from '../../../../ui/TableLayout.js';
import type { LayoutContentOptions, LayoutContent, LayoutControls } from '../../../../ui/TableLayout.js';
const classicSideBetY=Number(identityConfig.layout.css['classic-chip-top'])+Number(identityConfig.layout.css['classic-chip-height'])/2;
const localBackWidth=Number.parseFloat(handCardsConfig.layout.css['mx-card-slot-width-2']);
const ringBackWidth=Number(handCardsConfig.layout.css['ring-back-card-width']);
const ringBackSpread=2*handCardsConfig.layout.ringBackCardPitch*localBackWidth/ringBackWidth;
/** Shared geometry for the default profile-based skins. */
export class LayoutProfile extends LayoutOriginal {
  protected readonly anchorLowerBetsToAvatar: boolean = false;
  override readonly id: string;
  override get compactRoomInfo(): boolean { return true; }
  constructor(protected readonly profile: TableLayoutProfile, private readonly metrics: {
    boardWidth: number; separateDualPot: boolean;
  }) { super(); this.id=profile.id; }
  protected get portraitSeatUnit():number {
    // Keep the 440px design sizes when browser chrome shortens the play area.
    // Fit the seats by height once the viewport becomes compact.
    return Math.min(this.width/this.profile.width,this.viewportHeight/700/this.unit);
  }
  override positions(state: TableSnapshot, publicCardScale=1) {
    const result=super.positions(state);
    if(this.landscape)return result;
    const profile=this.profile;

      const unit=Math.min(this.width/profile.width,this.height/profile.height);
      const seatUnit=this.portraitSeatUnit;
      const height=this.height;
      for(const [id,p] of result){
        const slot=(id-(state.mySeat||1)+state.seatCount)%state.seatCount;
        const [x,y]=profile.anchors[state.seatCount]![slot]!;
        const mine=id===state.mySeat;
        const player=state.players.find(player=>player.seat===id);
        const face=mine||player?.cards.some(card=>card>0);
        const opponentSize = profile.opponentAvatar ?? profile.avatar;
        const avatar = mine ? profile.avatar : player ? opponentSize : profile.emptyAvatar ?? opponentSize;
        const local=199/avatar;
        p.x=Math.max(34*seatUnit,Math.min(this.width-34*seatUnit,x/profile.width*this.width));
        p.y=y/profile.height*height;
        if(profile.id==='classic'&&slot===0){
          const bottomInset=mine?40:56;
          p.y=Math.min(p.y,this.viewportBottom/this.unit-bottomInset*unit);
        }
        p.scale=avatar*seatUnit/199;
        // Reserve space for the settlement popup and dealer above navigation, then anchor every
        // child to this adjusted avatar. Design distances scale with the existing seat unit.
        if(mine){
          const menuTop=(this.viewportBottom-2)/this.unit;
          const resultHeight=profile.id==='classic'?26*local:76;
          const groupBottom=Math.max(profile.heroInfoY*local+resultHeight,profile.heroDealer[1]*local+38.5)*p.scale;
          p.y=profile.id==='balanced'
            ? menuTop-groupBottom
            : Math.min(p.y,Math.min(height-50/this.unit,menuTop)-groupBottom);
        }
        p.edge=x<220?'left':x>220?'right':slot===0?'bottom':'top';
        p.microphoneSide=(profile.id==='classic'?x>220:x<220)?'left':'right';
        // Hand sizes follow the table's card scale independently of seat size.
        const cardUnitRatio=unit/seatUnit;
        p.cardsX=face?0:14*local;
        p.cardsY=(mine?profile.heroCardsY*cardUnitRatio:face?0:14)*local;
        const backCardWidth=profile.id==='classic'?18:ringBackWidth;
        p.cardScale=(mine?profile.heroCardWidth*local/120:face?58*local/(390-270/Math.max(2,player?.cards.length??2)):backCardWidth*local/localBackWidth)*cardUnitRatio;
        p.handSpread=mine?profile.heroHandSpread:270;
        if(!face){
          p.backHandSpread=profile.id==='classic'?56:ringBackSpread;
          const count=Math.max(2,player?.cards.length??2);
          const backWidth=(localBackWidth+(count-1)*p.backHandSpread/count)*backCardWidth/localBackWidth*cardUnitRatio;
          const avatarEdge=avatar/2;
          p.cardsX=(profile.id==='classic'?backWidth-avatarEdge+2:
            profile.id==='balanced'||x<220?avatarEdge:backWidth-avatarEdge)*local;
          p.cardsY=avatarEdge*local;
        }
        // Both top seats bet below their own stack, rather than towards each other.
        const bottomSeat=!mine && slot===0;
        const topSeat=!mine && !bottomSeat && x>30 && x<410;
        const sideSeat=!mine&&!bottomSeat&&!topSeat;
        if(profile.id==='classic'&&sideSeat){
          const halfAvatar=199*p.scale/2;
          p.x=x<220?halfAvatar:this.width-halfAvatar;
        }
        const classicBottomSpectator=profile.id==='classic'&&bottomSeat;
        // Fix the avatar-facing edge; long amounts grow toward the felt.
        p.betAnchor=mine&&profile.id!=='classic'?'left':sideSeat?(x<220?'left':'right'):'center';
        p.betX=p.betAnchor==='center'?(mine?60:0)*local:
          (p.betAnchor==='left'?1:-1)*(profile.id==='classic'?classicSideBetAnchor(local):sideBetAnchor(p.scale,this.unit));
        // Center the full visible group, including the chip protruding from the frame.
        if(classicBottomSpectator){const [left,right]=betEdges(p);p.betX-=(left+right)/2;}
        // Classic side bets share the balance card's center.
        // The classic bottom spectator seat bets above its avatar and nickname, clear of navigation.
        p.betY=(mine?(profile.id==='classic'?-128:-2):bottomSeat?(classicBottomSpectator?-58:-62):topSeat?(profile.id==='classic'?0:60):profile.id==='classic'?classicSideBetY:0)*local;
        if(profile.id==='oval'&&!mine)p.betY-=4*local;
        if (profile.insetSideBets && sideSeat) {
          p.betX = (x < 220 ? 1 : -1) * (199 / 2 + 4 * local);
          p.betY = -6 * local;
        }
        if (profile.insetSideBets && mine) {
          p.betX = 199 / 2 + 3 * local;
        }
        if (mine && profile.heroBetDropRatio !== undefined) p.betY = 199 * profile.heroBetDropRatio;
        // Six to nine seats have a dedicated lower pair, adjacent to the bottom slot.
        const lowerSide = this.anchorLowerBetsToAvatar && sideSeat && state.seatCount >= 6 &&
          (slot === 1 || slot === state.seatCount - 1);
        if (lowerSide) {
          p.lowerSideBet = true;
          p.betX = x < 220 ? 78 : -78;
          p.betY = -194 - Math.min(15, Math.max(0, (690 - this.viewportHeight) / 8)) / (this.unit * p.scale);
        }
        if(topSeat){
          const clearance=betGap(p.scale,this.unit)*(profile.id==='classic'?1/3:1);
          const extraRadius = player && profile.emptyAvatar ? (avatar - profile.emptyAvatar) / 2 : 0;
          p.betY=Math.max(p.betY,profileBalanceBottom(profile.id,local)+extraRadius*local+betHalfHeight+clearance);
        }
        // Keep bets in the avatar coordinate system, outside either board's occupied band.
        const revealedCards=Math.max(state.community?.length??0,state.secondCommunity?.length??0);
        if(!mine&&revealedCards){
          const dual=!!state.secondCommunity?.length;
          const cardWidth=this.metrics.boardWidth*unit*publicCardScale;
          const cardHeight=cardWidth*71.02/50.59;
          const center=profile.boardY/profile.height*height;
          // Classic's second board overlaps half a card, matching content().
          const gap=profile.id==='classic'?88/120*cardWidth:cardHeight+10*unit;
          // Reserve the five-card footprint even when only the leftmost flop is dealt.
          const halfWidth=cardWidth*5/2;
          const top=center-cardHeight/2-(dual?gap/2:0),bottom=center+cardHeight/2+(dual?gap/2:0);
          const classicContent=profile.id==='classic'?this.content({dual,boardSize:publicCardScale,jackpotHeight:0}):null;
          const boardTop=classicContent?classicContent.board.y-88/120*cardWidth:top;
          const boardBottom=classicContent?(dual?classicContent.secondBoard.y:classicContent.board.y)+88/120*cardWidth:bottom;
          const clearance=(profile.id==='classic'&&!topSeat?2:6)*unit;
          const bx=p.x+p.betX*p.scale,by=p.y+p.betY*p.scale,halfBet=betHalfHeight*p.scale;
          const [left,right]=betEdges(p);
          if(bx+right*p.scale>this.width/2-halfWidth&&bx+left*p.scale<this.width/2+halfWidth&&by+halfBet>boardTop-clearance&&by-halfBet<boardBottom+clearance){
            const above=boardTop-halfBet-clearance,below=boardBottom+halfBet+clearance;
            p.betY=((!lowerSide && Math.abs(by-above)<Math.abs(by-below)?above:below)-p.y)/p.scale;
          }
        }
        p.dealerX=(mine?profile.heroDealer[0]:profile.id==='classic'?profile.otherDealerX:(x<220?1:-1)*profile.otherDealerX)*local;
        p.dealerY=(mine?profile.heroDealer[1]:profile.otherDealerY)*local;
        if(profile.id==='classic'&&sideSeat){p.dealerX=0;p.dealerY=(player?.settlement?.win?83:69)*local;}
      }
      this.origin={x:this.width/2,y:profile.boardY/profile.height*height};
    return result;
  }
  protected placeSpectatorBottom(state: TableSnapshot, p: SeatPlacement): boolean {
    if (!this.profile.spectatorBottomHand || state.mySeat) return false;
    const player = state.players.find(player => player.seat === 1);
    if (!player) return false;
    const unit = Math.min(this.width / 429, this.height / 760);
    const local = 199 / 72;
    p.scale = unit / local;
    p.y = Math.min(this.height * 646.6 / 844, this.viewportBottom / this.unit - 152 * unit);
    p.betY = -68 * local;
    const count = Math.max(2, player.cards.length);
    const face = player.cards.some(value => value > 0);
    const width = face ? 120 : localBackWidth;
    p.cardScale = 45.9 * local / width;
    // Keep larger Omaha hands compact while showing two full cards in Hold'em.
    const spread = 2 * width * 45.8 / 45.9;
    p.spectatorHandLeft = -(width + (count - 1) * spread / count) * p.cardScale / 2;
    p.handSpread = spread;
    p.backHandSpread = spread;
    // Concealed strips use the last card's lower-right anchor in HandCardsView.
    p.cardsX = face ? 0 : (width / 2 + (count - 1) * spread / count / 2) * p.cardScale;
    p.cardsY = 70.8 * local + (face ? 0 : handCardsConfig.back.h / 2 * p.cardScale);
    return true;
  }

  protected ringHeroArea(avatarBottomInset: number) {
    const profile=this.profile,unit=Math.min(this.width/profile.width,this.height/profile.height);
    const local=199/profile.avatar,scale=profile.avatar*this.portraitSeatUnit/199;
    // 440px design: hand -> 2.8 -> type -> 1.5 -> balance -> 3.6 -> menu.
    const infoHeight=14*local+2;
    const infoTop=this.viewportBottom/this.unit-3.6*unit-infoHeight*scale;
    const typeTop=infoTop-1.5*unit-60*scale;
    const handBottom=typeTop-2.8*unit;
    const emptyY=this.height-(169+avatarBottomInset)*unit;
    const handTop=handBottom-profile.heroCardHeight*unit;
    const y=Math.min(emptyY,handBottom-(profile.heroCardsY+profile.heroCardHeight/2)*unit,handTop-profile.avatar/2*this.portraitSeatUnit-7*unit);
    return {y,emptyY,resultRise:Math.max(0,113.1-infoHeight),cardsY:(handBottom-profile.heroCardHeight/2*unit-y)/scale,
      infoY:(infoTop-y)/scale,typeY:(typeTop+30*scale-y)/scale};
  }
  override content(options: LayoutContentOptions): LayoutContent {
    if (this.landscape) {
      const content = super.content(options);
      return { ...content, styles: { ...content.styles, '--mx-wide-avatar-scale': String(this.profile.landscapeAvatar / 60) } };
    }
    const {dual,boardSize}=options, l=this, profile=this.profile, m=this.metrics;
    const u=Math.min(l.width/440,l.height/782);
    const scale=m.boardWidth/120*u*boardSize;
    const gap=profile.id==='classic'?88*scale:(71.02/50.59*120)*scale+10*u;
    // Keep the dual board below the upper side-row bets instead of breaking their alignment.
    const sideBetBottom=163/782*l.height+(classicSideBetY+betHalfHeight*(profile.opponentAvatar??profile.avatar)/199)*this.portraitSeatUnit+3*u;
    const y=profile.id==='classic'&&dual
      ? Math.max(profile.boardY/782*l.height,sideBetBottom+gap/2+88*scale)
      : profile.boardY/782*l.height;
    let infoY=Math.max(profile.infoY/782*l.height,dual?y+gap/2+88*scale+75:0);
    let infoMaxFont=Infinity;
    if(!dual&&profile.id!=='classic'){
      const area=this.ringHeroArea(profile.avatar/(profile.id==='balanced'?4:2));
      const top=y+88*scale+4*u,bottom=area.y-115*u;
      const halfHeight=Math.min(38*1.1*3*1.15/2,Math.max(0,bottom-top)/2);
      if(bottom>top){infoY=Math.max(top+halfHeight,Math.min(infoY,bottom-halfHeight));infoMaxFont=(bottom-top)/(3*1.15);}
    }
    const potY=dual&&m.separateDualPot?Math.max(profile.potY/782*l.height,infoY+100):profile.potY/782*l.height;
    return {
      board:{x:l.width/2,y:y-(dual?gap/2:0),scale}, secondBoard:{x:l.width/2,y:y+gap/2,scale},
      total:{x:l.width/2,y:potY},pool:{x:l.width/2,y:potY+22*u},info:{x:l.width/2,y:infoY},
      styles:{...portraitSideButtons(l.width*l.unit,this.viewportHeight,this.viewportBottom),...(Number.isFinite(infoMaxFont)?{'--mx-room-info-max-font':`${infoMaxFont}px`}:{}),'--mx-room-info-width':`${this.roomInfoWidth}px`,'--mx-layout-unit':`${u}px`,'--mx-portrait-seat-unit':String(this.portraitSeatUnit),'--mx-profile-avatar':String(profile.avatar),'--mx-opponent-avatar':String(profile.opponentAvatar??profile.avatar),'--mx-jackpot-y':`${(profile.id==='classic'?18:58)*u}px`,'--mx-calltime-y':`${(profile.id==='classic'?48:95)*u}px`,'--mx-felt-bottom':`${208*u*l.unit}px`,
        '--mx-hero-card-height':`${120*profile.heroCardHeight/profile.heroCardWidth}px`,
        '--mx-hero-info-y':`${profile.heroInfoY*199/profile.avatar}px`},
    };
  }
  override controls(state: TableSnapshot, buttonSize: number): LayoutControls {
    if(this.landscape||!state.mySeat)return super.controls(state,buttonSize);
    const own=this.positions(state).get(state.mySeat);
    if(!own)return super.controls(state,buttonSize);
    const u=Math.min(this.width/440,this.height/782)*this.unit,profile=this.profile;
    const buttons=actionButtonConfig.layout.portrait;
    const buttonUnit=Math.min(this.width*this.unit/buttons.referenceWidth,this.viewportHeight/buttons.referenceHeight)*buttonSize;
    const scale=buttons.sideSize/actionButtonConfig.w*buttonUnit;
    const cardWidth=Number.parseFloat(handCardsConfig.layout.css['mx-card-slot-width']);
    const spread=own.handSpread??handCardsConfig.layout.faceStripWidth;
    const handHalf=(cardWidth+spread/2)*own.cardScale*own.scale*this.unit/2+this.handButtonOutset(state,own);
    // Anchor the button edges near the hand, with the original layout's compact clearance.
    const sideGap=Math.max(6,10*u);
    const handEdge=handHalf+sideGap;
    const rowY=(own.controlsY??own.y)*this.unit+profile.heroOperationY*u;
    let upperY=profile.heroRaiseLift*u;
    const styles:Record<string,string>={'--mx-op-raise-size':`${buttons.raiseSize*buttonUnit}px`};
    if(profile.id==='classic'){
      const handTop=(own.y+own.cardsY*own.scale)*this.unit-35.5*u;
      // Lower the raise button and its 3/5 quick buttons by the same design distance.
      upperY=Math.max(profile.heroRaiseLift*u,rowY-handTop+6*u+buttons.raiseSize*buttonUnit/2)-6*u;
      styles['--mx-quick-lift']=`${upperY-53*u}px`;
      styles['--mx-quick-5-0-x']=`${-325*scale}px`;
      styles['--mx-quick-5-4-x']=`${325*scale}px`;
      styles['--mx-quick-5-2-y']=`${380*scale}px`;
    }else if(profile.id==='balanced'||profile.id==='oval'){
      styles['--mx-quick-lift']=`${16*u}px`;
    }
    return {scale,styles:{...styles,
      left:`calc(${own.x*this.unit}px - 35%)`,right:`calc(65% - ${own.x*this.unit}px)`,
      top:`${rowY-28}px`,'--mx-operation-row-y':`${rowY-28}px`,
      '--mx-raise-center-y':`${Math.max(160*u,rowY-180*u)}px`,
      '--mx-op-upper-y':`${upperY}px`,
      '--mx-op-fold-x':`calc(-${handEdge}px - var(--mx-op-fold-size,34px) / 2)`,
      '--mx-op-main-x':`calc(${handEdge}px + var(--mx-op-button-size,32px) / 2)`,
    }};
  }
}
