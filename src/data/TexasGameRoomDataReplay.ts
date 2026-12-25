import { EventSource } from '../binding/EventSource.js';
import { observable } from '../binding/observable.js';
import type { ReplayHandData } from './ReplayHandData.js';
export class TexasGameRoomDataReplay extends EventSource {
  private static readonly CACHE_LIMIT = 30;
  static readonly CHANGE = 'REPLAY_DATA_CHANGE';
  @observable(TexasGameRoomDataReplay.CHANGE) current: ReplayHandData | null = null;
  pendingHandNum = -1;
  private readonly cache = new Map<number, ReplayHandData>();
  get diagnosticHands(): number { return this.cache.size; }

  // Map iteration runs from least to most recently accessed. Eviction is memory-only.
  private remember(hand: number, data: ReplayHandData): void {
    this.cache.delete(hand);
    this.cache.set(hand, data);
    if (this.cache.size > TexasGameRoomDataReplay.CACHE_LIMIT) {
      const oldest = this.cache.keys().next();
      if (!oldest.done) this.cache.delete(oldest.value);
    }
  }

  getCached(hand: number): ReplayHandData | undefined {
    const cached = this.cache.get(hand);
    if (cached) this.remember(hand, cached);
    return cached;
  }
  applyReplay(data: ReplayHandData): void {
    if (!data?.s || !Number.isInteger(data.s.hand) || data.s.hand < 1) throw new Error('Invalid replay hand');
    this.remember(data.s.hand, data);
    if (data.s.hand === this.pendingHandNum) { this.pendingHandNum = -1; this.current = {...data}; }
  }
  setCollected(hand:number,collected:boolean):void {
    const cached=this.cache.get(hand);
    if(cached)this.cache.set(hand,{...cached,collected});
  }
  // Dismissing the panel must not cancel a pending replay or clear its cache.
  releaseCurrent(): void { this.current = null; }
  applyEmpty(): void { this.pendingHandNum = -1; this.releaseCurrent(); }
  clearData(): void { this.cache.clear(); this.applyEmpty(); }

  private updateHand(hand: number, data: ReplayHandData): void {
    this.remember(hand, data);
    if (this.current?.s.hand === hand) this.current = data;
  }
    public mergeWatchedHands(handNum: number, hands: { user_rid: number; data: string }[]) {
        const cached = this.cache.get(handNum);
        if (!cached || !hands || hands.length === 0) return;
        const watched = cached.be_watched_user_hands?.slice() ?? [];
        for (const hand of hands) {
            const index = watched.findIndex(h => h.user_rid === hand.user_rid);
            if (index < 0) watched.push({ user_rid: hand.user_rid, data: hand.data });
            else watched[index] = { ...watched[index]!, data: hand.data };
        }
        this.updateHand(handNum, { ...cached, be_watched_user_hands: watched });
    }

    /** 合并发发看回包的公共牌到缓存,双写并重发数据事件 */
    public mergeViewedPublicCards(handNum: number, viewData: { pub_cards?: string; pub_cards2?: string }) {
        const cached = this.cache.get(handNum);
        if (!cached || !viewData) return;
        const updated = { ...cached };
        if (viewData.pub_cards) updated.pub_cards = this._mergeViewedCardString(cached.pub_cards, viewData.pub_cards);
        if (viewData.pub_cards2) updated.pub_cards2 = this._mergeViewedCardString(cached.pub_cards2, viewData.pub_cards2);
        this.updateHand(handNum, updated);
    }

    private _mergeViewedCardString(cachedCards: string | undefined, viewedCards: string): string {
        const cards = cachedCards ? cachedCards.split(',') : [];
        while (cards.length < 5) cards.push('0');
        const viewed = viewedCards.split(',').filter(card => Number(card) > 0);
        let viewedIndex = 0;
        for (let i = 0; i < 5 && viewedIndex < viewed.length; i++) {
            if (Number(cards[i]) !== 0) continue;
            cards[i] = viewed[viewedIndex++]!;
        }
        return cards.slice(0, 5).join(',');
    }

}
