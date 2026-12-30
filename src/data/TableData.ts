import type { TableSnapshot } from '../core/types.js';
import { TableInfoData } from './TableInfoData.js';
import { SeatsData } from './SeatsData.js';
import { PublicCardsData } from './PublicCardsData.js';
import { PotData } from './PotData.js';
import { mineHandValue } from '../logic/MineHandValue.js';
/** No DOM, protocol decoding or animation work in the data layer. */
export class TableData {
  readonly info = new TableInfoData();
  readonly seats = new SeatsData();
  readonly publicCards = new PublicCardsData();
  readonly secondPublicCards = new PublicCardsData();
  readonly pot = new PotData();
  replace(snapshot: TableSnapshot): void {
    const hand = mineHandValue(snapshot);
    if (!snapshot.communityEmphasis && hand)
      snapshot = { ...snapshot, communityEmphasis: { highlight: hand.rawCards() } };
    this.info.snapshot = snapshot; // Prepare composition/layout before component notifications.
    this.seats.replace(snapshot);
    this.publicCards.replace(snapshot);
    this.secondPublicCards.replace({...snapshot,community:snapshot.secondCommunity??[],communityEmphasis:undefined});
    const smallBlind = snapshot.smallBlind ?? 0, showBB = snapshot.showBB ?? false;
    if (this.pot.format.smallBlind !== smallBlind || this.pot.format.showBB !== showBB)
      this.pot.format = { smallBlind, showBB };
    this.pot.amount = snapshot.pot;
    const ante = snapshot.preflopAnte ?? 0;
    const pools = snapshot.pots?.length ? snapshot.pots :
      !snapshot.handEnded && !snapshot.community.length && Number.isSafeInteger(ante) && ante > 0 && ante <= snapshot.pot
        ? [ante] : [];
    if (this.pot.pools.length !== pools.length || this.pot.pools.some((value, index) => value !== pools[index]))
      this.pot.pools = pools;
  }
  destroy(): void {
    this.info.clear();
    this.seats.destroy();
    this.publicCards.clear();
    this.secondPublicCards.clear();
    this.pot.clear();
  }
}
