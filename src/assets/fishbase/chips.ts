// Denominations are expressed in big blinds, independent of the amount label.
const chips = [
  { value: 500, face: '#55307F', side: '#3B1F5C', edge: '#E9D27A' },
  { value: 100, face: '#2A2D34', side: '#1B1D22', edge: '#D2B77E' },
  { value: 25, face: '#16774D', side: '#0E5A3A', edge: '#F3EEE6' },
  { value: 5, face: '#B8262F', side: '#9E1B26', edge: '#F3EEE6' },
  { value: 1, face: '#F2EFE8', side: '#C9C4BA', edge: '#3A3D44' },
] as const;

function coin(chip: typeof chips[number]): string {
  return `<circle r="9.6" fill="${chip.face}"/><circle r="8" fill="none" stroke="${chip.edge}" stroke-width="2.6" stroke-dasharray="3.14 3.14"/><circle r="5.4" fill="none" stroke="${chip.edge}" stroke-width="1"/>`;
}

export function fishbaseChipArt(amount: number, bigBlind: number, kind: 'bet' | 'pool'): string {
  const bb = Number.isFinite(amount) && bigBlind > 0 ? Math.max(0, amount / bigBlind) : 0;
  let remaining = Math.floor(bb + 1e-9);
  let body: string;
  let box: string;
  if (kind === 'pool') {
    const chip = chips.find(item => remaining >= item.value) ?? chips[4];
    body = coin(chip);
    box = '-10 -10 20 20';
  } else {
    const stacks = chips.map(chip => {
      const count = Math.floor(remaining / chip.value);
      remaining %= chip.value;
      return { chip, count };
    }).filter(stack => stack.count > 0);
    if (!stacks.length) stacks.push({ chip: chips[4], count: 1 });
    // Distribute the visible chips over up to four overlapping stacks.
    const total = stacks.reduce((sum, stack) => sum + stack.count, 0);
    const budget = Math.min(16, Math.round(1 + 1.9 * Math.log2(1 + bb)));
    const layers = stacks.map(() => 1);
    for (let n = stacks.length; n < budget; n++) {
      const deficits = stacks.map((stack, i) => budget * stack.count / total - layers[i]!);
      layers[deficits.indexOf(Math.max(...deficits))]!++;
    }
    const visible = stacks.flatMap(({chip}, i) => Array<typeof chip>(layers[i]!).fill(chip));
    const slots = budget <= 3 ? [[0, 0]] : budget <= 7 ? [[-4,-3],[4,1]] :
      budget <= 11 ? [[-5,-4],[5,-3],[0,1]] : [[0,-8],[5,-4],[-5,-3],[0,1]];
    let top = 0;
    body = slots.map(([x,y], i) => {
      const pile = visible.splice(0, Math.ceil(visible.length / (slots.length - i)));
      return pile.map((chip, j) => {
        const cy = y! - (j + 1) * 2.8;
        top = Math.min(top, cy - 3.6);
        return `<g transform="translate(${x} ${cy})"><path d="M-10 0v2.8a10 3.6 0 0 0 20 0V0a10 3.6 0 0 1-20 0" fill="${chip.side}"/><path d="M-7 2.6v2.3 M0 3.6v2.3 M7 2.6v2.3" stroke="${chip.edge}" stroke-width="1.7"/><ellipse rx="10" ry="3.6" fill="${chip.face}"/><ellipse rx="8" ry="2.6" fill="none" stroke="${chip.edge}" stroke-width="1" stroke-dasharray="2 2"/><ellipse rx="4.4" ry="1.4" fill="${chip.side}"/></g>`;
      }).join('');
    }).join('');
    box = `-10 ${top} 20 ${5.2 + slots[slots.length - 1]![1]! - top}`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="${box}" aria-hidden="true" style="display:block;height:auto;overflow:visible">${body}</svg>`;
}
