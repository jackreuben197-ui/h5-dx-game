/** Resolve the balanced portrait top bet after the avatar, pot and text have been sized. */
export function positionTopBet(table: HTMLElement, pot: HTMLElement): void {
  // Start from the layout coordinates, including after a seat rotation or a desk resize.
  for (const node of table.querySelectorAll<HTMLElement>('[data-fish-top-offset]')) {
    node.style.removeProperty('transform');
    delete node.dataset.fishTopOffset;
  }
  if (table.dataset.orientation !== 'portrait' || table.dataset.tableLayout !== 'balanced') return;
  const seat = table.querySelector('.mx-seat[data-edge="top"]:not(.mx-seat-mine)');
  const bet = seat?.querySelector<HTMLElement>('.mx-seat-bet:not([hidden])');
  if (!bet) return;
  const b = bet.getBoundingClientRect(), p = pot.getBoundingClientRect();
  if (!b.width || !p.width || !bet.offsetWidth) return;
  const scale = b.width / bet.offsetWidth;
  const ear = parseFloat(getComputedStyle(pot, '::after').width) * p.width / pot.offsetWidth || 0;
  const gap = Math.max(4, b.height * .25);
  if (b.bottom + gap <= p.top || b.top >= p.bottom + gap ||
      b.right + gap <= p.left - ear || b.left >= p.right + ear + gap) return;
  const avatar = seat?.querySelector('.mx-avatar-hit')?.getBoundingClientRect();
  if (!avatar?.width) return;
  const viewport = table.getBoundingClientRect();
  const right = avatar.right + gap, left = avatar.left - gap - b.width;
  const x = right + b.width <= viewport.right - gap ? right : Math.max(viewport.left + gap, left);
  const y = Math.min(avatar.top + (avatar.height-b.height)/2, p.top-gap-b.height);
  bet.style.transform = `translate(${(x-b.left)/scale}px,${(y-b.top)/scale}px)`;
  bet.dataset.fishTopOffset = 'true';
}
