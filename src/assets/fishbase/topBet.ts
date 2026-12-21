/** Classic's detached lower bets share a row with the hero on short portrait screens. */
function positionClassicLowerBets(table: HTMLElement): void {
  const bets = table.querySelectorAll<HTMLElement>('.mx-seat-bets .mx-seat-bet[data-lower-side]:not([hidden])');
  if (!bets.length) return;
  const hero = table.querySelector<HTMLElement>('.mx-seat-mine');
  const avatar = hero?.querySelector('.mx-avatar-fallback')?.getBoundingClientRect();
  if (!hero || !avatar?.width) return;
  const bounds = table.getBoundingClientRect();
  const gap = Math.max(3, avatar.width * .08);
  const id = hero.dataset.seat;
  const boxes = (scope: Element, selector: string) => Array.from(scope.querySelectorAll(selector))
    .filter(node => node.getClientRects().length && getComputedStyle(node).visibility === 'visible')
    .map(node => node.getBoundingClientRect()).filter(b => b.width && b.height);
  const quick = boxes(table, '.mx-quick-bet,.mx-quick-value-bg');
  const reserved = [avatar, ...quick,
    ...boxes(hero, '.mx-seat-squid,.mx-seat-squid span,.mx-player-action,.mx-card-slot,.mx-player-info'),
    ...boxes(table, `.mx-seat-action[data-seat="${id}"] .mx-player-action,.mx-seat-bet-mine,.mx-seat-bet-mine .mx-seat-bet-chip`)];
  for (const bet of bets) {
    const b = bet.getBoundingClientRect();
    if (!b.width || !bet.offsetWidth) continue;
    const chip = bet.querySelector('.mx-seat-bet-chip')?.getBoundingClientRect();
    const left = chip?.width ? Math.min(b.left, chip.left) : b.left;
    const right = chip?.width ? Math.max(b.right, chip.right) : b.right;
    const top = chip?.width ? Math.min(b.top, chip.top) : b.top;
    const bottom = chip?.width ? Math.max(b.bottom, chip.bottom) : b.bottom;
    const width = right-left, height = bottom-top;
    const hits = (x: number, y: number, box: DOMRect) => x < box.right+gap && x+width > box.left-gap &&
      y < box.bottom+gap && y+height > box.top-gap;
    if (!reserved.some(box => hits(left,top,box))) continue;

    const seat = table.querySelector(`.mx-seat[data-seat="${bet.parentElement?.dataset.seat}"]`);
    const name = seat?.querySelector('.mx-player-name')?.getBoundingClientRect();
    if (!seat || !name?.width) continue;
    const side = left < bounds.left + bounds.width/2;
    const blocked = [...reserved, ...boxes(seat, '.mx-avatar-fallback,.mx-player-action,.mx-seat-squid,.mx-seat-squid span')];
    // Stay beside the nickname first. With five quick bets, use the outside margin above it.
    // Keep the chip close to the nickname so the previous seat's dealer still fits above it.
    const above = name.top-2-height;
    const edge = side ? Math.min(left, ...quick.map(q => q.left-gap-width))
      : Math.max(left, ...quick.map(q => q.right+gap));
    const candidates = [[left,name.bottom-height],[left,above],[edge,above],
      [left,Math.min(above,...quick.map(q => q.top-gap-height))]] as const;
    const target = candidates.find(([x,y]) => x >= bounds.left && x+width <= bounds.right && y >= bounds.top &&
      (y <= above || !hits(x,y,name)) && !blocked.some(box => hits(x,y,box)));
    if (!target) continue;
    const scale = b.width / bet.offsetWidth;
    bet.style.transform = `translate(${(target[0]-left)/scale}px,${(target[1]-top)/scale}px)`;
    bet.dataset.fishLowerOffset = 'true';
  }
}

/** Keep the single top seat's bet beside its avatar in both portrait ring layouts. */
export function positionTopBet(table: HTMLElement, pot: HTMLElement): void {
  // Start from the layout coordinates, including after a seat rotation or a desk resize.
  for (const node of table.querySelectorAll<HTMLElement>('[data-fish-top-offset],[data-fish-lower-offset]')) {
    node.style.removeProperty('transform');
    delete node.dataset.fishTopOffset;
    delete node.dataset.fishLowerOffset;
  }
  const layout = table.dataset.tableLayout;
  if (layout === 'classic' && table.dataset.orientation === 'portrait' &&
      (table.dataset.bettingLayout === 'mixed' || table.dataset.bettingLayout === 'round')) {
    positionClassicLowerBets(table);
    return;
  }
  if (table.dataset.orientation !== 'portrait' || (layout !== 'balanced' && layout !== 'oval')) return;
  const seat = table.querySelector('.mx-seat[data-edge="top"]:not(.mx-seat-mine)');
  const bet = seat?.querySelector<HTMLElement>('.mx-seat-bet:not([hidden])');
  if (!bet) return;
  const b = bet.getBoundingClientRect(), p = pot.getBoundingClientRect();
  if (!b.width || !p.width || !bet.offsetWidth) return;
  const scale = b.width / bet.offsetWidth;
  const avatar = seat?.querySelector('.mx-avatar-hit')?.getBoundingClientRect();
  if (!avatar?.width) return;
  // The classic chip protrudes outside the amount frame.
  const chip = bet.querySelector('.mx-seat-bet-chip')?.getBoundingClientRect();
  const start = chip?.width ? Math.min(b.left, chip.left) : b.left;
  const end = chip?.width ? Math.max(b.right, chip.right) : b.right;
  // Reserve the action timer's halo even before this seat starts acting.
  const gap = avatar.width * .32;
  const viewport = table.getBoundingClientRect();
  const right = avatar.right + gap - start;
  const dx = end + right <= viewport.right - 4 ? right : Math.max(viewport.left + 4 - start, avatar.left - gap - end);
  const y = Math.min(avatar.top + (avatar.height-b.height)/2, p.top-4-b.height);
  bet.style.transform = `translate(${dx/scale}px,${(y-b.top)/scale}px)`;
  bet.dataset.fishTopOffset = 'true';
}
