/** Preserve board order for both incremental and cumulative watch replies. */
export function mergeViewedPublicCards(current: readonly number[], incoming: readonly number[]): number[] {
  let overlap = Math.min(current.length, incoming.length);
  while (overlap > 0 && !incoming.slice(0, overlap).every((card, i) => card === current[current.length - overlap + i])) overlap--;
  const cards = [...current, ...incoming.slice(overlap)];
  if (cards.length > 5 || cards.some(card => !Number.isInteger(card) || card <= 0) || new Set(cards).size !== cards.length)
    throw new Error('公共牌回包无效，需要同步');
  return cards;
}
