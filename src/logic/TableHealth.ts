import { writeDx } from '../core/CrashProbe.js';
import { audioFootprint, resourceFootprint } from './ResourceFootprint.js';
/** Bounded evidence of memory/resource pressure. These estimates are not process RAM. */
export interface TableMemorySample {
  at: number; usedJSHeapSize: number | null; jsHeapSizeLimit: number | null;
  domNodes: number | null; images: number | null; decodedImageBytesEstimate: number | null;
  canvases: number | null; canvasBackingBytesEstimate: number | null;
  videos: number | null; audios: number | null; resourceScanTruncated: boolean;
  cachedImageBytesEstimate: number | null; cachedSpineImageBytesEstimate: number | null; decodedAudioBytes: number | null;
  cachedImages: number | null; cachedSpineImages: number | null; decodedAudioBuffers: number | null;
  activeAudioVoices: number | null; audioContextState: string | null;
}
export interface TableRecovery {
  sessionID: string; at: number; visible: boolean; roomID: number; mySeat: number;
  memory: TableMemorySample; maxFrameGapMs: number;
}
const MiB = 1024 * 1024;
const audioStates = new Set(['running','suspended','interrupted','closed']);
const numericKeys = ['at','usedJSHeapSize','jsHeapSizeLimit','domNodes','images','decodedImageBytesEstimate',
  'canvases','canvasBackingBytesEstimate','videos','audios','cachedImageBytesEstimate','cachedSpineImageBytesEstimate','decodedAudioBytes',
  'cachedImages','cachedSpineImages','decodedAudioBuffers','activeAudioVoices'] as const;
const number = (n: unknown): number | null => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n) : null;

export class TableHealth {
  readonly samples: TableMemorySample[] = [];
  private root?: HTMLElement;
  private storageKey?: string;
  private sessionID = '';
  private lastScan = -Infinity;
  private lastCheckpoint = -Infinity;
  private resources: Pick<TableMemorySample,'domNodes'|'images'|'decodedImageBytesEstimate'|'canvases'|'canvasBackingBytesEstimate'|'videos'|'audios'|'resourceScanTruncated'> = {domNodes:null,images:null,decodedImageBytesEstimate:null,canvases:null,
    canvasBackingBytesEstimate:null,videos:null,audios:null,resourceScanTruncated:false};

  start(root: HTMLElement, sessionID: string, scope?: string): TableRecovery | undefined {
    this.root = root; this.sessionID = sessionID;
    this.lastScan=-Infinity;this.lastCheckpoint=-Infinity;
    // sessionStorage isolates tabs. The account scope stays in the local key, never in a report.
    this.storageKey = scope ? `mx_table_health:${scope}` : undefined;
    if (!this.storageKey) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem(this.storageKey) || 'null');
      if (!saved || saved.version !== 1 || typeof saved.sessionID !== 'string' ||
          !/^[a-zA-Z0-9-]{8,80}$/.test(saved.sessionID) || typeof saved.visible !== 'boolean' ||
          number(saved.at) === null || !saved.memory || typeof saved.memory !== 'object') return;
      const memoryAt = number(saved.memory.at);
      if (memoryAt === null) return;
      const audioContextState = typeof saved.memory.audioContextState === 'string' && audioStates.has(saved.memory.audioContextState) ? saved.memory.audioContextState : null;
      const memory = {...Object.fromEntries(numericKeys.map(key=>[key,number(saved.memory[key])])),
        at:memoryAt,resourceScanTruncated:saved.memory.resourceScanTruncated===true,audioContextState} as TableMemorySample;
      return {sessionID:saved.sessionID,at:saved.at,visible:saved.visible,
        roomID:number(saved.roomID)??0,mySeat:number(saved.mySeat)??0,
        maxFrameGapMs:number(saved.maxFrameGapMs)??0,memory};
    } catch { /* Storage unavailable or malformed: monitoring still works in memory. */ }
  }

  sample(at: number, now: number, force = false): TableMemorySample {
    if (force || now - this.lastScan >= 15000) {
      this.lastScan = now;
      try {
        const root = this.root;
        const elements = root?.querySelectorAll('img,canvas,video,audio');
        if (elements) {
          const r = {domNodes:root!.getElementsByTagName('*').length,images:0,decodedImageBytesEstimate:0,
            canvases:0,canvasBackingBytesEstimate:0,videos:0,audios:0,resourceScanTruncated:elements.length>512};
          const seen = new Set<string>();
          for (let i=0;i<Math.min(512,elements.length);i++) {
            const element=elements[i];
            if(!element)continue;
            if(element.tagName==='CANVAS') {
              const canvas=element as HTMLCanvasElement;r.canvases++;
              r.canvasBackingBytesEstimate+=(number(canvas.width)??0)*(number(canvas.height)??0)*4;
            } else if(element.tagName==='IMG') {
              const image=element as HTMLImageElement;r.images++;
              const source=image.currentSrc||image.src;
              if(!seen.has(source)){seen.add(source);r.decodedImageBytesEstimate+=(number(image.naturalWidth)??0)*(number(image.naturalHeight)??0)*4;}
            } else if(element.tagName==='VIDEO')r.videos++;
            else if(element.tagName==='AUDIO')r.audios++;
          }
          this.resources=r;
        }
      } catch { /* A resource census must not interrupt gameplay. */ }
    }
    const mem=(performance as Performance & {memory?:{usedJSHeapSize?:number;jsHeapSizeLimit?:number}}).memory;
    const cache=resourceFootprint(),audio=audioFootprint();
    const sample={at,usedJSHeapSize:number(mem?.usedJSHeapSize),jsHeapSizeLimit:number(mem?.jsHeapSizeLimit),...this.resources,
      cachedImageBytesEstimate:cache.imageCache.bytes,cachedSpineImageBytesEstimate:cache.spineImages.bytes,decodedAudioBytes:cache.audioBuffers.bytes,
      cachedImages:cache.imageCache.count,cachedSpineImages:cache.spineImages.count,decodedAudioBuffers:cache.audioBuffers.count,
      activeAudioVoices:audio.activeVoices,audioContextState:audio.contextState};
    this.samples.push(sample);
    while(this.samples.length>13 || (this.samples[0] && at-this.samples[0].at>60000))this.samples.shift();
    return sample;
  }

  risk(sample: TableMemorySample): string | undefined {
    const used=sample.usedJSHeapSize,limit=sample.jsHeapSizeLimit;
    if(used!==null && limit && used>=64*MiB && used/limit>=0.85)return 'memory-pressure';
    const first=this.samples[0];
    if(used!==null && first?.usedJSHeapSize!==null && first && sample.at-first.at>=30000 &&
        used>=128*MiB && used-first.usedJSHeapSize>=64*MiB)return 'memory-growth';
    // Cache images may also appear in the DOM: never sum both estimates as process memory.
    if((sample.canvasBackingBytesEstimate??0)>=64*MiB ||
        Math.max(sample.decodedImageBytesEstimate??0,(sample.cachedImageBytesEstimate??0)+(sample.cachedSpineImageBytesEstimate??0))>=128*MiB ||
        (sample.decodedAudioBytes??0)>=64*MiB || (sample.activeAudioVoices??0)>=32)return 'render-resource-pressure';
  }

  checkpoint(at: number, now: number, visible: boolean, roomID: number, mySeat: number, maxFrameGapMs: number, force = false): void {
    if(!this.storageKey || !this.samples.length || (!force && now-this.lastCheckpoint<15000))return;
    this.lastCheckpoint=now;
    try { writeDx(sessionStorage,this.storageKey,JSON.stringify({version:1,sessionID:this.sessionID,at,visible,
      roomID,mySeat,memory:this.samples[this.samples.length-1],maxFrameGapMs}),9); } catch { /* Best effort only. */ }
  }

  clean(): void {
    try {
      if(this.storageKey && JSON.parse(sessionStorage.getItem(this.storageKey)||'null')?.sessionID===this.sessionID)
        sessionStorage.removeItem(this.storageKey);
    } catch { /* Best effort only. */ }
  }
  stop(): void {this.clean();this.root=undefined;}
}
