import type { TableLayoutId } from '../../data/TexasGamePersonalSettings.js';
import { defaultTableUi } from '../style1/table/layouts/DefaultTableUi.js';
import { BettingLayout } from '../style1/table/layouts/BettingLayout.js';
import { LayoutBalanced } from '../style1/table/layouts/LayoutBalanced.js';
import { LayoutOval } from '../style1/table/layouts/LayoutOval.js';
import { LayoutClassic } from '../style1/table/layouts/LayoutClassic.js';
import type { TableSnapshot } from '../../core/types.js';
import handCards from '../style1/table/components/HandCardsView/config.json' with { type: 'json' };
import { tableLayouts } from '../style1/table/layouts/TableLayoutProfile.js';

// Design coordinates (440 × 782), clockwise from the local bottom seat.
const eightSeats = [[220,596],[30,438],[30,324],[30,214],[220,166],[410,214],[410,324],[410,438]] as const;

class FishbaseClassicLayout extends LayoutClassic {
  protected override readonly anchorLowerBetsToAvatar = true;
  override positions(state: TableSnapshot, publicCardScale = 1) {
    const seats = super.positions(state, publicCardScale);
    if (this.landscape || state.mySeat) return seats;
    const bottom = seats.get(1);
    const player = state.players.find(player => player.seat === 1);
    if (!bottom || !player) return seats;

    const unit = Math.min(this.width / 429, this.viewportHeight / this.unit / 760);
    const local = 199 / 54;
    bottom.scale = unit / local;
    bottom.y = Math.min(this.viewportHeight / this.unit * 737 / 844, this.viewportBottom / this.unit - 83 * unit);
    const count = Math.max(2, player.cards.length);
    const face = player.cards.some(value => value > 0);
    const width = parseFloat(handCards.layout.css[face ? 'mx-card-slot-width' : 'mx-card-slot-width-2']);
    const pitch = count === 2 ? 56 : Math.min(30, 78 / (count - 1));
    bottom.cardScale = 54 * local / width;
    bottom.handSpread = bottom.backHandSpread = count * pitch * width / 54;
    // The two-card centers are 62 and 118 units to the right of the avatar.
    // HandCardsView anchors its concealed strip at the last card's lower-right corner.
    bottom.cardsX = ((count === 2 ? 90 : 0) + (face ? 0 : (54 + (count - 1) * pitch) / 2)) * local;
    bottom.cardsY = face ? 0 : handCards.back.h / 2 * bottom.cardScale;
    return seats;
  }
}

export function createFishbaseLayout(id: TableLayoutId, chipStyle: 'classic' | 'professional' = 'professional') {
  if (id === 'classic') return new BettingLayout(new FishbaseClassicLayout());
  if (id !== 'balanced' && id !== 'oval') return defaultTableUi.createLayout(id);
  const base = tableLayouts[id];
  const profile = {
    ...base,
    spectatorBottomHand: true,
    anchors: {...base.anchors, 8: eightSeats},
    avatar: id === 'balanced' ? 67 : 53,
    opponentAvatar: id === 'balanced' ? 66 : 65,
    insetSideBets: id === 'balanced' && chipStyle === 'professional',
    heroBetDropRatio: 0.25,
    emptyAvatar: base.opponentAvatar,
  };
  return new BettingLayout(id === 'balanced' ? new LayoutBalanced(profile) : new LayoutOval(profile));
}
