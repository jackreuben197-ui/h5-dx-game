import type { HttpClient } from '../net/http/HttpClient.js';
import { tableDiagnostic } from '../core/TableDiagnostics.js';
import { TableHealth, type TableRecovery } from './TableHealth.js';

export interface DiagnosticContext {
  roomID: number; matchID: number; roomType: number; gameType: number;
  handNum?: number; mySeat?: number; actingSeat?: number;
  layout?: string; orientation?: string; deskType?: number; animatedDesk?: boolean;
  standalone?: boolean; scaling?: string; reducedRendering?: boolean;
}
interface Summary {
  at: number; durationMs: number; frames: number; rafFps: number; maxFrameGapMs: number;
  over100ms: number; over500ms: number; over1500ms: number;
  longTasks: number; maxLongTaskMs: number; longAnimationFrames: number; maxLoafMs: number;
  maxApplyMs: number; maxRenderMs: number; packets: number; maxPacketQueueMs: number;
  role: string; layout?: string;
}
interface DiagnosticEvent { at: number; type: string; data: Record<string, unknown>; }
interface Clock { now(): number; wall(): number; }
interface WindowStats {
  start: number; frames: number; maxGap: number; over100: number; over500: number; over1500: number;
  longTasks: number; maxTask: number; loafs: number; maxLoaf: number;
  apply: number; render: number; packets: number; queue: number;
}
export interface ClientDiagnosticLog {
  device_id: string; mac_addr: string; is_simulator: boolean; simulator_name: string;
  system_version: string; user_device_no: string;
  records: { record_point: string; record_time: number; room_type: number; game_type: number; extra_data: string }[];
}
const roots = new WeakMap<HTMLElement, TableDiagnostics>();
export function tableDiagnostics(root: HTMLElement | null | undefined): TableDiagnostics | undefined {
  return root ? roots.get(root) : undefined;
}
const finite = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 10) / 10 : null;
const errorName = (value: unknown): string => {
  const name = value && typeof value === 'object' ? (value as {name?:unknown}).name : '';
  return typeof name === 'string' && ['Error','TypeError','RangeError','ReferenceError','SyntaxError','URIError','EvalError','DOMException','AbortError','TimeoutError','NotAllowedError','NotSupportedError','HttpError'].includes(name) ? name : 'UnknownError';
};
function id(): string { return globalThis.crypto?.randomUUID?.() ?? `mx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,12)}`; }
function browserID(): string {
  try {
    const key = 'mx_diagnostic_browser_id';
    const saved = localStorage.getItem(key);
    if (saved && /^[a-zA-Z0-9-]{8,80}$/.test(saved)) return saved;
    const value = id(); localStorage.setItem(key, value); return value;
  } catch { return id(); }
}

/** Keep the detailed session in memory. Only numeric performance aggregates go to H5.
 * Never records cards, balances, chat, URLs, error messages/stacks, account IDs or authentication data. */
export class TableDiagnostics {
  get available(): boolean { return this.active && !this.dead; }
  private context: DiagnosticContext;
  private summaries: Summary[] = [];
  private perfWindows: Summary[] = [];
  private events: DiagnosticEvent[] = [];
  private packets: DiagnosticEvent[] = [];
  private stats: WindowStats;
  private lastFrame = 0;
  private lastPointer: number;
  private pointerObserved = false;
  private resumedAt = -Infinity;
  private visible = true;
  private active = false;
  private dead = false;
  private raf = 0;
  private pendingAuto?: ReturnType<typeof setTimeout>;
  private observers: PerformanceObserver[] = [];
  private cleanup: (() => void)[] = [];
  private root?: HTMLElement;
  private environment: Record<string, unknown> = {};
  private readContext?: () => Partial<DiagnosticContext>;
  private sessionID = id();
  private deviceID = '';
  private autoAttempts = 0;
  private manualAttempts = 0;
  private lastAuto = -Infinity;
  private lastManual = -Infinity;
  private lowWindows = 0;
  private reconnects = 0;
  private lastPacketAt = 0;
  private inFlight?: Promise<string>;
  private abortUpload?: () => void;
  private health = new TableHealth();
  get latestHealth() { return this.health.samples.at(-1); }
  private previousSession?: TableRecovery;
  private recoveryScope?: string;
  private pageHidden = false;
  private lastHealthRisk?: string;
  private countdowns = new WeakMap<HTMLElement, {remaining:number; deadline:number; hand:number; seat:number; keep:boolean; now:number; wall:number}>();
  constructor(
    context: DiagnosticContext,
    private send: (body: ClientDiagnosticLog) => Promise<unknown>,
    private clock: Clock = { now: () => performance.now(), wall: () => Date.now() },
    private readonly automaticUploads = false,
  ) {
    this.context = {...context}; this.stats = this.empty(); this.lastPointer = this.clock.now();
  }
  static forHttp(context: DiagnosticContext, http: HttpClient, signal: AbortSignal, recoveryScope?: string): TableDiagnostics {
    const controller=new AbortController(),abort=()=>controller.abort();
    signal.addEventListener('abort',abort,{once:true});
    const diagnostic=new TableDiagnostics(context, body => http.request('/api/stats/client/click/log', body, {signal:controller.signal}));
    diagnostic.recoveryScope=recoveryScope;
    diagnostic.abortUpload=()=>{signal.removeEventListener('abort',abort);abort();};
    if(signal.aborted)diagnostic.destroy();
    return diagnostic;
  }
  update(context: Partial<DiagnosticContext>): void {
    const oldRole = this.role(); this.context = {...this.context, ...context};
    if (oldRole !== this.role()) this.event('role', {from:oldRole,to:this.role(),handNum:this.context.handNum});
  }
  private role(): string { return this.context.mySeat ? 'seated' : 'observer'; }
  private empty(): WindowStats {
    return {start:this.clock.now(),frames:0,maxGap:0,over100:0,over500:0,over1500:0,longTasks:0,maxTask:0,loafs:0,maxLoaf:0,apply:0,render:0,packets:0,queue:0};
  }
  private event(type: string, data: Record<string, unknown> = {}): void {
    if (this.dead) return;
    this.events.push({at:this.clock.wall(),type,data});
    if(this.events.length>30)this.events.shift();
  }
  packet(code: number, queueMs: number): void {
    if (this.dead || !this.active) return;
    this.stats.packets++; this.stats.queue=Math.max(this.stats.queue,queueMs);this.lastPacketAt=this.clock.now();
    const data={code,queueMs:finite(queueMs)};
    this.packets.push({at:this.clock.wall(),type:'packet',data});if(this.packets.length>12)this.packets.shift();
    if(queueMs>=100)this.event('packet-queue-delay',data);
  }
  connection(action: string): void {
    if (action === 'wsReconnected') this.reconnects++;
    this.event('connection',{action});
  }
  measure(kind: 'apply' | 'render', duration: number): void {
    if (this.active && Number.isFinite(duration)) this.stats[kind]=Math.max(this.stats[kind],duration);
  }
  longTask(duration: number, loaf = false): void {
    if (!this.active || !this.visible || duration < 50) return;
    if (loaf) { this.stats.loafs++;this.stats.maxLoaf=Math.max(this.stats.maxLoaf,duration); }
    else { this.stats.longTasks++;this.stats.maxTask=Math.max(this.stats.maxTask,duration); }
  }
  visibility(visible: boolean): void {
    if (this.active && this.visible && !visible) this.finishPerformance();
    this.visible=visible;this.lastFrame=0;this.lowWindows=0;this.stats=this.empty();
    this.countdowns=new WeakMap();
    if(visible)this.resumedAt=this.clock.now();
    this.event(visible?'foreground':'background');
    this.checkpoint(true);
  }
  /** Called from the actual timer, after its DOM remaining value was updated. */
  countdown(node: HTMLElement, remaining: number, deadline: number, seat: number, keep: boolean): void {
    if (!this.active || !this.visible || this.dead) return;
    const now=this.clock.now(),wall=this.clock.wall(),hand=this.context.handNum??0;
    const previous=this.countdowns.get(node);
    this.countdowns.set(node,{remaining,deadline,hand,seat,keep,now,wall});
    if(!previous || previous.hand!==hand || previous.seat!==seat || previous.keep!==keep)return;
    if(previous.deadline!==deadline){
      this.event('countdown-deadline-change',{seat,keep,deltaSeconds:finite(deadline-previous.deadline)});return;
    }
    const seconds=previous.remaining-remaining;
    const displayDelta=Math.ceil(previous.remaining)-Math.ceil(remaining);
    if(seconds<=1.5 && displayDelta<2)return;
    const frameGap=now-previous.now;
    const data={seat,keep,remaining:finite(remaining),deltaSeconds:finite(seconds),displayDeltaSeconds:displayDelta,
      previousDisplay:Math.ceil(previous.remaining),currentDisplay:Math.ceil(remaining),gapMs:finite(frameGap),
      clockShiftMs:finite(wall-previous.wall-frameGap),sinceResumeMs:finite(now-this.resumedAt),
      sincePointerMs:this.pointerObserved?finite(now-this.lastPointer):null,idleMs:finite(now-this.lastPointer),pointerObserved:this.pointerObserved,
      surface:node.closest('.mx-operation-fold')?'button':'avatar'};
    this.event('countdown-jump',data);
    if(now-this.resumedAt>2000){
      tableDiagnostic('dx.countdown',data.previousDisplay,data.currentDisplay,Math.round(frameGap),
        Math.round(Math.abs(wall-previous.wall-frameGap)),Number(data.surface==='button'),Number(keep),Number(!!this.context.mySeat));
      this.trigger('countdown-jump');
    }
  }
  frame(now = this.clock.now()): void {
    if(!this.active || !this.visible || this.dead)return;
    if(this.lastFrame){
      const gap=now-this.lastFrame;
      this.stats.frames++;this.stats.maxGap=Math.max(this.stats.maxGap,gap);
      if(gap>100)this.stats.over100++;if(gap>500)this.stats.over500++;if(gap>1500)this.stats.over1500++;
      if(gap>=1000 && now-this.resumedAt>2000){this.event('frame-gap',{gapMs:finite(gap),sincePointerMs:this.pointerObserved?finite(now-this.lastPointer):null,idleMs:finite(now-this.lastPointer),pointerObserved:this.pointerObserved});this.trigger('frame-gap');}
    }
    this.lastFrame=now;
    if(now-this.stats.start>=5000)this.summarize(now);
  }
  private summary(now: number): Summary {
    const s=this.stats,duration=Math.max(1,now-s.start);
    return {at:this.clock.wall(),durationMs:Math.round(duration),frames:s.frames,rafFps:Math.round(s.frames/duration*10000)/10,
      maxFrameGapMs:finite(s.maxGap)??0,over100ms:s.over100,over500ms:s.over500,over1500ms:s.over1500,
      longTasks:s.longTasks,maxLongTaskMs:finite(s.maxTask)??0,longAnimationFrames:s.loafs,maxLoafMs:finite(s.maxLoaf)??0,
      maxApplyMs:finite(s.apply)??0,maxRenderMs:finite(s.render)??0,packets:s.packets,maxPacketQueueMs:finite(s.queue)??0,role:this.role(),layout:this.context.layout};
  }
  private summarize(now: number): void {
    const summary=this.summary(now);
    this.summaries.push(summary);this.summaries=this.summaries.filter(s=>s.at>=this.clock.wall()-60000).slice(-12);
    this.lowWindows=summary.rafFps<20?this.lowWindows+1:0;
    this.stats=this.empty();
    this.perfWindows.push(summary);
    if (this.perfWindows.length >= 6 || this.lowWindows >= 2 || summary.maxFrameGapMs >= 500 ||
        Math.max(summary.maxLongTaskMs,summary.maxPacketQueueMs,summary.maxApplyMs,summary.maxRenderMs) >= 100)
      this.flushPerformance(this.lowWindows >= 2);
    this.sampleHealth(now);
    if(this.lowWindows>=2 && now-this.resumedAt>10000)this.trigger('low-raf-fps');
  }
  // Reuse the existing five-second samples. No per-frame or per-packet storage writes.
  private flushPerformance(lowFps = false): void {
    if (!this.perfWindows.length) return;
    let duration=0, frames=0, gap=0, tasks=0, task=0, packets=0, queue=0, apply=0, render=0;
    for (const s of this.perfWindows) {
      duration+=s.durationMs; frames+=s.frames; tasks+=s.longTasks; packets+=s.packets;
      gap=Math.max(gap,s.maxFrameGapMs); task=Math.max(task,s.maxLongTaskMs);
      queue=Math.max(queue,s.maxPacketQueueMs); apply=Math.max(apply,s.maxApplyMs); render=Math.max(render,s.maxRenderMs);
    }
    this.perfWindows.length=0;
    const flags=Number(!!this.context.mySeat) | (this.environment.longTaskSupported ? 2 : 0) | (lowFps ? 4 : 0);
    tableDiagnostic('dx.perf',duration,Math.round(frames*10000/duration),Math.round(gap),tasks,
      Math.round(task),packets,Math.round(queue),Math.round(apply),Math.round(render),flags);
  }
  private finishPerformance(): void {
    const now=this.clock.now();
    if (now-this.stats.start>=1000 && (this.stats.frames || this.stats.packets || this.stats.longTasks))
      this.perfWindows.push(this.summary(now));
    this.stats=this.empty();
    this.flushPerformance();
  }
  private checkpoint(force = false): void {
    if(this.pageHidden || this.dead || !this.active)return;
    this.health.checkpoint(this.clock.wall(),this.clock.now(),this.visible,this.context.roomID,
      this.context.mySeat??0,Math.max(this.stats.maxGap,...this.summaries.map(s=>s.maxFrameGapMs)),force);
  }
  private sampleHealth(now: number): void {
    const sample=this.health.sample(this.clock.wall(),now);
    const risk=this.health.risk(sample);
    const changed=risk!==this.lastHealthRisk;this.lastHealthRisk=risk;
    if(risk){
      if(changed)this.event(risk,{usedJSHeapSize:sample.usedJSHeapSize,jsHeapSizeLimit:sample.jsHeapSizeLimit,
        canvasBackingBytesEstimate:sample.canvasBackingBytesEstimate,cachedImageBytesEstimate:sample.cachedImageBytesEstimate,
        cachedSpineImageBytesEstimate:sample.cachedSpineImageBytesEstimate,decodedAudioBytes:sample.decodedAudioBytes,
        activeAudioVoices:sample.activeAudioVoices,audioContextState:sample.audioContextState});
      this.trigger(risk);
    }
    this.checkpoint(changed&&!!risk);
  }
  private trigger(reason: string): void {
    if (!this.automaticUploads) return;
    if(this.dead || !this.active || !this.visible || this.pendingAuto || this.inFlight || this.autoAttempts>=2 || this.clock.now()-this.lastAuto<60000)return;
    // Keep the current summary and nearby timer/packet events in the same report.
    this.pendingAuto=setTimeout(()=>{
      this.pendingAuto=undefined;
      if(!this.dead && this.active && this.visible)void this.upload(reason,false).catch(()=>{});
    },250);
  }
  async upload(reason = 'manual', manual = true): Promise<string> {
    if(this.dead || !this.active)throw new Error('Diagnostics unavailable');
    if(this.inFlight)return this.inFlight;
    const now=this.clock.now();
    if(manual){
      if(this.manualAttempts>=3 || now-this.lastManual<15000)throw new Error('Diagnostics rate limited');
      this.manualAttempts++;this.lastManual=now;
      clearTimeout(this.pendingAuto);this.pendingAuto=undefined;
    } else {
      if(this.autoAttempts>=2 || now-this.lastAuto<60000)throw new Error('Diagnostics rate limited');
      this.autoAttempts++;this.lastAuto=now;
    }
    const diagnosticID=id();
    this.event('upload',{reason,diagnosticID,manual});
    const payload=this.payload(diagnosticID,reason);
    const task=Promise.resolve().then(()=>{
      if(this.dead || !this.active)throw new DOMException('Diagnostics ended','AbortError');
      return this.send(payload);
    }).then(()=>diagnosticID);
    this.inFlight=task;
    try{return await task;}catch(error){
      const http=error as {code?:unknown;status?:unknown}|null;
      this.event('upload-failed',{name:errorName(error),code:finite(http?.code),httpStatus:finite(http?.status)});
      throw error;
    }finally{if(this.inFlight===task)this.inFlight=undefined;}
  }
  private payload(diagnosticID: string, reason: string): ClientDiagnosticLog {
    this.deviceID ||= browserID();
    try{if(this.readContext)this.update(this.readContext());}catch{/* Context sampling is optional. */}
    if(this.root && this.environment.gpu===null)try{
      const canvas=this.root.querySelector<HTMLCanvasElement>('canvas[data-effect="spine"],canvas[data-effect="desk-spine"]');
      const gl=canvas?.getContext('webgl'),info=gl?.getExtension('WEBGL_debug_renderer_info');
      if(gl&&info)this.environment.gpu={renderer:String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)).slice(0,256),vendor:String(gl.getParameter(info.UNMASKED_VENDOR_WEBGL)).slice(0,128)};
    }catch{/* No active/accessible game WebGL context. */}
    const nav=typeof navigator==='undefined'?undefined:navigator as Navigator & {connection?:{effectiveType?:string;rtt?:number};deviceMemory?:number};
    const memory=this.health.sample(this.clock.wall(),this.clock.now(),true);
    const c=this.context;
    const snapshot={schemaVersion:2,diagnosticID,sessionID:this.sessionID,reason,at:this.clock.wall(),
      context:{...c,role:this.role()},environment:this.environment,
      network:{effectiveType:nav?.connection?.effectiveType??null,rtt:finite(nav?.connection?.rtt),
        heartbeatRttMs:null,heartbeatRttSupported:false,reconnects:this.reconnects,lastPacketAgoMs:this.lastPacketAt?finite(this.clock.now()-this.lastPacketAt):null},
      memory:{...memory,domNodes:memory.domNodes??this.root?.getElementsByTagName('*').length??null,
        processMemoryMeasured:false,resourceBytesAreEstimates:true},memorySamples:this.health.samples,
      previousSession:this.previousSession??null,
      timing:{sinceResumeMs:finite(this.clock.now()-this.resumedAt),sincePointerMs:this.pointerObserved?finite(this.clock.now()-this.lastPointer):null,
        idleMs:finite(this.clock.now()-this.lastPointer),pointerObserved:this.pointerObserved},
      paintTimingMeasured:false,recordTimeUnit:'milliseconds',simulatorDetection:'unsupported',hardwareModelDetection:'unsupported',
      summaries:[...this.summaries.filter(s=>s.at>=this.clock.wall()-60000),this.summary(this.clock.now())].slice(-13),
      events:this.events.filter(e=>e.at>=this.clock.wall()-60000).slice(-30),
      recentPackets:this.packets.filter(e=>e.at>=this.clock.wall()-60000).slice(-12)};
    return {device_id:this.deviceID,mac_addr:'',is_simulator:false,simulator_name:'',
      system_version:String(nav?.userAgent??'unavailable').slice(0,512),user_device_no:String(nav?.platform??'Web').slice(0,128),
      records:[{record_point:`mx_table_diagnostic_${reason}`,record_time:Math.round(this.clock.wall()),room_type:c.roomType,game_type:c.gameType,extra_data:JSON.stringify(snapshot)}]};
  }
  attach(root: HTMLElement, readContext?: () => Partial<DiagnosticContext>): () => void {
    if(this.dead)return ()=>{};
    this.detach();this.root=root;this.readContext=readContext;this.active=true;this.visible=!document.hidden;this.pageHidden=false;this.stats=this.empty();this.lastFrame=0;
    if(!this.pointerObserved)this.lastPointer=this.clock.now();
    roots.set(root,this);
    this.environment={userAgent:navigator.userAgent.slice(0,512),platform:navigator.platform,
      screen:{width:screen.width,height:screen.height},devicePixelRatio:devicePixelRatio,
      hardwareConcurrency:finite(navigator.hardwareConcurrency),deviceMemory:finite((navigator as Navigator & {deviceMemory?:number}).deviceMemory),
      longTaskSupported:false,loafSupported:false,gpu:null,gpuSource:'existing-table-context-only',
      wasDiscarded:(document as Document & {wasDiscarded?:boolean}).wasDiscarded??null,
      clientModule:import.meta.url.split('/').pop()?.split('?')[0],viewport:{width:innerWidth,height:innerHeight}};
    // Reuse an existing game context at report time; never create a diagnostic GPU context.
    const pointer=()=>{this.lastPointer=this.clock.now();this.pointerObserved=true;};
    const visible=(event:Event)=>{if(event.type==='pageshow')this.pageHidden=false;this.visibility(!document.hidden);cancelAnimationFrame(this.raf);if(!document.hidden&&!this.pageHidden)this.raf=requestAnimationFrame(loop);};
    const hide=()=>{this.pageHidden=true;this.visibility(false);this.health.clean();cancelAnimationFrame(this.raf);};
    const snapshot=()=>{
      if (this.visible && this.clock.now()-this.stats.start>=1000) this.finishPerformance();
      else this.flushPerformance();
    };
    const sample=(event:Event)=>{if((event as CustomEvent).detail?.reason===3 && this.visible)this.finishPerformance();};
    window.addEventListener('h5:diagnostic-snapshot',snapshot);
    window.addEventListener('h5:table-sample',sample);
    this.cleanup.push(()=>{
      window.removeEventListener('h5:diagnostic-snapshot',snapshot);
      window.removeEventListener('h5:table-sample',sample);
    });
    const lost=()=>{this.event('webgl-context-lost');this.sampleHealth(this.clock.now());this.trigger('webgl-context-lost');};
    const error=(e:ErrorEvent)=>{if(e.error){this.event('window-error',{name:errorName(e.error)});this.trigger('window-error');}};
    const rejection=(e:PromiseRejectionEvent)=>{this.event('unhandled-rejection',{name:errorName(e.reason)});this.trigger('unhandled-rejection');};
    const loop=()=>{if(!this.active||this.dead||document.hidden)return;this.frame();this.raf=requestAnimationFrame(loop);};
    root.addEventListener('pointerdown',pointer,{passive:true,capture:true});
    document.addEventListener('visibilitychange',visible);
    window.addEventListener('pagehide',hide);window.addEventListener('pageshow',visible);
    root.addEventListener('webglcontextlost',lost,true);
    window.addEventListener('error',error);window.addEventListener('unhandledrejection',rejection);
    this.cleanup.push(()=>{root.removeEventListener('pointerdown',pointer,true);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',visible);root.removeEventListener('webglcontextlost',lost,true);window.removeEventListener('error',error);window.removeEventListener('unhandledrejection',rejection);});
    if(typeof PerformanceObserver!=='undefined')for(const [type,loaf] of [['longtask',false],['long-animation-frame',true]] as const){
      if(!PerformanceObserver.supportedEntryTypes?.includes(type))continue;
      try{const observer=new PerformanceObserver(list=>{for(const e of list.getEntries())this.longTask(e.duration,loaf);});observer.observe({type,buffered:false});this.observers.push(observer);this.environment[loaf?'loafSupported':'longTaskSupported']=true;}catch{/* Unsupported observers remain unavailable. */}
    }
    this.event('attached',{role:this.role()});
    const previous=this.health.start(root,this.sessionID,this.recoveryScope);
    const age=previous?this.clock.wall()-previous.at:-1;
    this.previousSession=previous && previous.sessionID!==this.sessionID && age>=0 && age<=1800000?previous:undefined;
    this.sampleHealth(this.clock.now());
    if(this.previousSession){this.event('previous-session-unclosed',{ageMs:age,previousVisible:this.previousSession.visible});this.trigger('previous-session-unclosed');}
    if(this.visible)this.raf=requestAnimationFrame(loop);
    return ()=>{if(this.root===root)this.detach();};
  }
  private detach(): void {
    if(this.active && this.visible)this.finishPerformance();
    this.health.stop();
    this.active=false;if(this.raf && typeof cancelAnimationFrame==='function')cancelAnimationFrame(this.raf);this.raf=0;
    clearTimeout(this.pendingAuto);this.pendingAuto=undefined;
    this.cleanup.splice(0).forEach(off=>off());this.observers.splice(0).forEach(o=>o.disconnect());
    if(this.root && roots.get(this.root)===this)roots.delete(this.root);this.root=undefined;this.readContext=undefined;this.countdowns=new WeakMap();
  }
  destroy(): void {this.dead=true;this.abortUpload?.();this.detach();this.events=[];this.summaries=[];this.packets=[];}
}
