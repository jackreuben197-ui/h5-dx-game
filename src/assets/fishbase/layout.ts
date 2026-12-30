import type { TableLayoutId } from '../../data/TexasGamePersonalSettings.js';
import { LayoutOriginal } from '../style1/table/layouts/LayoutOriginal.js';
import { legacyBalanceBottom } from '../style1/table/layouts/seat-bet-layout.js';
import { BettingLayout } from '../style1/table/layouts/BettingLayout.js';
import { LayoutBalanced } from '../style1/table/layouts/LayoutBalanced.js';
import { LayoutOval } from '../style1/table/layouts/LayoutOval.js';
import { LayoutClassic } from '../style1/table/layouts/LayoutClassic.js';
import type { TableSnapshot } from '../../core/types.js';
import { handCardCount } from '../../logic/HandCardCount.js';
import handCards from '../style1/table/components/HandCardsView/config.json' with { type: 'json' };
import { tableLayouts } from '../style1/table/layouts/TableLayoutProfile.js';
import bettingMetrics from '../style1/table/layouts/betting-layout.json' with { type: 'json' };

// Design coordinates (440 × 782), clockwise from the local bottom seat.
const eightSeats = [[220,596],[30,438],[30,324],[30,214],[220,166],[410,214],[410,324],[410,438]] as const;
const opponentSize = { oval: 65, balanced: 66 };

class FishbaseOriginalLayout extends LayoutOriginal {
  override positions(state: TableSnapshot, publicCardScale = 1) {
    const seats = super.positions(state, publicCardScale);
    if (this.landscape) return seats;
    const id = state.mySeat || 1;
    const bottom = seats.get(id);
    if (!bottom || !state.players.some(player => player.seat === id)) return seats;
    // Observers have no controls. Keep the bottom opponent's cards and identity together.
    const available = ((this.viewportBottom - 6) / this.unit - bottom.y) / bottom.scale;
    const required = (state.mySeat ? 152.5 : legacyBalanceBottom) + 199 * .30;
    if (!state.mySeat) {
      bottom.y -= Math.max(0, required - available) * bottom.scale;
    } else if (available < required) {
      // Keep the local cards and controls anchored. Fit only the identity and D above navigation.
      const scale = (199 / 2 + available) / (199 / 2 + required);
      bottom.styles = { ...bottom.styles, '--fish-bottom-scale': String(scale) };
    }
    return seats;
  }
}

class FishbaseBettingLayout extends BettingLayout {
  override positions(state: TableSnapshot, publicCardScale = 1) {
    const seats = super.positions(state, publicCardScale);
    const hero = seats.get(state.mySeat);
    if (!hero || !state.mySeat || this.landscape || this.bettingLayout === 'original') return seats;

    if (this.id === 'classic') {
      // Keep the protruding chip clear of wider hands, including before the deal.
      const count = Math.max(handCardCount(state.gameType ?? 0),
        state.players.find(player => player.seat === state.mySeat)?.cards.length ?? 0);
      hero.betX -= (count > 2 ? 8 : 16) * 199 / bettingMetrics.avatarSize;
      return seats;
    }

    // The betting area and the opponent avatars scale independently on short screens.
    const unit = hero.scale * 199 / bettingMetrics.avatarSize;
    const ring = this.id === 'oval' ? 'oval' : 'balanced';
    const potTop = bettingMetrics.center[ring].potTop * unit;
    const clearance = 6 * Math.max(unit, 1 / this.unit);
    for (const [id, seat] of seats) {
      if (id === state.mySeat || seat.x <= this.width * .2 || seat.x >= this.width * .8) continue;
      // DX balance starts 5 units below the avatar. Reserve 17 for the plate including its border.
      const avatar = seat.scale * 199;
      const bottom = avatar / 2 + (5 + 17) * avatar / opponentSize[ring];
      seat.y = Math.min(seat.y, potTop - clearance - bottom);
    }
    return seats;
  }
}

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
  // Classic stacks the two pots below the board. Reserve 410 design units for the
  // center and 290 for controls so the main pot stays above quick bets on short screens.
  if (id === 'classic') return new FishbaseBettingLayout(new FishbaseClassicLayout(), 700);
  if (id === 'original') return new BettingLayout(new FishbaseOriginalLayout());
  const base = tableLayouts[id];
  const profile = {
    ...base,
    spectatorBottomHand: true,
    anchors: {...base.anchors, 8: eightSeats},
    avatar: id === 'balanced' ? 67 : 53,
    opponentAvatar: opponentSize[id],
    insetSideBets: id === 'balanced' && chipStyle === 'professional',
    heroBetDropRatio: 0.25,
    emptyAvatar: base.opponentAvatar,
  };
  return new FishbaseBettingLayout(id === 'balanced' ? new LayoutBalanced(profile) : new LayoutOval(profile));
}
