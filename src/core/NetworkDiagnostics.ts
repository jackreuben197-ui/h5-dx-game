import type { Action } from './types.js';

// Emit only fixed fields to the optional H5 observer. No room, player, amount or packet data.
type NetworkSample =
  | { kind: 'host'; host: string }
  | { kind: 'api'; host: string; path: string; start: number; status: number; result: number }
  | { kind: 'action'; action: number; prepare: number; ms: number; result: number }
  | { kind: 'render'; ms: number };

function emit(detail: NetworkSample) {
  try {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('dx:network', { detail }));
  } catch { /* No diagnostics consumer in standalone or older hosts. */ }
}

export function apiHost(base: string): string {
  try {
    const host = new URL(base, location.href).hostname;
    emit({ kind: 'host', host });
    return host;
  } catch { return ''; }
}

export function apiFinished(host: string, path: string, start: number, status: number, result: number) {
  if (host) emit({ kind: 'api', host, path: path.replace(/\/\d+(?=\/|$)/g, '/:id'), start, status, result });
}

const actions: Action[] = ['fold', 'check', 'call', 'raise', 'allin', 'straddle'];
export function actionFinished(action: Action, start: number, dispatch: number, result: number) {
  emit({ kind: 'action', action: actions.indexOf(action) + 1, prepare: Math.round(dispatch - start),
    ms: Math.round(performance.now() - start), result });
}

// Host updates and table subscribers are synchronous. Never charge a later, unrelated render.
const arrivals = new WeakMap<object, number>();
export function receivedPacket(packet: object, at: number) { arrivals.set(packet, at); }
let rendering: number | undefined;
export function applyActionBroadcast(packet: object, update: () => void) {
  const previous = rendering;
  rendering = arrivals.get(packet);
  try { update(); } finally { rendering = previous; }
}
export function actionRendered() {
  if (rendering === undefined) return;
  const ms = Math.round(performance.now() - rendering);
  rendering = undefined;
  emit({ kind: 'render', ms });
}
