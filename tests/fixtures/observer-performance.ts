import { GameClient } from '../../src/GameClient.js';
import { TexasGamePersonalSettings, type TableLayoutId } from '../../src/data/TexasGamePersonalSettings.js';
import type { RoomHost, TableSnapshot, TableUpdate } from '../../src/core/types.js';

if (!import.meta.env.DEV) throw Error('Development-only audit');
const style = document.createElement('style');
style.textContent = 'body{margin:0;background:#141414;color:white;font:13px system-ui}#stage{position:relative;width:390px;height:844px}.mx-test-menu{display:none!important}pre{white-space:pre-wrap}';
document.head.append(style);
const output = document.querySelector<HTMLPreElement>('#result')!;
const stage = document.querySelector<HTMLElement>('#stage')!;
const params = new URLSearchParams(location.search);
const layout = params.get('layout') || 'balanced';
if (!['original','balanced','oval','classic'].includes(layout)) throw Error('Invalid layout');
const burst = Math.max(1, Math.min(200, Number(params.get('burst') || 1)));
const intervalMs = Math.max(250, Number(params.get('interval') || 250));
const phaseMs = Math.max(4000, Number(params.get('duration') || 12000));
const cpuBusyMs = Math.max(0, Math.min(80, Number(params.get('busy') || 0)));
if(params.has('manual')) {
  output.textContent='等待手动开始，可先设置浏览器 CPU/网络降速。';
  await new Promise<void>(resolve=>{
    const start=document.createElement('button');start.textContent='开始性能对照';
    start.onclick=()=>{start.remove();resolve();};output.after(start);
  });
}
// Explicit CPU contention, not a hardware/CPU-clock emulation.
const busyTimer = cpuBusyMs ? setInterval(() => {
  const end = performance.now() + cpuBusyMs;
  while (performance.now() < end) { /* deliberate test-only main-thread pressure */ }
}, 100) : undefined;
const originalBounds = Element.prototype.getBoundingClientRect;
let boundsReads = 0;
Element.prototype.getBoundingClientRect = function() { boundsReads++; return originalBounds.call(this); };
const prefs = new TexasGamePersonalSettings();
prefs.setSoundOnToStorage(false);
prefs.updateAppearance({layout:layout as TableLayoutId});
let receive: ((update: TableUpdate) => void) | undefined;
let snapshot: TableSnapshot = {
  roomID:42, matchID:0, handNum:1, revision:1, presentation:'sync', name:'旁观性能对照',
  mySeat:0, seatCount:9, actingSeat:1, dealerSeat:3, smallBlind:10, pot:150,
  community:[14,29,38], actions:[],
  players:Array.from({length:9},(_,i)=>({seat:i+1,userRid:i+1,name:`玩家 ${i+1}`,chips:2000,cards:[0,0],action:''})),
};
const host: RoomHost = {
  async enter(_target, signal, callback) {
    receive=callback;
    signal.addEventListener('abort',()=>{receive=undefined;},{once:true});
    return snapshot;
  },
  async command() {},
};
const client = new GameClient(stage,{host,preferences:prefs,minimumLoadingMs:0,layout:'portrait'});
window.addEventListener('pagehide',()=>{clearInterval(busyTimer);Element.prototype.getBoundingClientRect=originalBounds;client.destroy();},{once:true});
const report: unknown[] = [];
const boot = performance.now();
await client.enter({roomID:42,matchID:0,roomType:0});
if(client.getState().phase!=='table') {
  clearInterval(busyTimer);
  Element.prototype.getBoundingClientRect=originalBounds;
  output.textContent=JSON.stringify({complete:true,error:client.getState().error,entryMs:performance.now()-boot},null,2);
  document.body.dataset.complete='true';
} else {
const entryMs=performance.now()-boot;
for (const [name,mySeat] of [['first-observer',0],['seated-elsewhere',2],['warm-observer',0]] as const) {
  output.textContent=JSON.stringify({entryMs,report,running:name},null,2);
  const deadline=Date.now()/1000+20;
  snapshot={...snapshot,mySeat,countdowns:[{seat:1,deadline,totalTime:20}],revision:snapshot.revision+1};
  receive?.({type:'snapshot',snapshot});
  const gaps:number[]=[], skipped:number[]=[], renders:number[]=[];
  const begin=performance.now(), initialBounds=boundsReads;
  let mutations=0;
  const observer=new MutationObserver(records=>{mutations+=records.length;});
  observer.observe(stage,{subtree:true,childList:true,attributes:true,characterData:true});
  let previous=begin,previousSecond=20,lastUpdate=begin,hidden=false;
  await new Promise<void>(resolve=>{
    const tick=(now:number)=>{
      gaps.push(now-previous);previous=now;hidden ||= document.hidden;
      const timer=stage.querySelector<HTMLElement>('.mx-seat[data-seat="1"] .mx-seat-timer');
      const seconds=Number(timer?.dataset.remaining);
      if(Number.isFinite(seconds)&&previousSecond-seconds>1)skipped.push(previousSecond-seconds);
      if(Number.isFinite(seconds))previousSecond=seconds;
      // Four authoritative snapshots per second, with the same active opponent.
      if(now-lastUpdate>=intervalMs){
        lastUpdate=now;
        const start=performance.now();
        for(let i=0;i<burst;i++) {
          snapshot={...structuredClone(snapshot),revision:snapshot.revision+1,pot:snapshot.pot+1,presentation:'live'};
          receive?.({type:'snapshot',snapshot});
        }
        renders.push(performance.now()-start);
      }
      if(now-begin<phaseMs)requestAnimationFrame(tick);else resolve();
    };
    requestAnimationFrame(tick);
  });
  const sorted=[...gaps].sort((a,b)=>a-b);
  observer.disconnect();
  report.push({name,hidden,frames:gaps.length,maxGapMs:Math.max(...gaps),p95GapMs:sorted[Math.floor(sorted.length*.95)],gapsOver100ms:gaps.filter(v=>v>100).length,skippedSeconds:skipped,maxSnapshotRenderMs:Math.max(...renders),boundsReads:boundsReads-initialBounds,mutations});
}
clearInterval(busyTimer);
Element.prototype.getBoundingClientRect=originalBounds;
const summary=document.createElement('span');
summary.textContent=JSON.stringify({entryMs,profile:{layout,burst,intervalMs,phaseMs,cpuBusyMs},complete:true});
const phases=report.map(value=>{const node=document.createElement('p');node.textContent=JSON.stringify(value);return node;});
output.replaceChildren(summary,...phases);
document.body.dataset.complete='true';
}
