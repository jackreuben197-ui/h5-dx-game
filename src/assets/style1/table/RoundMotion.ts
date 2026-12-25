import { MotionDiagnostics } from '../../../core/TableDiagnostics.js';
import type { Player, TableSnapshot } from '../../../core/types.js';
import type { TableSound } from '../audio/TableSound.js';
import { CardView } from './components/CardView/CardView.js';
import { SpriteAtlas } from './SpriteAtlas.js';
import { easeInOut, GATHER_MS, type PotCollection } from './components/PotView/PotCollection.js';

type Point = { x: number; y: number };
type Deal = {
  card: HTMLElement;
  delay: number;
  slide: number;
  flip: number;
  hold?: number;
  handKey?: string;
};
const center = (box: DOMRect): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/** All distances come from the current rendered layout, including the spectator seat. */
export class RoundMotion {
  private readonly diagnostics = new MotionDiagnostics();
  get activeCount(): number { return this.animations.size + Number(this.sharedPayouts.size > 0); }
  private sharedPayouts = new Set<(now: number | null) => void>();
  private payoutFrame?: number;
  get scheduledCount(): number { return this.timers.size; }
  private animations = new Set<Animation>();
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private cleanup = new Set<() => void>();
  private boardCues = new Set<number>();
  private paid = new Set<number>();
  private settlementPlayed = false;
  private activeHands = new Map<string, { target: HTMLElement; value: number }>();
  private lastSlide = -Infinity;
  private gatherUntil = 0;
  private readonly deckMarker = document.createElement('div');
  private readonly deckCard = new CardView(0).root;
  private deckSettled = false;

  constructor(private stage: HTMLElement, private sound: TableSound, private collection: PotCollection,
    private payoutArt?: (amount: number, bigBlind: number) => string | undefined) {
    this.deckMarker.className = 'mx-round-deck';
    this.deckMarker.setAttribute('aria-hidden', 'true');
    this.deckMarker.hidden = true;
    this.deckMarker.append(this.deckCard);
    this.stage.append(this.deckMarker);
  }

  private later(ms: number, fn: () => void): void {
    if (!ms) { fn(); return; }
    const timer = setTimeout(() => { this.timers.delete(timer); if (!document.hidden) fn(); }, ms);
    this.timers.add(timer);
  }
  private cue(key: Parameters<TableSound['cue']>[0], delay = 0): void {
    const generation = this.sound.playbackGeneration;
    if (this.sound.enabled) this.later(delay, () => {
      if (generation === this.sound.playbackGeneration) this.sound.cue(key);
    });
  }
  private get reduced(): boolean { return matchMedia('(prefers-reduced-motion: reduce)').matches; }
  private seat(id: number): HTMLElement | null { return this.stage.querySelector(`.mx-seat[data-seat="${id}"]`); }
  private deck(): Point {
    return center(this.deckMarker.getBoundingClientRect());
  }
  private updateDeck(state: TableSnapshot, newHand: boolean): void {
    if (newHand) {
      this.deckSettled = false;
      this.deckMarker.hidden = true;
    }
    if (state.handEnded || state.players.some(p => p.settlement?.win || p.settlement?.netChips !== undefined)) {
      this.deckSettled = true;
      this.deckMarker.hidden = true;
    } else if (!this.deckSettled && (state.presentation === 'deal' || state.community.length ||
        state.players.some(p => p.cards.length || p.roundBet))) {
      this.deckMarker.hidden = false;
      CardView.paint(this.deckCard, 0);
    }
  }
  private async play(node: HTMLElement, frames: Keyframe[], duration: number, delay = 0): Promise<boolean> {
    if (this.reduced || !node.isConnected) return node.isConnected;
    const anim = node.animate(frames, { duration, delay, fill: 'backwards', easing: 'ease-in-out' });
    this.animations.add(anim);
    try { await anim.finished; return node.isConnected; }
    catch { return false; }
    finally { this.animations.delete(anim); anim.cancel(); }
  }
  private stageSpace() {
    const stage = this.stage.getBoundingClientRect();
    return { stage, sx: this.stage.clientWidth / stage.width, sy: this.stage.clientHeight / stage.height };
  }
  /** Clone into stage coordinates, optionally off-DOM for a whole deal. */
  private copy(source: HTMLElement, box: DOMRect, at: Point, space = this.stageSpace(),
    parent: HTMLElement | DocumentFragment = this.stage): HTMLElement {
    const { stage, sx, sy } = space;
    const wrap = document.createElement('div');
    wrap.className = 'mx-round-flight';
    wrap.setAttribute('aria-hidden', 'true');
    Object.assign(wrap.style, { position: 'absolute', pointerEvents: 'none', zIndex: '9',
      left: (at.x - box.width / 2 - stage.x) * sx + 'px', top: (at.y - box.height / 2 - stage.y) * sy + 'px',
      width: box.width * sx + 'px', height: box.height * sy + 'px' });
    const art = source.cloneNode(true) as HTMLElement;
    const style = source.isConnected ? getComputedStyle(source) : source.style;
    Object.assign(art.style, { display: 'block', position: 'absolute', inset: '0', margin: '0', width: '100%', height: '100%',
      transform: 'none', translate: 'none', backgroundImage: style.backgroundImage,
      backgroundPosition: style.backgroundPosition, backgroundSize: style.backgroundSize });
    wrap.append(art); parent.append(wrap);
    return wrap;
  }
  private delta(from: Point, to: Point, { sx, sy } = this.stageSpace()): string {
    return `translate(${(to.x-from.x)*sx}px,${(to.y-from.y)*sy}px)`;
  }
  private dealBatch(cards: Deal[], motion?: ReturnType<MotionDiagnostics['begin']>): void {
    if (!cards.length || this.reduced) return;
    const space = this.stageSpace();
    if (!space.stage.width || !space.stage.height) return;
    const deck = this.deck();
    // Snapshot all targets before hiding cards or attaching any flight to the live table.
    const targets = cards.map(request => ({ request, box: request.card.getBoundingClientRect() }));
    const fragment = document.createDocumentFragment();
    const ready = [];
    for (const { request, box } of targets) {
      if (!box.width) continue;
      const at = center(box);
      const flight = this.copy(request.card, box, at, space, fragment);
      ready.push({ request, flight, move: this.delta(at, deck, space) });
    }
    this.stage.append(fragment);
    for (const { request, flight, move } of ready) {
      const track = motion?.reserve();
      const task = this.deal(request, flight, move);
      track?.(task);
    }
  }
  private async deal({ card, delay, slide, flip, hold = 0, handKey }: Deal,
    flight: HTMLElement, move: string): Promise<boolean> {
    const art = flight.firstElementChild as HTMLElement;
    // Clear the cloned face's inline paint before assigning the selected back.
    art.style.removeProperty('background-image');
    CardView.paint(art, 0);
    const hand = { target: card, value: Number(card.dataset.cardValue) };
    if (handKey) this.activeHands.set(handKey, hand);
    card.style.visibility = 'hidden';
    const release = () => {
      if (handKey && this.activeHands.get(handKey) === hand) this.activeHands.delete(handKey);
      hand.target.style.removeProperty('visibility'); flight.remove(); this.cleanup.delete(release);
    };
    this.cleanup.add(release);
    try {
      const arrived = await this.play(flight, [
        { transform: move + ' scale(.4) rotate(-12deg)', opacity: 0 },
        { opacity: 1, offset: .12 }, { transform: 'none', opacity: 1 }
      ], slide, delay);
      if (!arrived || !hand.target.isConnected) return false;
      if (!hand.value) return true;
      if (!await this.play(art, [{ transform: 'scaleX(1)' }, { transform: 'scaleX(.02)' }], flip / 2, hold)) return false;
      if (!hand.target.isConnected || !hand.value) return false;
      CardView.paint(art, hand.value);
      return await this.play(art, [{ transform: 'scaleX(.02)' }, { transform: 'scaleX(1)' }], flip / 2);
    } finally { release(); }
  }
  private async fly(source: HTMLElement, box: DOMRect, from: Point, to: Point, duration: number, delay = 0, fold = 0): Promise<boolean | undefined> {
    if (!box.width || this.reduced) return;
    const flight = this.copy(source, box, from);
    const move = this.delta(from, to);
    try { return await this.play(flight, [{ opacity: 0, offset: 0 }, { opacity: 1, transform: 'none', offset: .02 },
      { opacity: 1, offset: .56 }, { transform: move + (fold ? ` scale(.35) rotate(${fold}deg)` : ' scale(.85)'), opacity: fold ? 0 : 1 }], duration, delay);
    } finally { flight.remove(); }
  }
  prepare(old: TableSnapshot | undefined, state: TableSnapshot, pot: HTMLElement): void {
    const reset = !old || old.handNum !== state.handNum || old.roomID !== state.roomID || old.matchID !== state.matchID;
    this.updateDeck(state, reset);
    if (reset || state.presentation === 'sync' || document.hidden) {
      this.cancel(document.hidden ? 3 : reset ? 1 : 2);
      if (reset) { this.paid.clear(); this.settlementPlayed = false; this.boardCues.clear(); }
      if (state.presentation === 'sync' || document.hidden) {
        state.players.filter(p => p.settlement?.win).forEach(p => this.paid.add(p.seat));
        if (this.paid.size) this.settlementPlayed = true;
      }
      return;
    }
    for (const player of state.players) {
      const previous = old.players.find(p => p.seat === player.seat && p.userRid === player.userRid);
      if (!previous || previous.folded || !player.folded) continue;
      this.cue('fold');
      const fold = this.diagnostics.begin('dx.fold');
      this.seat(player.seat)?.querySelectorAll<HTMLElement>('.mx-hole-cards .mx-card').forEach((card, i) => {
        const b = card.getBoundingClientRect();
        fold.reserve()(this.fly(card, b, center(b), center(pot.getBoundingClientRect()), 220, i * 20, i % 2 ? 12 : -12));
      });
      fold.seal();
    }
  }
  gather(): number {
    const reduced = this.reduced;
    const deadline = performance.now() + GATHER_MS;
    this.gatherUntil = reduced ? 0 : deadline;
    this.cue('collectPot', reduced ? 0 : 270);
    return deadline;
  }
  render(old: TableSnapshot | undefined, state: TableSnapshot, boards: HTMLElement[], pot: HTMLElement): void {
    if (!old || state.presentation === 'sync' || document.hidden || !this.stage.clientWidth) return;
    const same = old.roomID === state.roomID && old.matchID === state.matchID && old.handNum === state.handNum;
    if (!same && state.presentation !== 'deal') return;
    if (state.presentation === 'deal' && (!same || old.presentation !== 'deal' && !old.players.some(p => p.cards.length))) {
      const order = state.dealOrder?.length ? state.dealOrder : state.players.filter(p => p.cards.length).map(p => p.seat)
        .sort((a,b) => (a-(state.dealerSeat ?? 0)-1+state.seatCount)%state.seatCount - (b-(state.dealerSeat ?? 0)-1+state.seatCount)%state.seatCount);
      const count = Math.max(1, ...state.players.map(p => p.cards.length));
      const step = Math.min(80, 1200 / Math.max(1, order.length * count - 1));
      const cards = this.diagnostics.begin('dx.cards');
      const hands: Deal[] = [];
      const animateHands = !this.stage.closest('[data-reduced-rendering]');
      const reduced = this.reduced;
      for (const [index, seat] of order.entries()) {
        this.seat(seat)?.querySelectorAll<HTMLElement>('.mx-hole-cards .mx-card').forEach((card, i) => {
          const delay = reduced ? 0 : (i * order.length + index) * step;
          hands.push({ card, delay, slide: 340, flip: 220, handKey: seat + ':' + i });
        });
      }
      if (animateHands) this.dealBatch(hands, cards);
      // Start the sound timers with the flights, including audio-only reduced rendering.
      for (const { delay } of hands) {
        this.later(delay, () => { if (performance.now() - this.lastSlide >= 295) {
          this.lastSlide = performance.now(); this.cue('deal');
        } });
      }
      cards.seal();
    }
    if (!same) {
      for (const p of state.players) {
        const avatar = this.seat(p.seat)?.querySelector<HTMLElement>('.mx-avatar-fallback');
        if (p.roundBet && avatar) this.bet(p, avatar);
      }
      return;
    }
    const hero = state.players.find(p => p.seat === state.mySeat);
    const previousHero = old.players.find(p => p.seat === state.mySeat);
    if (hero && previousHero && !hero.folded) {
      let reveals: Deal[] | undefined;
      this.seat(hero.seat)?.querySelectorAll<HTMLElement>('.mx-hole-cards .mx-card').forEach((card, i) => {
        const active = this.activeHands.get(hero.seat + ':' + i);
        if (active && card !== active.target) {
          active.target = card; active.value = Number(card.dataset.cardValue); card.style.visibility = 'hidden';
        } else if (!active && !previousHero.cards[i] && hero.cards[i] && previousHero.cards.length) {
          if (!this.stage.closest('[data-reduced-rendering]')) (reveals ??= []).push({ card, delay: 0, slide: 0, flip: 220 });
        }
      });
      if (reveals) this.dealBatch(reveals);
    }
    const speed = state.actions.length === 0 && state.players.some(p => p.action === '全下') ? .72 : 1;
    let boardMotion: ReturnType<MotionDiagnostics['begin']> | undefined;
    let boardCards: (Deal & { index: number })[] | undefined;
    for (const [row, board] of boards.entries()) {
      const before = (row ? old.secondCommunity : old.community) ?? [];
      const now = (row ? state.secondCommunity : state.community) ?? [];
      now.forEach((value, i) => {
        if (!value || before[i]) return;
        const card = board.children[i]?.querySelector<HTMLElement>('.mx-card');
        if (!card) return;
        const delay = this.reduced ? 0 : (i < 3 ? i * 90 : 0) * speed;
        boardMotion ??= this.diagnostics.begin('dx.board');
        (boardCards ??= []).push({ card, index: i, delay, slide: 300 * speed, flip: (i < 3 ? 450 : i === 3 ? 540 : 630) * speed,
          hold: (i < 3 ? i * 165 : 0) * speed });
      });
    }
    if (boardCards) {
      this.dealBatch(boardCards, boardMotion);
      for (const { index: i, delay } of boardCards) {
        if (!this.boardCues.has(i)) {
          this.boardCues.add(i); this.cue('boardDeal', delay);
          if (i >= 3 && this.sound.enabled) {
            const generation = this.sound.playbackGeneration;
            this.later(this.reduced ? 0 : (300 + (i === 3 ? 270 : 315)) * speed, () => {
              if (generation === this.sound.playbackGeneration) this.sound.boardAccent();
            });
          }
        }
      }
    }
    boardMotion?.seal();
    let payout: ReturnType<MotionDiagnostics['begin']> | undefined;
    for (const p of state.players) {
      const prior = old.players.find(v => v.seat === p.seat && v.userRid === p.userRid);
      if (!prior) continue;
      const seat = this.seat(p.seat);
      const avatar = seat?.querySelector<HTMLElement>('.mx-avatar-hit');
      if (!seat || !avatar) continue;
      if ((p.roundBet ?? 0) > (prior.roundBet ?? 0) && !state.handEnded) {
        this.bet(p, avatar);
      }
      if (p.settlement?.win && !this.paid.has(p.seat)) {
        this.paid.add(p.seat);
        const delay = Math.max(0, this.gatherUntil - performance.now());
        const duration = this.reduced ? 0 : 360;
        const amount = p.settlement.win.collectedChips;
        // Keep one slot for a shared frame if more winners arrive in a split pot.
        const shared = this.paid.size >= this.collection.limit;
        payout ??= this.diagnostics.begin('dx.payout');
        if (duration) {
          const track = payout.reserve();
          this.later(delay, () => {
            // The deadline and the last animation callback can land in the
            // same frame. Release the collection layer before starting payout.
            this.collection.finish();
            track(this.flyPayout(pot, avatar, amount, (state.smallBlind ?? 0) * 2, duration, shared));
          });
        }
        seat.classList.add('mx-payout-pending');
        this.later(delay + duration, () => seat.classList.remove('mx-payout-pending'));
        if (!this.settlementPlayed) { this.settlementPlayed = true; this.cue('otherWin', delay + duration); }
      }
    }
    payout?.seal();
  }
  private readonly advancePayouts = () => {
    this.payoutFrame = undefined;
    const now = performance.now();
    this.sharedPayouts.forEach(step => step(now));
    if (this.sharedPayouts.size) this.payoutFrame = requestAnimationFrame(this.advancePayouts);
  };
  private sharedPayout(node: HTMLElement, dx: number, dy: number, duration: number): Promise<boolean> {
    const start = performance.now();
    return new Promise(resolve => {
      const step = (now: number | null) => {
        if (now === null || now - start >= duration || !node.isConnected) {
          this.sharedPayouts.delete(step);
          resolve(now !== null && node.isConnected);
          return;
        }
        // Match the native flight's 85% arrival keyframe and fade-out.
        const progress = easeInOut((now - start) / duration);
        const travel = Math.min(1, progress / .85), fade = Math.max(0, (progress - .85) / .15);
        node.style.transform = `translate(${dx * travel}px, ${dy * travel}px) scale(${.85 + .15 * travel - .2 * fade})`;
        node.style.opacity = String(1 - fade);
      };
      this.sharedPayouts.add(step);
      step(start);
      if (this.payoutFrame === undefined) this.payoutFrame = requestAnimationFrame(this.advancePayouts);
    });
  }
  private async flyPayout(pot: HTMLElement, avatar: HTMLElement, amount: number, bigBlind: number, duration: number, shared: boolean): Promise<boolean | undefined> {
    const origin = pot.getBoundingClientRect(), destination = avatar.getBoundingClientRect();
    if (!origin.width || !destination.width || !this.stage.clientWidth) return;
    const size = destination.width * .4;
    const chip = document.createElement('span');
    chip.className = 'mx-collecting-chip';
    const art = this.payoutArt?.(amount, bigBlind);
    if (art) chip.innerHTML = art;
    else SpriteAtlas.paint(chip, 'raw/ui/chip.png');
    const from = center(origin);
    const flight = this.copy(chip, new DOMRect(0, 0, size, size), from);
    flight.classList.add('mx-payout-flight');
    const svg = flight.querySelector('svg');
    if (svg) svg.style.height = '100%';
    try {
      if (shared) {
        const to = center(destination), rect = this.stage.getBoundingClientRect();
        return await this.sharedPayout(flight, (to.x - from.x) * this.stage.clientWidth / rect.width,
          (to.y - from.y) * this.stage.clientHeight / rect.height, duration);
      }
      const move = this.delta(from, center(destination));
      return await this.play(flight, [
        { transform: 'scale(.85)', opacity: 1 },
        { transform: move, opacity: 1, offset: .85 },
        { transform: move + ' scale(.8)', opacity: 0 },
      ], duration);
    } finally { flight.remove(); }
  }
  private bet(player: Player, avatar: HTMLElement): void {
    const selector = `[data-seat="${player.seat}"] .mx-seat-bet:not([hidden]) .mx-seat-bet-chip`;
    const target = this.stage.querySelector<HTMLElement>(selector);
    if (!target) return;
    const box = target.getBoundingClientRect();
    this.cue(player.action.startsWith('全下') ? 'allin' : 'chips');
    const bet = this.diagnostics.begin('dx.bet');
    bet.reserve()(this.fly(target, box, center(avatar.getBoundingClientRect()), center(box), 200));
    bet.seal();
  }
  cancel(reason = 5): void {
    this.diagnostics.cancel(reason);
    if (this.payoutFrame !== undefined) cancelAnimationFrame(this.payoutFrame);
    this.payoutFrame = undefined;
    this.sharedPayouts.forEach(step => step(null));
    this.animations.forEach(a => a.cancel());
    this.timers.forEach(clearTimeout); this.timers.clear();
    this.cleanup.forEach(fn => fn());
    this.stage.querySelectorAll('.mx-round-flight').forEach(node => node.remove());
    this.stage.querySelectorAll('.mx-payout-pending').forEach(node => node.classList.remove('mx-payout-pending'));
    this.lastSlide = -Infinity; this.gatherUntil = 0;
  }
}
