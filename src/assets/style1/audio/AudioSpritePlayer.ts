import { MediaElementSegment } from '../media/MediaElementSegment.js';
import { tableDiagnostic } from '../../../core/TableDiagnostics.js';
import { media } from 'virtual:mx-media';
import { mediaRange, type MediaRule } from './MediaRule.js';
import { retainResourceFootprint } from '../../../logic/ResourceFootprint.js';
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
  private voices=new Set<()=>void>();
  get activeCount(): number { return this.voices.size; }
  get cachedCount(): number { return this.buffers.size; }
  private disposed=false;
  private footprints=new Set<()=>void>();
  unlock():void {
    if(this.disposed)return;
    this.context??=new AudioContext();
    if(this.context.state==='suspended')void this.context.resume().catch(()=>{});
  }
  private buffer(url:string):Promise<AudioBuffer>{
    let task=this.buffers.get(url);if(task)return task;
    const controller=new AbortController();this.requests.add(controller);
    const timeout=setTimeout(()=>controller.abort(),15000);
    task=fetch(url,{signal:controller.signal}).then(response=>{if(!response.ok)throw new Error(`Audio HTTP ${response.status}`);return response.arrayBuffer();})
      .then(data=>{if(this.disposed)throw new Error('Audio player disposed');return this.context!.decodeAudioData(data);})
      .then(buffer => {
        if (!this.disposed) {
          const bytes = buffer.length * buffer.numberOfChannels * 4;
          this.bytes += bytes;
          this.footprints.add(retainResourceFootprint('audioBuffers', bytes));
        }
        return buffer;
      })
      .catch(error=>{
        if (!this.disposed) tableDiagnostic('dx.asset', 2, controller.signal.aborted ? 1 : error?.name === 'EncodingError' ? 3 : 2);
        this.buffers.delete(url);throw error;
      })
      .finally(()=>{clearTimeout(timeout);this.requests.delete(controller);});
    this.buffers.set(url,task);return task;
  }
  preload(path:string):void {
    if(this.disposed)return;this.unlock();const clip=media[path];
    if(clip?.type==='audio'&&clip.playback!=='stream')void this.buffer(clip.url).catch(()=>{});
  }
  play(path:string,rule:MediaRule={}):()=>void {
    if(this.disposed)return ()=>{};
    const clip=media[path];if(!clip||clip.type!=='audio')return ()=>{};
    if(clip.playback==='stream')return this.stream(clip.url,rule);
    return this.playBuffer(clip.url, clip.start, clip.duration, rule);
  }
  accent(): void {
    if (!this.context || this.disposed) return;
    const ctx = this.context, osc = ctx.createOscillator(), gain = ctx.createGain();
    const start = ctx.currentTime;
    osc.frequency.value = 140;
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(.055, start + .012);
    gain.gain.exponentialRampToValueAtTime(.001, start + .16);
    osc.connect(gain); gain.connect(ctx.destination);
    const stop = () => { osc.disconnect(); gain.disconnect(); this.voices.delete(stop); };
    this.voices.add(stop); osc.onended = stop;
    osc.start(start); osc.stop(start + .16);
  }
  preloadFile(url: string): void {
    if (!this.disposed) void this.buffer(url).then(() => {
      if (!this.disposed) this.readyFiles.add(url);
    }).catch(() => {});
  }
  /** A delayed drag sound would report an old position. Never queue it behind decoding or resume. */
  playReadyFile(url: string): void {
    if (this.disposed || !this.readyFiles.has(url)) return;
    if (this.context?.state !== 'running') { this.unlock(); return; }
    this.playFile(url);
  }
  playFile(url: string): void {
    if (!this.disposed) this.playBuffer(url, 0, undefined, {});
  }
  private playBuffer(url: string, start: number, duration: number | undefined, rule: MediaRule): () => void {
    this.unlock();let cancelled=false,source:AudioBufferSourceNode|undefined,gain:GainNode|undefined;
    const stop=()=>{cancelled=true;source?.stop();source?.disconnect();gain?.disconnect();source=undefined;gain=undefined;this.voices.delete(stop);};
    this.voices.add(stop);
    void this.buffer(url).then(buffer=>{
      if(cancelled||this.disposed)return;
      const segment=mediaRange(duration??buffer.duration,rule.start,rule.duration);
      source=this.context!.createBufferSource();source.buffer=buffer;
      gain=this.context!.createGain();gain.gain.value=Math.max(0,Math.min(1,rule.volume??1));source.connect(gain);gain.connect(this.context!.destination);
      source.onended=()=>{source?.disconnect();gain?.disconnect();source=undefined;gain=undefined;this.voices.delete(stop);};
      const offset=start+segment.start;
      if(rule.loop){source.loop=true;source.loopStart=offset;source.loopEnd=offset+segment.duration!;source.start(0,offset);}
      else source.start(0,offset,segment.duration);
    }).catch(()=>stop());
    return stop;
  }
  /** Independent files use the browser media pipeline, never our whole-file decode cache. */
  private stream(url:string,rule:MediaRule):()=>void {
    const audio=new Audio();
    const segment=new MediaElementSegment(audio,rule);let cancelled=false;
    const stop=()=>{
      if(cancelled)return;cancelled=true;segment.destroy();
      audio.onended=audio.onerror=audio.onpause=null;audio.pause();audio.removeAttribute('src');audio.load();this.voices.delete(stop);
    };
    audio.onerror=stop;
    if(!rule.loop){audio.onended=stop;audio.onpause=stop;}
    this.voices.add(stop);audio.src=url;void audio.play().catch(stop);return stop;
  }
  stop():void {for(const stop of [...this.voices])stop();}
  destroy():void {
    this.readyFiles.clear();
    this.disposed=true;this.stop();for(const request of this.requests)request.abort();this.requests.clear();this.buffers.clear();this.bytes=0;
    for(const release of this.footprints)release();this.footprints.clear();
    if(this.context)void this.context.close().catch(()=>{});this.context=undefined;
  }
}
