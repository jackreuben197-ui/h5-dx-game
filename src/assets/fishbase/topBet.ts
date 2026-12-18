/** Keep the single top seat's bet beside its avatar in both portrait ring layouts. */
export function positionTopBet(table: HTMLElement, pot: HTMLElement): void {
  // Start from the layout coordinates, including after a seat rotation or a desk resize.
  for (const node of table.querySelectorAll<HTMLElement>('[data-fish-top-offset]')) {
    node.style.removeProperty('transform');
    delete node.dataset.fishTopOffset;
  }
  const layout = table.dataset.tableLayout;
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
