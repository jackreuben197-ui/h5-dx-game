import { tableDiagnostic } from './TableDiagnostics.js';
import type { Action } from './types.js';

// One mounted DX table per document. The scope lasts only through a synchronous
// call. Async completions hold their own ticket, never "the most recent click".
const actions: Action[] = ['fold','check','call','raise','allin','straddle'];
export const inputKind = (action: Action) => actions.indexOf(action) + 1;
export const step = { down:1, up:2, cancel:4, click:8, handler:16, submit:32, sent:64,
  reply:128, broadcast:256, render:512, ok:1024, retired:2048, gesture:4096 } as const;
let sequence = 0;
let active: InputJournal | undefined;
let scope: Ticket | undefined;
export const currentInput = () => scope;
export function duringInput<T>(ticket: Ticket | undefined, run: () => T): T {
  const previous = scope;
  scope = ticket;
  try { return run(); } finally { scope = previous; }
}
const elapsed = (start:number) => Math.max(0, Math.min(600000, Math.round(performance.now()-start)));
export function recovery(stage:number, value:number) { active?.recovery(stage,value); }

// Only count H5 feedback during this precise bridge call, never a later send.
export function observeWrite(event:Event) {
  const data=(event as CustomEvent).detail;
  if(!scope || !data)return;
  const code=scope.kind===9?1025:scope.kind===7||scope.kind===8?1007:1006;
  if(data.code===code && (data.result===1 || data.result===2 || data.result===3))
    scope.flags=(scope.flags&8191)|(data.result<<13);
}

const timedSteps:number[]=[step.up,step.click,step.submit,step.sent,step.reply,step.broadcast,step.render];
export class Ticket {
  readonly id = sequence = sequence % 2147483647 + 1;
  readonly start = performance.now();
  flags = 0;
  // Relative stage times (+1 reserves 0 for missing), never touch coordinates.
  readonly times = [0,0,0,0,0,0,0];
  private timer?: ReturnType<typeof setTimeout>;
  done = false;
  constructor(readonly journal:InputJournal, public kind:number, readonly hit:number, public state:number) {}
  mark(flag:number) {
    if (this.done) return;
    this.flags |= flag;
    const i=timedSteps.indexOf(flag);
    if(i>=0) this.times[i]=elapsed(this.start)+1;
  }
  wait(ms:number, reason:number) {
    if(this.done)return;
    clearTimeout(this.timer);
    this.timer=setTimeout(()=>this.finish(reason),ms);
  }
  sent(code:number) {
    if(this.done)return;
    this.mark(step.sent);
    this.journal.track(code,this);
    this.wait(15000,24);
  }
  reply(ok:boolean) {
    if(this.done)return;
    this.mark(step.reply);
    if(!ok) return this.finish(20);
    this.mark(step.ok);
    if(this.kind===9 || (this.flags & step.broadcast)) this.finish(0);
    else this.wait(3000,21);
  }
  dispose() { this.done=true; clearTimeout(this.timer); }
  finish(reason:number) {
    if(this.done)return;
    this.dispose();
    this.journal.complete(this,reason,elapsed(this.start));
  }
}

export class InputJournal {
  private pending = new Set<Ticket>();
  private awaiting = new Map<number,Ticket>();
  private history:number[][]=[];
  private lastTrail=-Infinity;
  private recent=new Map<string,number>();
  private suppressed=0;
  private lastTap?:Ticket;
  constructor(){active=this;}
  begin(kind:number,hit=0,state=0) {
    const ticket=new Ticket(this,kind,hit,state);
    this.pending.add(ticket);
    ticket.wait(15000,24);
    return ticket;
  }
  down(kind:number,hit:number,state:number) {
    const tap=this.lastTap=this.begin(kind,hit,state);
    tap.mark(step.down);
    tap.wait(5000,1);
    return tap;
  }
  tap() { return this.lastTap?.done ? undefined : this.lastTap; }
  handle(kind:number,state=0) {
    const tap=this.tap();
    const ticket=tap && (tap.flags & step.click) && (tap.kind===kind || tap.kind===10 || tap.kind===11)
      ? tap : this.begin(kind,0,state);
    if(ticket===tap)this.lastTap=undefined;
    ticket.kind=kind;
    ticket.state|=state;
    ticket.mark(step.handler);
    return ticket;
  }
  track(code:number,t:Ticket) {
    if(code===1006 || code===1007)this.awaiting.set(code,t);
  }
  broadcast(code:number,enabled?:boolean) {
    const t=this.awaiting.get(code);
    if(!t || (code===1007 && enabled!==(t.kind===8)))return;
    this.awaiting.delete(code);
    t.mark(step.broadcast);
    return t;
  }
  private allow(key:string) {
    const now=performance.now();
    if(now-(this.recent.get(key)??-Infinity)<2000)return false;
    this.recent.set(key,now);
    return true;
  }
  recovery(stage:number,value:number) {
    if(this.allow('r'+stage+':'+value))tableDiagnostic('dx.recovery',stage,value);
  }
  complete(t:Ticket,reason:number,ms:number) {
    this.pending.delete(t);
    for(const [code,item] of this.awaiting) if(item===t)this.awaiting.delete(code);
    if(active!==this)return;
    if(reason && !this.allow(t.kind+':'+reason+':'+t.hit+':'+(t.flags & step.gesture))) {
      this.suppressed=Math.min(65535,this.suppressed+1);
      return;
    }
    const [,,,sent=0,ack=0]=t.times;
    tableDiagnostic('dx.input',t.id,t.kind,t.flags,t.hit,t.state,reason,ms,
      sent && ack ? Math.max(0,ack-sent) : 0,this.suppressed);
    this.suppressed=0;
    this.history.push([t.id,...t.times]);
    if(this.history.length>30)this.history.shift();
    if(reason && performance.now()-this.lastTrail>=30000) {
      this.lastTrail=performance.now();
      for(const row of this.history)tableDiagnostic('dx.inputTrail',...row);
      this.history=[];
    }
  }
  reset() {
    for(const ticket of this.pending)ticket.dispose();
    this.pending.clear();
    this.awaiting.clear();
    this.lastTap=undefined;
    this.history=[];
    this.recent.clear();
    this.suppressed=0;
    this.lastTrail=-Infinity;
  }
  destroy() { this.reset(); if(active===this)active=undefined; }
}

export function autoOpInput(enable:boolean,state:number) {
  return active?.handle(enable?8:7,state);
}
export function requestInput(code:number) {
  if(code===1025)return active?.begin(9);
  if(code===1006 || code===1007)return scope;
}
export function gestureBlocked() { active?.tap()?.mark(step.gesture); }

// Called only for a routed broadcast concerning the local seat. Some replies
// follow the broadcast. A render is credited only inside that same delivery.
export function broadcastInput(code:number,enabled?:boolean) {
  if(code===1007)recovery(1,enabled?1:0);
  return active?.broadcast(code,enabled);
}
export function inputRendered() {
  if(scope && (scope.flags & step.broadcast)) scope.mark(step.render);
}
export function endBroadcast(ticket:Ticket|undefined) {
  if(ticket && (ticket.flags & step.ok))ticket.finish(0);
}
