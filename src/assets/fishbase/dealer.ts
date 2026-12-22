import { tableLayouts } from '../style1/table/layouts/TableLayoutProfile.js';
import { SeatPosition, SeatPositionCaculator } from '../style1/table/layouts/seat-layout.js';

type Point = readonly [number, number];
type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

const settlementPositions = new WeakMap<HTMLElement, { layoutKey: string; offset: Point }>();
const originalSeats = new SeatPositionCaculator();
const topRow = new Set([SeatPosition.TopMiddleLeft, SeatPosition.TopMiddle, SeatPosition.TopMiddleRight]);

/** Fixed seat anchors for original controls. Never move D in response to other views. */
function classicOpponentOffset(count: number, slot: number, aboveAvatar: number): Point {
  const anchor = tableLayouts.classic.anchors[count]?.[slot];
  if (!anchor) return [0, aboveAvatar];
  // Classic uses 60-unit opponent avatars. The top stack has a bet directly below it.
  if (anchor[1] === 98) {
    const outward = anchor[0] < tableLayouts.classic.width / 2 ? -1 : 1;
    return [outward * 54 / 60, 12 / 60];
  }
  // Side seats: avatar half-height (30), balance (23), gap (5) and badge radius (15).
  return [0, 73 / 60];
}

/** Round and mixed controls keep an opponent's D on its own seat, even during payouts. */
function bettingOpponentBadge(table: HTMLElement, seat: HTMLElement, avatar: DOMRect, viewport: DOMRect,
  diameter: number, belowBalance: boolean): Point {
  const w = avatar.width, cx = avatar.left + w / 2, cy = avatar.top + avatar.height / 2;
  const r = diameter / 2, gap = Math.max(3, w * .05);
  const obstacles: DOMRect[] = [];
  const collect = (scope: Element, selector: string) => {
    for (const node of scope.querySelectorAll(selector)) {
      const box = node.getBoundingClientRect();
      if (box.width && box.height && getComputedStyle(node).visibility === 'visible') obstacles.push(box);
    }
  };
  collect(seat, '.mx-seat-squid,.mx-seat-squid span,.mx-avatar-mic,.mx-player-action,.mx-card-slot,.mx-seat-bet,.mx-seat-bet-chip,.fish-win-anchor,.fish-seat-loss');
  const id = seat.dataset.seat;
  collect(table, `.mx-seat-bets[data-seat="${id}"] :is(.mx-seat-bet,.mx-seat-bet-chip),.mx-seat-action[data-seat="${id}"] .mx-player-action`);
  const info = seat.querySelector('.mx-player-info')?.getBoundingClientRect();
  if (info?.height) obstacles.push(info);
  const candidates: Point[] = [];
  if (belowBalance && info?.height) {
    // Leave room for the next seat and for the top player's bet below the balance.
    const classic = table.dataset.tableLayout === 'classic';
    const center = classic ? info.left + info.width / 2 : cx;
    const y = info.bottom + gap + r;
    candidates.push([center,y]);
    if (classic) {
      // A detached bet may sit directly under the balance. Include the protruding chip.
      const bottom = obstacles.reduce((edge,b) => b.left < center+r && b.right > center-r
        ? Math.max(edge,b.bottom) : edge, info.bottom);
      if (bottom > info.bottom && bottom < info.bottom+w) candidates.push([center,bottom+gap+r]);
    }
    collect(table, `.mx-seat:not([data-seat="${id}"]) :is(.mx-avatar-hit,.mx-player-action,.mx-seat-squid),.mx-pot,.mx-quick-bet,.mx-board`);
    const side = cx < viewport.left + viewport.width / 2 ? 1 : -1;
    const offset = classic ? w * .8 : w * .55;
    candidates.push([cx+side*offset,y], [cx-side*offset,y],
      [info.right+gap+r,info.bottom-r], [info.left-gap-r,info.bottom-r]);
  }
  // Card backs may switch sides. Prefer the same lower-left corner on both sides.
  const left = avatar.left+r, right = avatar.right-r;
  // The professional chip can extend below the top seat's bet. Use half the gap above its balance.
  const drop = !belowBalance && seat.dataset.edge === 'top' && info?.height
    ? Math.max(0, info.top - avatar.bottom) / 2 : 0;
  const bottom = avatar.bottom-r+drop;
  candidates.push([left,bottom],[right,bottom],[left,cy],[right,cy],[cx,bottom]);
  const clear = ([x,y]: Point) => x-r >= viewport.left && x+r <= viewport.right &&
    y-r >= viewport.top && y+r <= viewport.bottom &&
    !obstacles.some(b => x+r+1 > b.left && x-r-1 < b.right && y+r+1 > b.top && y-r-1 < b.bottom);
  return candidates.find(clear) ?? [cx,bottom];
}

/** All comparisons use viewport pixels; only the final point is converted to seat-local units. */
export function positionDealer(table: HTMLElement, count: number, bottomSeat: number, dual: boolean, gameType: number): boolean {
  const badge = table.querySelector<HTMLElement>('.mx-seat > .mx-dealer:not([hidden])');
  const seat = badge?.parentElement;
  if (!badge || !seat) return false;
  const avatar = seat.querySelector('.mx-avatar-fallback')?.getBoundingClientRect();
  const frame = seat.getBoundingClientRect();
  if (!avatar?.width || !frame.width || !seat.offsetWidth) return false;
  const viewport = table.getBoundingClientRect();
  const zoom = frame.width / seat.offsetWidth;
  const w = avatar.width, cx = avatar.left + w / 2, cy = avatar.top + avatar.height / 2;
  const slot = (Number(seat.dataset.seat) - bottomSeat + count) % count;
  const layout = table.dataset.tableLayout;
  const ring = layout === 'balanced' || layout === 'oval';
  const portrait = table.dataset.orientation !== 'landscape';
  const inward = cx <= viewport.left + viewport.width / 2 ? 1 : -1;
  // The oval reference keeps a 20.9-unit badge on both its 58.5-unit hero and 70-unit opponents.
  const ovalHero = layout === 'oval' && slot === 0;
  const referenceWidth = ovalHero ? 58.5 : 70;
  const classic = portrait && layout === 'classic';
  const classicUnit = w / (slot === 0 ? 60 : 62);
  // Match BettingLayout.active: spectators and landscape keep the original seat geometry.
  const betting = table.dataset.bettingLayout;
  const newControls = portrait && (betting === 'mixed' || betting === 'round') &&
    !!table.querySelector('.mx-seat.mx-seat-mine');
  const bettingHero = newControls && seat.classList.contains('mx-seat-mine');
  const ringAnchor = portrait && ring && !newControls ? tableLayouts[layout].anchors[count]?.[slot] : undefined;
  const ringSide = ringAnchor?.[0] === 30 || ringAnchor?.[0] === 410;
  // The pair beside the board has only a quarter-avatar gap between the squid and card backs.
  const besideBoard = ringSide && ringAnchor?.[1] === 324;
  const originalTop = layout === 'original' && (portrait
    ? topRow.has(originalSeats.getPositions(count)?.[slot] ?? SeatPosition.Default)
    : seat.dataset.edge === 'top');
  const diameter = layout === 'original' ? w * (slot === 0 || originalTop ? .30 : .38)
    : besideBoard ? w / 4
    : bettingHero ? w * .498
    : classic ? 30 * classicUnit
    : w * (portrait && ring ? 20.9 / referenceWidth : .38);
  const radius = diameter / 2 + 2;
  const place = ([x,y]: Point) => {
    badge.style.setProperty('--fish-dealer-size',diameter/zoom+'px');
    badge.style.setProperty('--fish-dealer-x',(x-frame.left)/zoom+'px');
    badge.style.setProperty('--fish-dealer-y',(y-frame.top)/zoom+'px');
    return seat.getAnimations().some(animation => animation.playState === 'running');
  };
  if (layout === 'original') {
    // Reserve the top row's lower edge for bets. Leave space for the action pill above the avatar.
    settlementPositions.delete(badge);
    if (originalTop) return place([cx, avatar.top - w * .12 - diameter / 2]);
    const info = seat.querySelector('.mx-player-info')?.getBoundingClientRect();
    if (!info?.height) return false;
    return place([info.left + info.width / 2, info.bottom + Math.max(2.5, w * .05) + diameter / 2]);
  }
  if (!newControls) {
    settlementPositions.delete(badge);
    const aboveAvatar = -.5 - radius / w;
    let offset: Point = slot === 0 ? [-.72, .16] : [0, aboveAvatar];
    if (besideBoard) {
      // Balanced's professional chips sit closer to the avatar than oval's.
      offset = [inward * (layout === 'balanced' ? 29 : 32) / 70, 0];
    } else if (ring && portrait && slot !== 0) {
      offset = [(ringSide ? inward : 1) * 51.5 / 70, 50.2 / 70];
    } else if (classic && slot !== 0) {
      offset = classicOpponentOffset(count, slot, aboveAvatar);
    } else if (ring && portrait) {
      const heroWidth = ovalHero ? referenceWidth : 72;
      offset = [-42 / heroWidth, 10 / heroWidth];
    } else if (classic) {
      // Stay left of the hero and below the hand type, clear of the raise button.
      offset = seat.classList.contains('mx-seat-mine') ? [-50 / 55, 8 / 55] : [0, aboveAvatar];
    }
    return place([cx + offset[0] * w, cy + offset[1] * w]);
  }
  if (slot !== 0) {
    settlementPositions.delete(badge);
    return place(bettingOpponentBadge(table, seat, avatar, viewport, diameter, !ring));
  }
  // Only the local seat with round or mixed controls needs board and payout avoidance.
  const preferred: Point = [1 / 3, .22];
  // Each board's frame reserves all five cards even before the flop. Allow for a raised winning card.
  const boards: Box[] = Array.from(table.querySelectorAll('.mx-board')).slice(0,dual ? 2 : 1).map(node => {
    const b = node.getBoundingClientRect();
    return {left:b.left, right:b.right, top:b.top - b.height * .2, bottom:b.bottom + 2};
  });
  const labels = Array.from(seat.querySelectorAll('.mx-player-info,.mx-hole-cards .mx-card-slot,.mx-player-action,.mx-seat-bet'))
    .filter(node => node.getClientRects().length && getComputedStyle(node).visibility === 'visible')
    .map(node => node.getBoundingClientRect());
  const name = seat.querySelector('.mx-player-name');
  if (name?.getClientRects().length && getComputedStyle(name).visibility === 'visible') {
    const text = document.createRange();
    text.selectNodeContents(name.querySelector('.mx-seat-info-text') ?? name);
    const ink = text.getBoundingClientRect(), clip = name.getBoundingClientRect();
    if (ink.width && clip.width) labels.push(DOMRect.fromRect({
      x: Math.max(ink.left,clip.left), y: clip.top,
      width: Math.max(0,Math.min(ink.right,clip.right)-Math.max(ink.left,clip.left)), height: clip.height,
    }));
  }
  const detachedBet = table.querySelector(`.mx-seat-bets[data-seat="${seat.dataset.seat}"] .mx-seat-bet:not([hidden])`);
  if (detachedBet?.getClientRects().length) labels.push(detachedBet.getBoundingClientRect());
  const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high));
  const candidates: Point[] = [preferred, [inward*.46,-.46], [inward*.46,.46], [-inward*.46,-.46], [-inward*.46,.46], [0,-.72], [0,.72]]
    .map(([x,y]) => [cx+x*w,cy+y*w] as Point);
  const [px,py] = candidates[0]!;
  for (const b of boards) candidates.push([px,b.top-radius],[px,b.bottom+radius],[b.left-radius,py],[b.right+radius,py]);
  const hits = (x: number, y: number, b: Box) =>
    x+radius>b.left && x-radius<b.right && y+radius>b.top && y-radius<b.bottom;
  let best: Point = [cx,cy], score = Infinity;
  for (const [x,y] of candidates) {
    const ax = clamp(x,viewport.left+radius,viewport.right-radius);
    const ay = clamp(y,viewport.top+radius,viewport.bottom-radius);
    const cost = Math.hypot(ax-px,ay-py) + (boards.some(b => hits(ax,ay,b)) ? viewport.height+viewport.width : 0) * 10
      + (labels.some(b => hits(ax,ay,b)) ? w * 1.5 : 0);
    if (cost < score) { best = [ax,ay]; score = cost; }
  }
  // Measure the stationary wrapper even while the payout flight hides its label.
  // fish-win-rise starts 35% of the label height below its final position.
  const amounts: Box[] = [];
  for (const anchor of table.querySelectorAll('.fish-winning-seat .fish-win-anchor, .fish-seat-loss:not([hidden])')) {
    const b = anchor.getBoundingClientRect();
    if (b.width && b.height) amounts.push({left:b.left, right:b.right, top:b.top, bottom:b.bottom + .35*b.height});
  }
  if (!amounts.length) {
    settlementPositions.delete(badge);
  } else {
    const obstacles = [...boards, ...amounts];
    const clear = (x: number, y: number) =>
      x >= viewport.left+radius && x <= viewport.right-radius && y >= viewport.top+radius && y <= viewport.bottom-radius &&
      !obstacles.some(b => hits(x,y,b));
    const layoutKey = [layout, betting, count, slot, dual, gameType, w, viewport.width, viewport.height].join('/');
    const cached = settlementPositions.get(badge);
    if (cached?.layoutKey === layoutKey && clear(cx+cached.offset[0], cy+cached.offset[1])) {
      best = [cx+cached.offset[0], cy+cached.offset[1]];
    } else if (!clear(...best)) {
      const [x0,y0] = best;
      const inside = cx + inward*(w/2+radius);
      const xs = new Set([inside,x0,cx,viewport.left+radius,viewport.right-radius]);
      const ys = new Set([cy,cy+avatar.height/2,y0,viewport.top+radius,viewport.bottom-radius]);
      // Obstacle edges also supply valid positions in narrow gaps beside a board.
      for (const b of [...obstacles, ...labels]) {
        xs.add(b.left-radius); xs.add(b.right+radius);
        ys.add(b.top-radius); ys.add(b.bottom+radius);
      }
      let distance = Infinity;
      for (const x of xs) for (const y of ys) {
        if (!clear(x,y)) continue;
        const cost = Math.hypot(x-x0,y-y0) + (hits(x,y,avatar) ? w : 0)
          + (labels.some(b => hits(x,y,b)) ? viewport.width+viewport.height : 0);
        if (cost < distance) { distance = cost; best = [x,y]; }
      }
    }
    settlementPositions.set(badge, {layoutKey, offset:[best[0]-cx,best[1]-cy]});
  }
  return place(best);
}
