import { MediaElementSegment } from '../media/MediaElementSegment.js';
import { tableDiagnostic } from '../../../core/TableDiagnostics.js';
import { media } from 'virtual:mx-media';
import { mediaRange, type MediaRule } from './MediaRule.js';
import { retainAudioVoice, retainResourceFootprint, setAudioContextState } from '../../../logic/ResourceFootprint.js';
const MAX_VOICES = 16;
/** One decoded buffer per pack, multiple independently stoppable voices. No game-engine dependency. */
export class AudioSpritePlayer {
  private context?:AudioContext;
  get runningContext(): AudioContext | undefined {
    return this.context?.state === 'running' ? this.context : undefined;
  }
  private buffers=new Map<string,Promise<AudioBuffer>>();
  private readyFiles = new Set<string>();
  private bytes = 0;
  get decodedBytes(): number { return this.bytes; }
  private requests=new Set<AbortController>();
  private voices = new Map<() => void, number>();
  private resuming?: Promise<void>;
  private counts = new Uint16Array(9);
  private muted = false;
  get activeCount(): number { return this.voices.size; }
  get cachedCount(): number { return this.buffers.size; }
  private disposed=false;
  private footprints=new Set<()=>void>();
  // The H5 receiver accepts dx.sound codes 1..8. Aggregate exceptional cases
  // at the existing resource sample, without writing per dropped cue.
  private count(code: number) { this.counts[code] = Math.min(65535, this.counts[code]! + 1); }
  sampleDiagnostics(): void {
    for (let code = 3; code <= 8; code++) {
      if (this.counts[code]) tableDiagnostic('dx.sound', code, this.counts[code]!);
    }
    this.counts.fill(0);
  }
  private recoveryTimer?:ReturnType<typeof setTimeout>;
  private needsReset=false;
  private checkAfterResume=false;
  private kickstart(context:AudioContext):void {
    try{
      if(typeof context.createBuffer!=='function')return;
      const silent=context.createBuffer(1,1,22050);
      const source=context.createBufferSource();
      source.buffer=silent;source.connect(context.destination);source.start(0);
    }catch{/* Best-effort iOS audio session wake. */}
  }
  private probeClock(target:AudioContext):void {
    clearTimeout(this.recoveryTimer);
    const before=typeof target.currentTime==='number'?target.currentTime:null;
    this.recoveryTimer=setTimeout(()=>{
      this.recoveryTimer=undefined;
      if(this.disposed||this.context!==target)return;
      const state=target.state as string;
      const frozen=before!==null && typeof target.currentTime==='number' && target.currentTime<=before;
      if(state!=='running'||frozen)this.needsReset=true;
    },250);
  }
  private stateChanged = () => {
    const state: string | undefined = this.context?.state;
    setAudioContextState(state ?? null);
    if (state === 'running') {
      this.resuming = undefined;
      return;
    }
    this.stop();
    if (state === 'interrupted' || state === 'suspended') {
      this.count(state === 'interrupted' ? 3 : 4);
      this.unlock();
    }
  };
  private releaseContext(): void {
    clearTimeout(this.recoveryTimer);
    this.recoveryTimer = undefined;
    this.needsReset = this.checkAfterResume = false;
    this.resuming = undefined;
    this.stop();
    for (const request of this.requests) request.abort();
    this.requests.clear();
    this.buffers.clear();
    this.readyFiles.clear();
    this.bytes = 0;
    for (const release of this.footprints) release();
    this.footprints.clear();
    const old = this.context;
    this.context = undefined;
    if (old) {
      old.removeEventListener?.('statechange', this.stateChanged);
      old.onstatechange = null;
      if (old.state !== 'closed') void old.close().catch(() => {});
    }
    setAudioContextState(null);
  }
  suspend(): void {
    clearTimeout(this.recoveryTimer);
    this.recoveryTimer = undefined;
    this.stop();
    if (!this.context) return;
    this.checkAfterResume = true;
    if (this.context.state === 'running') void this.context.suspend?.().catch(() => {});
  }
  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) this.stop();
  }
  unlock(gesture = false): boolean {
    if (this.disposed || this.muted || globalThis.document?.hidden) return false;
    const state: string | undefined = this.context?.state;
    const reset = state === 'closed' || (gesture && (this.needsReset || state === 'interrupted'));
    // iOS must see the replacement context inside the original gesture.
    if (reset) this.releaseContext();
    if (!this.context) {
      this.context = new AudioContext();
      if (this.context.addEventListener) this.context.addEventListener('statechange', this.stateChanged);
      else this.context.onstatechange = this.stateChanged;
    }
    const ctx = this.context;
    setAudioContextState(ctx.state);
    if (ctx.state !== 'running' && ctx.state !== 'closed') {
      if (!this.resuming || gesture) {
        const attempt = ctx.resume();
        this.resuming = attempt;
        void attempt.catch(() => this.count(8)).finally(() => {
          if (this.resuming === attempt) this.resuming = undefined;
        });
        this.probeClock(ctx);
      }
      if (gesture) this.kickstart(ctx);
    } else if (reset && gesture) {
      this.kickstart(ctx);
    } else if (this.checkAfterResume) {
      this.checkAfterResume = false;
      this.probeClock(ctx);
    }
    return reset;
  }
  private playable(): AudioContext | undefined {
    this.unlock();
    if (!this.runningContext || this.muted || globalThis.document?.hidden) {
      this.count(5);
      return;
    }
    return this.runningContext;
  }
  // Keep the latest equal-priority cue when full. Never displace a higher priority.
  reserve(cleanup: () => void, priority = 1) {
    if (this.disposed || this.muted || globalThis.document?.hidden) return;
    if (this.voices.size >= MAX_VOICES) {
      this.count(7);
      let victim: (() => void) | undefined, lowest = priority + 1;
      for (const [stop, rank] of this.voices) {
        if (rank < lowest) { lowest = rank; victim = stop; }
      }
      if (!victim) return;
      victim();
    }
    const releaseVoice = retainAudioVoice();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      if (!this.voices.delete(stop)) return;
      clearTimeout(timer);
      releaseVoice();
      cleanup();
    };
    const active = () => this.voices.has(stop);
    const arm = (seconds?: number, loop = false) => {
      clearTimeout(timer);
      if (loop || !active()) return;
      const ms = seconds && Number.isFinite(seconds) ? seconds * 1000 + 2000 : 20000;
      timer = setTimeout(() => { this.count(6); stop(); }, ms);
    };
    this.voices.set(stop, priority);
    arm();
    return { stop, active, arm };
  }
  private buffer(url:string):Promise<AudioBuffer>{
    let task=this.buffers.get(url);if(task)return task;
    const context = this.context;
    if (!context) return Promise.reject(new Error('Missing audio context'));
    const controller=new AbortController();this.requests.add(controller);
    const timeout=setTimeout(()=>controller.abort(),15000);
    task=fetch(url,{signal:controller.signal}).then(response=>{if(!response.ok)throw new Error(`Audio HTTP ${response.status}`);return response.arrayBuffer();})
      .then(data=>{if(this.context!==context)throw new Error('Stale audio context');return context.decodeAudioData(data);})
      .then(buffer => {
        if (this.context !== context) throw new Error('Stale audio decode');
        const bytes = buffer.length * buffer.numberOfChannels * 4;
        this.bytes += bytes;
        this.footprints.add(retainResourceFootprint('audioBuffers', bytes));
        return buffer;
      })
      .catch(error=>{
        if (this.context !== context || this.buffers.get(url) !== task) throw error;
        if (!this.disposed) tableDiagnostic('dx.asset', 2, controller.signal.aborted ? 1 : error?.name === 'EncodingError' ? 3 : 2);
        this.buffers.delete(url);throw error;
      })
      .finally(()=>{clearTimeout(timeout);this.requests.delete(controller);});
    this.buffers.set(url,task);return task;
  }
  preload(path:string):void {
    if(this.disposed || globalThis.document?.hidden)return;this.unlock();const clip=media[path];
    if(clip?.type==='audio'&&clip.playback!=='stream')void this.buffer(clip.url).catch(()=>{});
  }
  play(path:string,rule:MediaRule={},priority=1):()=>void {
    if(this.disposed)return ()=>{};
    const clip=media[path];if(!clip||clip.type!=='audio')return ()=>{};
    if(clip.playback==='stream')return this.stream(clip.url,rule,priority);
    return this.playBuffer(clip.url, clip.start, clip.duration, rule,priority);
  }
  accent(): void {
    const ctx = this.playable();
    if (!ctx) return;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    const task = this.reserve(() => {
      osc.onended = null;
      try { osc.stop(); } catch { /* Not started. */ }
      osc.disconnect(); gain.disconnect();
    }, 0);
    if (!task) return;
    const start = ctx.currentTime;
    osc.frequency.value = 140;
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(.055, start + .012);
    gain.gain.exponentialRampToValueAtTime(.001, start + .16);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.onended = task.stop;
    task.arm(.16);
    osc.start(start); osc.stop(start + .16);
  }
  preloadFile(url: string): void {
    if (!this.disposed && !globalThis.document?.hidden) void this.buffer(url).then(() => {
      if (!this.disposed) this.readyFiles.add(url);
    }).catch(() => {});
  }
  /** A delayed drag sound would report an old position. Never queue it behind decoding or resume. */
  playReadyFile(url: string): void {
    if (this.disposed || !this.readyFiles.has(url)) return;
    if (this.context?.state !== 'running') { this.unlock(); return; }
    this.playFile(url, 0);
  }
  playFile(url: string, priority = 1): void {
    if (!this.disposed) this.playBuffer(url, 0, undefined, {}, priority);
  }
  private playBuffer(url: string, start: number, duration: number | undefined, rule: MediaRule, priority: number): () => void {
    const ctx = this.playable();
    if (!ctx) return () => {};
    let source: AudioBufferSourceNode | undefined, gain: GainNode | undefined;
    const task = this.reserve(() => {
      if (source) {
        source.onended = null;
        try { source.stop(); } catch { /* Already ended or not started. */ }
        source.disconnect(); source = undefined;
      }
      gain?.disconnect(); gain = undefined;
    }, priority);
    if (!task) return () => {};
    void this.buffer(url).then(buffer=>{
      if (!task.active()) return;
      if (ctx !== this.runningContext || globalThis.document?.hidden) {
        this.count(5); task.stop(); return;
      }
      const segment=mediaRange(duration??buffer.duration,rule.start,rule.duration);
      source=ctx.createBufferSource();source.buffer=buffer;
      gain=ctx.createGain();gain.gain.value=Math.max(0,Math.min(1,rule.volume??1));source.connect(gain);gain.connect(ctx.destination);
      source.onended=task.stop;
      task.arm(segment.duration, rule.loop);
      const offset=start+segment.start;
      if(rule.loop){source.loop=true;source.loopStart=offset;source.loopEnd=offset+segment.duration!;source.start(0,offset);}
      else source.start(0,offset,segment.duration);
    }).catch(task.stop);
    return task.stop;
  }
  /** Independent files use the browser media pipeline, never our whole-file decode cache. */
  private stream(url:string,rule:MediaRule,priority:number):()=>void {
    const audio=new Audio();
    const task = this.reserve(() => {
      segment.destroy();
      audio.onplaying=audio.onended=audio.onerror=audio.onpause=null;
      audio.pause();audio.removeAttribute('src');audio.load();
    }, priority);
    if (!task) return () => {};
    const segment = new MediaElementSegment(audio, rule);
    audio.onplaying = () => task.arm(rule.duration ?? audio.duration, rule.loop);
    audio.onerror=task.stop;
    if(!rule.loop){audio.onended=task.stop;audio.onpause=task.stop;}
    audio.src=url;void audio.play().catch(task.stop);return task.stop;
  }
  stop():void {for(const stop of [...this.voices.keys()])stop();}
  destroy():void {
    this.disposed = true;
    this.releaseContext();
  }
}
