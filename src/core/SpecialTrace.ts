import { tableDiagnostic } from './TableDiagnostics.js';

const kinds = { squid: 1, settlement: 2, mushroom: 3, critical: 4 } as const;
const engines = { image: 1, spine: 2, dom: 3 } as const;

// Per playback, never per frame. Release means the effect has detached its playback
// resources, not that the browser has reclaimed the decoded image or GPU memory.
export class SpecialTrace {
  private readonly start = performance.now();
  private phase = 0;
  constructor(private kind: keyof typeof kinds, private engine: keyof typeof engines) {
    this.emit(1);
  }
  private emit(phase: number): void {
    if (phase <= this.phase || (this.phase >= 4 && phase !== 7)) return;
    this.phase = phase;
    tableDiagnostic('dx.special', kinds[this.kind], engines[this.engine], phase,
      Math.min(3600000, Math.max(0, Math.round(performance.now() - this.start))));
  }
  playing(): void { this.emit(2); this.emit(3); }
  finish(): void { this.emit(4); }
  release(reason: 'finished' | 'cancelled' | 'failed' = 'cancelled'): void {
    this.emit(reason === 'finished' ? 4 : reason === 'failed' ? 6 : 5);
    this.emit(7);
  }
}

// Native UI animations use pre-existing elements, without a separate asset load.
const nativeTraces = new WeakMap<Animation, SpecialTrace>();
export function cancelTracedAnimation(animation?: Animation): void {
  if (!animation) return;
  // The browser may deliver cancel after the next playback has already started.
  nativeTraces.get(animation)?.release();
  nativeTraces.delete(animation);
  animation.cancel();
}

export function traceAnimation(kind: keyof typeof kinds, animation: Animation): void {
  const trace = new SpecialTrace(kind, 'dom');
  nativeTraces.set(animation, trace);
  trace.playing();
  animation.addEventListener('finish', () => trace.release('finished'), { once: true });
  animation.addEventListener('cancel', () => trace.release(), { once: true });
}
