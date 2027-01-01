import { actionRendered } from './NetworkDiagnostics.js';
// Same-page, optional H5 listener. Never forward packet fields, errors or player identifiers.
const motions = ['dx.cards', 'dx.board', 'dx.bet', 'dx.fold', 'dx.collect', 'dx.payout'] as const;
type Motion = (typeof motions)[number];
type EventName = 'dx.deal' | 'dx.winner' | 'dx.clear' | Motion | 'dx.sample' | 'dx.release'
  | 'dx.mode' | 'dx.special' | 'dx.panels' | 'dx.entry' | 'dx.leave' | 'dx.leaveStep' | 'dx.link'
  | 'dx.perf' | 'dx.countdown' | 'dx.input' | 'dx.inputTrail' | 'dx.recovery'
  | 'dx.resources' | 'dx.scene' | 'dx.load' | 'dx.cancel' | 'dx.asset' | 'dx.sound' | 'dx.build';

// Only the current room can request a render. No packet or room identifiers cross this boundary.
export function tableUpdateExpected(): void {
  try { window.dispatchEvent(new Event('dx:table-update')); } catch { /* Optional H5 observer. */ }
}

export function tableRendered(): void {
  actionRendered();
  try { window.dispatchEvent(new Event('dx:table-render')); } catch { /* Optional H5 observer. */ }
}

export function tableDiagnostic(event: EventName, ...values: number[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('dx:table-diagnostic', { detail: { event, values } }));
  } catch { /* Diagnostics must not affect gameplay or standalone previews. */ }
}

// One start and one terminal result per batch, even for split pots and cancelled timers.
export class MotionDiagnostics {
  private active = new Set<(reason: number) => void>();

  cancel(reason = 0): void {
    for (const stop of this.active) stop(reason);
  }

  begin(event: Motion) {
    const start = performance.now();
    let pending = 1, played = false, result = 1;
    const finish = (status: number, reason = 0) => {
      if (!this.active.delete(cancel)) return;
      tableDiagnostic(event, status, Math.round(performance.now() - start));
      if (reason) tableDiagnostic('dx.cancel', motions.indexOf(event) + 1, reason);
    };
    const cancel = (reason: number) => finish(4, reason);
    this.active.add(cancel);
    tableDiagnostic(event, 0, 0);
    const done = (status: number) => {
      if (status === 1) played = true;
      if (status === 3 || (status === 4 && result !== 3)) result = status;
      if (--pending === 0) finish(result === 1 && !played ? 2 : result, result === 4 ? 6 : 0);
    };
    return {
      reserve: () => {
        pending++;
        return (task: Promise<boolean | undefined>) => {
          void task.then(ok => done(ok === undefined ? 2 : ok ? 1 : 4), () => done(3));
        };
      },
      seal: () => done(2),
    };
  }
}
