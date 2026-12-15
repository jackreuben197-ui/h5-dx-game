// Same-page, optional H5 listener. Never forward packet fields, errors or player identifiers.
type EventName = 'dx.deal' | 'dx.winner' | 'dx.clear' | 'dx.cards' | 'dx.payout'
  | 'dx.sample' | 'dx.release';

export function tableDiagnostic(event: EventName, ...values: number[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('dx:table-diagnostic', { detail: { event, values } }));
  } catch { /* Diagnostics must not affect gameplay or standalone previews. */ }
}

// One start and one terminal result per batch, even for split pots and cancelled timers.
export class MotionDiagnostics {
  private active = new Set<() => void>();

  cancel(): void {
    for (const stop of this.active) stop();
  }

  begin(event: 'dx.cards' | 'dx.payout') {
    const start = performance.now();
    let pending = 1, played = false, result = 1;
    const finish = (status: number) => {
      if (this.active.delete(cancel)) tableDiagnostic(event, status, Math.round(performance.now() - start));
    };
    const cancel = () => finish(4);
    this.active.add(cancel);
    tableDiagnostic(event, 0, 0);
    const done = (status: number) => {
      if (status === 1) played = true;
      if (status === 3 || (status === 4 && result !== 3)) result = status;
      if (--pending === 0) finish(result === 1 && !played ? 2 : result);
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
