import type { SeatState } from '../../../data/SeatData.js';
import type { SeatPlacement } from '../../../ui/TableLayout.js';

// Protocol snapshots are cloned for each packet. Compare the small, plain seat
// presentation values rather than their newly allocated object identities.
function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
      a.every((value, index) => sameValue(value, b[index]));
  }
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key =>
    Object.prototype.hasOwnProperty.call(right, key) && sameValue(left[key], right[key]));
}

export function sameSeatRenderState(previous: SeatState | undefined, current: SeatState): boolean {
  // Full sync must still cancel/reconcile in-flight animations.
  return !!previous && current.presentation !== 'sync' && sameValue(previous, current);
}

export function sameSeatPlacement(previous: SeatPlacement | undefined, current: SeatPlacement): boolean {
  return !!previous && sameValue(previous, current);
}
