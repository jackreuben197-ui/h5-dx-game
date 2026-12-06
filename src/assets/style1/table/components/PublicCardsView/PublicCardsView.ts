import config from './config.json';
import { localFrame } from '../../LocalFrame.js';
import { BindingScope } from '../../../../../binding/BindingScope.js';
import { bindEvent } from '../../../../../binding/bindEvent.js';
import { PublicCardsData, type PublicCardsState } from '../../../../../data/PublicCardsData.js';
import { element, place } from '../../dom.js';
import { CardView } from '../CardView/CardView.js';
import { CardMotion } from '../../CardMotion.js';
import { MotionScope, motion, easing } from '../../motion.js';
import type { PublicCardsComponent } from '../../../../../ui/Components.js';
export type { PublicCardsComponent } from '../../../../../ui/Components.js';
export class PublicCardsView implements PublicCardsComponent {
  readonly root = element('div', 'mx-board');
  readonly frame=localFrame(this.root,config.w,config.h,config.anchor.x,config.anchor.y);
  private bindings = new BindingScope(this);
  private motion = new MotionScope();
  private flip = new CardMotion();
  private previous?: PublicCardsState;
  private fixedSlots = false;
  cardBounds():DOMRect[] { return [...this.root.children].map(node=>node.getBoundingClientRect()); }
  constructor(data: PublicCardsData) {
    this.root.style.setProperty('--mx-board-box-height',`${config.h}px`);
    this.bindings.bind({ board: data });
  }
  setFixedSlots(enabled: boolean): void {
    if (this.fixedSlots === enabled) return;
    this.fixedSlots = enabled;
    if (this.previous) this.onCards({ ...this.previous, presentation: 'sync' });
  }
  @bindEvent(PublicCardsData.CHANGE, 'board')
  private onCards(state: PublicCardsState): void {
    const old = this.previous,
      staticFrame = !old || state.presentation === 'sync' || state.handNum !== old.handNum;
    this.previous = state;
    if (!staticFrame && old.cards.join() === state.cards.join()) { this.emphasize(state); return; }
    this.motion.cancel();
    this.root.replaceChildren();
    let revealedCount = state.cards.length;
    if (this.fixedSlots) {
      while (revealedCount > 0 && state.cards[revealedCount - 1] === 0) revealedCount--;
    }
    const layoutCount = this.fixedSlots ? config.slots.length : revealedCount;
    const showPlaceholders = this.fixedSlots && revealedCount < config.slots.length;
    const visibleCount = showPlaceholders ? layoutCount : revealedCount;
    for (let i = 0; i < visibleCount; i++) {
      const value = state.cards[i];
      const slot = element('span', 'mx-public-slot');
      const x=config.slots[i]??0;
      const pitch=config.slots[1]!-config.slots[0]!;
      const centeredX=config.w/2+(i-(layoutCount-1)/2)*pitch-config.layout.cardWidth/2;
      slot.style.setProperty('--mx-card-centered-x',`${centeredX}px`);
      slot.style.setProperty('--mx-public-index',String(i-(layoutCount-1)/2));
      slot.style.setProperty('--mx-public-original-spread',`${config.slots[0]!-x}px`);
      slot.style.setProperty('--mx-public-centered-spread',`${-i*pitch}px`);
      place(slot,x,0);slot.style.margin='0';
      this.root.append(slot);
      if (value === undefined || i >= revealedCount) {
        slot.classList.add('mx-public-slot-empty');
        slot.setAttribute('aria-hidden', 'true');
        continue;
      }
      const node = new CardView(value).root;
      slot.append(node);
      if (!this.root.closest('.mx-round-motion') && !staticFrame && (this.fixedSlots ? !old.cards[i] : i >= old.cards.length)) {
        if (!this.fixedSlots && !old.cards.length) {
          const offset = 'var(--mx-public-spread-x, var(--mx-public-original-spread))';
          CardView.paint(node, 0);
          const clean = this.motion.cleanup(() => CardView.paint(node, value));
          void this.motion
            .play(slot, [{ transform: `translateX(${offset})` }, { transform: 'none' }], {
              duration: motion.spread,
              easing: easing.out,
            })
            .then((done) => {
              clean();
              if (done) void this.flip.flip(node, value, this.motion);
            });
        } else void this.flip.flip(node, value, this.motion);
      }
    }
    this.emphasize(state);
  }
  private emphasize(state: PublicCardsState): void {
    Array.from(this.root.children).forEach((slot, i) => {
      const card=slot.querySelector<HTMLElement>('.mx-card');
      if(card) CardView.emphasize(card,state.cards[i] ?? 0,state.emphasis,config.layout.emphasisLift);
    });
  }
  cancel(): void {
    this.motion.cancel();
  }
  destroy(): void {
    this.bindings.destroy();
    this.cancel();
    this.root.remove();
  }
}
