import type { TableLayoutId } from '../../../../data/TexasGamePersonalSettings.js';
type Point=readonly [number,number];
export interface TableLayoutProfile {
  id: TableLayoutId; width: number; height: number; avatar: number;
  anchors: Readonly<Record<number,readonly Point[]>>;
  boardY: number; infoY: number; potY: number; heroCardsY: number;
  heroCardWidth: number; heroCardHeight: number; heroHandSpread: number;
  heroInfoY: number; heroDealer: Point; heroOperationY: number; heroRaiseLift: number;
  otherDealerX: number; otherDealerY: number;
  opponentAvatar?: number;
  /** Place the whole bet pill next to the avatar rather than an overhanging atlas sprite. */
  insetSideBets?: boolean;
  /** Own bet center below the avatar center, in fractions of avatar height. */
  heroBetDropRatio?: number;
  emptyAvatar?: number;
  spectatorBottomHand?: boolean;
  landscapeAvatar: number;
}
// CC 0eb440c TableLayoutProfile: classic 440 × 782, ordered from the local bottom seat.
const hero:Point=[220,683],top:Point=[220,98],tl:Point=[169,98],tr:Point=[271,98];
const lh:Point=[30,163],rh:Point=[410,163],lu:Point=[30,238],ru:Point=[410,238];
const lm:Point=[30,340],rm:Point=[410,340],ll:Point=[30,517],rl:Point=[410,517];
const classic: TableLayoutProfile={id:'classic',landscapeAvatar:58,width:440,height:782,avatar:55,opponentAvatar:60,boardY:267.3,infoY:335,potY:375,heroCardsY:-65,heroCardWidth:50,heroCardHeight:71,heroHandSpread:270,heroInfoY:27.5,heroDealer:[-44,36],heroOperationY:-73,heroRaiseLift:65,otherDealerX:-44,otherDealerY:40,anchors:{
  2:[hero,top],3:[hero,lu,ru],4:[hero,lm,top,rm],5:[hero,lm,tl,tr,rm],
  6:[hero,ll,lu,top,ru,rl],7:[hero,ll,lu,tl,tr,ru,rl],8:[hero,ll,lm,lh,top,rh,rm,rl],9:[hero,ll,lm,lh,tl,tr,rh,rm,rl],
}};
// Figma Table page: balanced 12026:53752 and competitive oval exported 440 × 782 viewports.
const ringY:Record<number,number>={683:596,98:154,163:214,238:214,340:324,517:432};
const ringAnchors=Object.fromEntries(Object.entries(classic.anchors).map(([count,points])=>[count,points.map(([x,y])=>[x,ringY[y]!] as Point)]));
export const tableLayouts: Record<Exclude<TableLayoutId,'original'>,TableLayoutProfile>={
 classic,
 balanced:{...classic,id:'balanced',landscapeAvatar:60,avatar:60.13,opponentAvatar:60.13,boardY:367,infoY:464,potY:240,heroCardsY:65.1,heroCardWidth:40,heroCardHeight:56,heroHandSpread:246,heroInfoY:115,heroDealer:[-54,118],heroOperationY:60,heroRaiseLift:60,otherDealerX:44,otherDealerY:40,anchors:ringAnchors},
 // Balance center: top 29 + half the 14-unit line and its two local-pixel borders.
 oval:{...classic,id:'oval',landscapeAvatar:54,avatar:54,opponentAvatar:48,boardY:367,infoY:464,potY:240,heroCardsY:65,heroCardWidth:40,heroCardHeight:56,heroHandSpread:246,heroInfoY:18,heroDealer:[-54,118],heroOperationY:60,heroRaiseLift:60,otherDealerX:38,otherDealerY:36+54/199,anchors:ringAnchors},
};
