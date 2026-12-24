import { SpriteAtlas } from '../../SpriteAtlas.js';
import config from './config.json';
import { MotionDiagnostics } from '../../../../../core/TableDiagnostics.js';

export const GATHER_MS = 330;

// CSS ease-in-out, cubic-bezier(.42, 0, .58, 1). Invert x so shared flights
// travel at the same speed as the compositor animations.
export function easeInOut(x: number): number {
  let t = x;
  for (let i = 0; i < 3; i++)
    t -= (t * (1.26 + t * (-.78 + .52 * t)) - x) / (1.26 + t * (-1.56 + 1.56 * t));
  return t * t * (3 - 2 * t);
}

type Flight = { chip: HTMLElement; dx: number; dy: number };
type Batch = { finish: (played: boolean) => void };

export class PotCollection {
  // Each live bet marker owns at most one detached copy. Replacing a seat
  // releases its cache without retaining any player or hand identifiers.
  private readonly pool = new WeakMap<Element, HTMLElement>();
  private batch?: Batch;
  readonly limit: number;
  constructor(reduced: boolean) { this.limit = reduced ? 4 : 9; }

  private copy(node: Element): HTMLElement {
    const art = node.querySelector('svg');
    let chip = this.pool.get(node);
    if (!chip || !!art !== !!chip.firstElementChild) {
      chip = document.createElement('span');
      chip.className = 'mx-collecting-chip';
      chip.setAttribute('aria-hidden', 'true');
      Object.assign(chip.style, { position: 'absolute', pointerEvents: 'none', backgroundRepeat: 'no-repeat' });
      if (!art) SpriteAtlas.paint(chip, config.paths.chip);
      this.pool.set(node, chip);
    }
    if (art && !art.isEqualNode(chip.firstElementChild)) chip.replaceChildren(art.cloneNode(true));
    return chip;
  }

  // Snapshot all seat positions before updating the bets or writing flight styles.
  play(stage: HTMLElement, layer: HTMLElement, target: HTMLElement, deadline = performance.now() + GATHER_MS): void {
    this.cancel();
    const bounds = layer.getBoundingClientRect(), dest = target.getBoundingClientRect();
    if (!bounds.width || !bounds.height || !dest.width || !dest.height) return;
    const sx = layer.clientWidth / bounds.width, sy = layer.clientHeight / bounds.height;
    const endX = dest.left + dest.width / 2, endY = dest.top + dest.height / 2;
    const starts = Array.from(stage.querySelectorAll('.mx-seat-bet:not([hidden]) .mx-seat-bet-chip'),
      node => ({ node, rect: node.getBoundingClientRect() })).filter(({rect}) => rect.width && rect.height);
    const group = new MotionDiagnostics().begin('dx.collect');
    if (!starts.length) { group.seal(); return; }
    const finish = group.reserve();
    group.seal();
    const flights: Flight[] = [];
    const fragment = document.createDocumentFragment();
    for (const {node, rect} of starts) {
      const chip = this.copy(node);
      Object.assign(chip.style, {
        left: `${(rect.left - bounds.left) * sx}px`, top: `${(rect.top - bounds.top) * sy}px`,
        width: `${rect.width * sx}px`, height: `${rect.height * sy}px`,
      });
      fragment.append(chip);
      flights.push({chip, dx: (endX - rect.left - rect.width / 2) * sx, dy: (endY - rect.top - rect.height / 2) * sy});
    }
    layer.append(fragment);

    const animations: Animation[] = [];
    let frame = 0, remaining = flights.length;
    const batch: Batch = { finish: played => {
      if (this.batch !== batch) return;
      this.batch = undefined;
      clearTimeout(timeout);
      if (frame) cancelAnimationFrame(frame);
      for (const anim of animations) {
        anim.onfinish = anim.oncancel = null;
        anim.cancel();
      }
      for (const {chip} of flights) {
        chip.remove();
        chip.style.removeProperty('transform');
      }
      finish(Promise.resolve(played));
    }};
    this.batch = batch;
    // A throttled frame or a missing finish event must not extend the hand.
    const timeout = setTimeout(() => batch.finish(true), Math.max(0, deadline - performance.now()));
    if (flights.length > this.limit) {
      // One shared frame for every visible seat, preserving all paths and the
      // original deadline without queueing extra waves of chips.
      const tick = () => {
        if (this.batch !== batch) return;
        const left = deadline - performance.now();
        if (left <= 0) { batch.finish(true); return; }
        const progress = easeInOut(Math.max(0, 1 - left / GATHER_MS));
        for (const {chip, dx, dy} of flights)
          chip.style.transform = `translate(${dx * progress}px, ${dy * progress}px) scale(${1 - .35 * progress})`;
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    } else {
      for (const {chip, dx, dy} of flights) {
        const anim = chip.animate([
          { transform: 'translate(0, 0) scale(1)' },
          { transform: `translate(${dx}px, ${dy}px) scale(0.65)` },
        ], {duration: GATHER_MS, easing: 'ease-in-out'});
        animations.push(anim);
        anim.onfinish = () => { if (--remaining === 0) batch.finish(true); };
        anim.oncancel = () => batch.finish(false);
      }
    }
  }

  finish(): void { this.batch?.finish(true); }
  cancel(): void { this.batch?.finish(false); }
}
