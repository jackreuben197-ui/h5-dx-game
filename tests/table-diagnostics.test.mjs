import test from 'node:test';
import assert from 'node:assert/strict';
import {TableDiagnostics,tableDiagnostics} from '../.test-build/logic/TableDiagnostics.js';
import {HttpClient} from '../.test-build/net/http/HttpClient.js';
import {audioFootprint,retainAudioVoice,retainResourceFootprint,resourceFootprint,setAudioContextState} from '../.test-build/logic/ResourceFootprint.js';

function fixture(t,send=async()=>{},options={}){
 const keys=['window','document','navigator','screen','devicePixelRatio','innerWidth','innerHeight','requestAnimationFrame','cancelAnimationFrame','localStorage','sessionStorage','PerformanceObserver'];
 const saved=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 const frames=new Map();let serial=0,now=100,wall=1700000000000;
 const win=new EventTarget(),doc=Object.assign(new EventTarget(),{hidden:false});
 const storage=new Map(),session=options.storage??new Map();
 const memoryDescriptor=Object.getOwnPropertyDescriptor(performance,'memory');
 if(options.memory)Object.defineProperty(performance,'memory',{value:options.memory,configurable:true});
 const globals={window:win,document:doc,navigator:{userAgent:'Audit Browser',platform:'Web',hardwareConcurrency:4},screen:{width:390,height:844},devicePixelRatio:2,innerWidth:390,innerHeight:844,
  requestAnimationFrame:fn=>{frames.set(++serial,fn);return serial;},cancelAnimationFrame:id=>frames.delete(id),
  localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},
  sessionStorage:{getItem:k=>session.get(k)??null,setItem:(k,v)=>session.set(k,v),removeItem:k=>session.delete(k)},PerformanceObserver:undefined};
 for(const [k,v]of Object.entries(globals))Object.defineProperty(globalThis,k,{value:v,configurable:true,writable:true});
 const root=Object.assign(new EventTarget(),{getElementsByTagName:()=>({length:100}),querySelector:()=>null,querySelectorAll:()=>options.elements??[]});
 const diagnostics=new TableDiagnostics({roomID:42,matchID:0,roomType:512,gameType:0,handNum:1,mySeat:0},send,{now:()=>now,wall:()=>wall},options!==false);
 diagnostics.recoveryScope=options.scope;
 diagnostics.attach(root,()=>({layout:'balanced',scaling:'zoom'}));
 t.after(()=>{diagnostics.destroy();if(memoryDescriptor)Object.defineProperty(performance,'memory',memoryDescriptor);else delete performance.memory;for(const [k,descriptor]of saved){if(descriptor)Object.defineProperty(globalThis,k,descriptor);else delete globalThis[k];}});
 return {diagnostics,root,doc,win,frames,session,advance(ms){now+=ms;wall+=ms;},clockShift(ms){wall+=ms;}};
}
const drain=()=>new Promise(resolve=>setImmediate(resolve));
const snapshot=body=>JSON.parse(body.records[0].extra_data);

test('DX persists weighted foreground performance through H5 without a second uploader',t=>{
 const f=fixture(t,()=>assert.fail('unexpected upload'),false),rows=[];
 f.win.addEventListener('dx:table-diagnostic',e=>rows.push(e.detail));
 f.diagnostics.frame();
 for(let i=0;i<6;i++){
  f.diagnostics.packet(1012,10+i);
  f.diagnostics.measure('apply',i+1);
  f.diagnostics.measure('render',15-i);
  const delay=i%2?25:20;
  for(let ms=0;ms<5000;ms+=delay){f.advance(delay);f.diagnostics.frame();}
  if(i<5)assert.equal(rows.length,0);
 }
 assert.deepEqual(rows,[{event:'dx.perf',values:[30000,450,25,0,0,6,15,6,15,0]}]);
 f.diagnostics.update({mySeat:2});
 f.diagnostics.longTask(136);
 f.diagnostics.packet(12345,112);
 f.diagnostics.measure('apply',96.5);f.diagnostics.measure('render',102);
 f.advance(1000);f.diagnostics.frame();
 for(let i=0;i<200;i++){f.advance(20);f.diagnostics.frame();}
 assert.deepEqual(rows[1],{event:'dx.perf',values:[5000,402,1000,1,136,1,112,97,102,1]});
 f.diagnostics.visibility(false);
 f.advance(60000);f.diagnostics.frame();f.diagnostics.visibility(true);
 f.diagnostics.frame();
 for(let i=0;i<250;i++){f.advance(20);f.diagnostics.frame();}
 assert.equal(rows.length,2);
 f.win.dispatchEvent(new Event('h5:diagnostic-snapshot'));
 f.win.dispatchEvent(new Event('h5:diagnostic-snapshot'));
 assert.deepEqual(rows[2],{event:'dx.perf',values:[5000,500,20,0,0,0,0,0,0,1]});
 for(let i=0;i<60;i++){f.advance(20);f.diagnostics.frame();}
 f.win.dispatchEvent(new CustomEvent('h5:table-sample',{detail:{reason:3}}));
 f.diagnostics.destroy();
 assert.equal(rows.length,4);
 assert.deepEqual(rows[3].values,[1200,500,20,0,0,0,0,0,0,1]);
});

test('DX captures sustained low FPS and flushes a partial sample once before suspension',t=>{
 const f=fixture(t,()=>assert.fail('unexpected upload'),false),rows=[];
 f.win.addEventListener('dx:table-diagnostic',e=>rows.push(e.detail));
 f.diagnostics.frame();
 for(let i=0;i<100;i++){f.advance(100);f.diagnostics.frame();}
 assert.deepEqual(rows,[{event:'dx.perf',values:[10000,100,100,0,0,0,0,0,0,4]}]);
 for(let i=0;i<90;i++){f.advance(20);f.diagnostics.frame();}
 f.doc.hidden=true;
 f.win.dispatchEvent(new Event('h5:diagnostic-snapshot'));
 assert.deepEqual(rows[1].values,[1800,500,20,0,0,0,0,0,0,0]);
 f.doc.dispatchEvent(new Event('visibilitychange'));
 f.advance(60000);f.win.dispatchEvent(new Event('pagehide'));
 f.diagnostics.destroy();
 assert.equal(rows.length,2);
});

test('DX persists real skips only, excluding deadline changes, changed hands and resume',t=>{
 const f=fixture(t,undefined,false),node={closest:()=>null},jumps=[];
 f.win.addEventListener('dx:table-diagnostic',e=>{if(e.detail.event==='dx.countdown')jumps.push(e.detail.values);});
 f.diagnostics.countdown(node,22,50,2,false);
 f.advance(3000);f.diagnostics.countdown(node,19,40,2,false);
 f.diagnostics.update({handNum:2});
 f.advance(2500);f.diagnostics.countdown(node,16,40,2,false);
 f.diagnostics.visibility(false);f.advance(50000);f.diagnostics.visibility(true);
 f.diagnostics.countdown(node,15,40,2,false);
 f.advance(1100);f.diagnostics.countdown(node,13,40,2,false);
 assert.deepEqual(jumps,[]);
 f.advance(2100);f.clockShift(-100);f.diagnostics.countdown(node,10.9,40,2,false);
 assert.deepEqual(jumps,[[13,11,2100,100,0,0,0]]);
});

test('normal rendering stays silent; manual upload uses required schema and bounded history',async t=>{
 const sent=[],f=fixture(t,async body=>sent.push(body));
 for(let i=0;i<4800;i++){f.advance(1000/60);f.diagnostics.frame();}
 for(let i=0;i<100;i++)f.diagnostics.packet(1012,12);
 assert.equal(sent.length,0);
 f.diagnostics.measure('apply',63);f.diagnostics.measure('render',22);f.diagnostics.longTask(75);f.diagnostics.connection('wsReconnected');
 const id=await f.diagnostics.upload();
 assert.equal(sent.length,1);
 const body=sent[0],data=snapshot(body);
 for(const key of ['device_id','mac_addr','is_simulator','simulator_name','system_version','user_device_no','records'])assert.ok(key in body,key);
 assert.equal(body.mac_addr,'');assert.equal(body.records[0].record_time,1700000080000);
 assert.equal(data.recordTimeUnit,'milliseconds');assert.equal(data.diagnosticID,id);
 assert.equal(data.context.role,'observer');assert.equal(data.context.layout,'balanced');
 assert.ok(data.summaries.length<=13);assert.ok(data.events.length<=30);
 assert.equal(data.network.heartbeatRttMs,null);assert.equal(data.network.reconnects,1);
 const latest=data.summaries.at(-1);assert.equal(latest.maxApplyMs,63);assert.equal(latest.maxRenderMs,22);assert.equal(latest.maxLongTaskMs,75);
 assert.equal(data.environment.longTaskSupported,false);assert.equal(data.memory.domNodes,100);
});

test('DX keeps anomalies for manual diagnosis without sending an automatic report',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const sent=[],f=fixture(t,async b=>sent.push(b),false);
 f.diagnostics.frame();f.advance(3000);f.diagnostics.frame();
 t.mock.timers.tick(1000);await drain();
 assert.equal(sent.length,0);
 await f.diagnostics.upload();
 assert.equal(sent.length,1);
 assert.ok(snapshot(sent[0]).events.some(e=>e.type==='frame-gap'));
});

test('frame stalls and real same-deadline jumps produce one coalesced automatic report',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const sent=[],f=fixture(t,async b=>sent.push(b)),node={closest:()=>null};
 f.diagnostics.frame();f.diagnostics.countdown(node,20,100,2,false);
 f.advance(2100);f.diagnostics.frame();f.diagnostics.countdown(node,17.9,100,2,false);
 t.mock.timers.tick(250);await drain();
 assert.equal(sent.length,1);
 const data=snapshot(sent[0]),event=data.events.find(e=>e.type==='countdown-jump');
 assert.equal(event.data.surface,'avatar');assert.equal(event.data.deltaSeconds,2.1);assert.equal(event.data.clockShiftMs,0);
 f.advance(2000);f.diagnostics.frame();t.mock.timers.tick(250);await drain();assert.equal(sent.length,1,'cooldown applies');
 f.advance(61000);f.diagnostics.frame();t.mock.timers.tick(250);await drain();assert.equal(sent.length,2);
 f.advance(61000);f.diagnostics.frame();t.mock.timers.tick(250);await drain();assert.equal(sent.length,2,'two automatic attempts per session');
});

test('background resume and authoritative deadline changes are not reported as rendering jumps',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const sent=[],f=fixture(t,async b=>sent.push(b)),node={closest:()=>null};
 f.diagnostics.countdown(node,20,100,2,false);
 f.diagnostics.visibility(false);f.advance(30000);f.diagnostics.frame();f.diagnostics.visibility(true);
 f.diagnostics.countdown(node,5,100,2,false);f.diagnostics.frame();
 f.advance(1000);f.diagnostics.countdown(node,2,98,2,false);f.diagnostics.frame();
 t.mock.timers.tick(250);await drain();assert.equal(sent.length,0);
 await f.diagnostics.upload();
 const events=snapshot(sent[0]).events;
 assert.ok(events.some(e=>e.type==='foreground'));assert.ok(events.some(e=>e.type==='countdown-deadline-change'));
 assert.equal(events.some(e=>e.type==='countdown-jump'),false);
});

test('two slow foreground windows trigger, and wall clock changes remain identifiable',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const sent=[],f=fixture(t,async b=>sent.push(b)),node={closest:()=>null};
 f.diagnostics.frame();
 for(let i=0;i<102;i++){f.advance(100);f.diagnostics.frame();}
 t.mock.timers.tick(250);await drain();assert.equal(sent.length,1);
 assert.equal(snapshot(sent[0]).reason,'low-raf-fps');
 f.diagnostics.countdown(node,20,100,1,false);f.advance(16);f.clockShift(2000);f.diagnostics.countdown(node,17.984,100,1,false);
 f.advance(15000);await f.diagnostics.upload();
 assert.equal(snapshot(sent.at(-1)).events.find(e=>e.type==='countdown-jump').data.clockShiftMs,2000);
});

test('upload rejection is bounded; errors never include arbitrary messages, stacks or user data',async t=>{
 const sent=[],f=fixture(t,async b=>{sent.push(b);throw new Error('backend unavailable');});
 const event=new Event('error');Object.assign(event,{error:new TypeError('SECRET_TOKEN / user private cards'),message:'SECRET_TOKEN'});f.win.dispatchEvent(event);
 await assert.rejects(f.diagnostics.upload());
 const raw=JSON.stringify(sent[0]);assert.equal(raw.includes('SECRET_TOKEN'),false);assert.equal(raw.includes('private cards'),false);
 assert.equal(snapshot(sent[0]).events.find(e=>e.type==='window-error').data.name,'TypeError');
 await assert.rejects(f.diagnostics.upload(),/rate limited/);assert.equal(sent.length,1);
 f.diagnostics.destroy();assert.equal(tableDiagnostics(f.root),undefined);assert.equal(f.frames.size,0);
 await assert.rejects(f.diagnostics.upload(),/unavailable/);
});

test('manual concurrency shares a diagnostic ID and logout cancels an in-flight authenticated request',async t=>{
 let finish;const f=fixture(t,()=>new Promise(resolve=>{finish=resolve;}));
 const a=f.diagnostics.upload(),b=f.diagnostics.upload();await drain();finish();assert.equal(await a,await b);
 const abort=new AbortController();let receivedSignal;
 const http=new HttpClient(()=> 'secret-auth',{baseUrl:'https://example.invalid/api',fetch:async(_url,options)=>{
  assert.equal(options.headers.md5at,'secret-auth');receivedSignal=options.signal;
  assert.equal(options.body.includes('secret-auth'),false);
  return new Promise((_resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
 }});
 const real=TableDiagnostics.forHttp({roomID:1,matchID:0,roomType:512,gameType:0},http,abort.signal);
 real.attach(f.root);const pending=real.upload();await drain();real.destroy();
 assert.equal(receivedSignal.aborted,true);await assert.rejects(pending);
});

test('headless room lifecycle may destroy diagnostics before a browser view attaches',()=>{
 const diagnostics=new TableDiagnostics({roomID:1,matchID:0,roomType:512,gameType:0},async()=>{});
 assert.doesNotThrow(()=>diagnostics.destroy());
});

test('a visible two-digit skip is captured even when raw elapsed time is under 1.5 seconds',async t=>{
 const sent=[],f=fixture(t,async body=>sent.push(body)),node={closest:()=>null};
 f.diagnostics.countdown(node,10.05,100,2,false);
 f.advance(1100);f.diagnostics.countdown(node,8.95,100,2,false);
 await f.diagnostics.upload();
 const event=snapshot(sent[0]).events.find(e=>e.type==='countdown-jump');
 assert.equal(event.data.previousDisplay,11);assert.equal(event.data.currentDisplay,9);assert.equal(event.data.displayDeltaSeconds,2);
});

test('high heap usage and growing heap are sampled automatically without a frame stall',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const MiB=1048576,memory={usedJSHeapSize:128*MiB,jsHeapSizeLimit:512*MiB},sent=[];
 const f=fixture(t,async b=>sent.push(b),{memory,scope:'audit-account'});
 for(let i=0;i<1900;i++){f.advance(16);if(i>1800)memory.usedJSHeapSize=210*MiB;f.diagnostics.frame();}
 t.mock.timers.tick(250);await drain();
 assert.equal(sent.length,1);assert.equal(snapshot(sent[0]).reason,'memory-growth');
 assert.ok(snapshot(sent[0]).memorySamples.length<=13);
 assert.equal(snapshot(sent[0]).memory.processMemoryMeasured,false);
 assert.ok(f.session.has('mx_table_health:audit-account'));
 memory.usedJSHeapSize=450*MiB;
 for(let i=0;i<4500;i++){f.advance(16);f.diagnostics.frame();}
 t.mock.timers.tick(250);await drain();
 assert.equal(sent.length,2);assert.equal(snapshot(sent[1]).reason,'memory-pressure');
 f.diagnostics.destroy();assert.equal(f.session.size,0);
});

test('resource census is bounded, does not retain image URLs, and large Canvas buffers trigger',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const sent=[],elements=[{tagName:'CANVAS',width:4096,height:4096},
  ...Array.from({length:600},()=>({tagName:'IMG',naturalWidth:100,naturalHeight:200,src:'SECRET-image-url'}))];
 const f=fixture(t,async b=>sent.push(b),{elements,scope:'audit-account'});
 t.mock.timers.tick(250);await drain();
 assert.equal(sent.length,1);const data=snapshot(sent[0]);
 assert.equal(data.reason,'render-resource-pressure');assert.equal(data.memory.resourceScanTruncated,true);
 assert.equal(data.memory.images,511);assert.equal(data.memory.decodedImageBytesEstimate,80000);
 assert.equal(data.memory.canvasBackingBytesEstimate,64*1048576);
 assert.equal(JSON.stringify(sent).includes('SECRET-image-url'),false);
 assert.equal([...f.session.values()].join('').includes('SECRET-image-url'),false);
});

test('an unclosed scoped session is reported on next attachment with only a whitelisted checkpoint',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const at=1700000000000,storage=new Map([['mx_table_health:audit-account',JSON.stringify({
  version:1,sessionID:'previous-session-123',at:at-15000,visible:true,roomID:7,mySeat:2,maxFrameGapMs:2200,
  memory:{at:at-15000,usedJSHeapSize:300000000,secret:'SECRET_TOKEN'},secret:'SECRET_TOKEN',
 })]]),sent=[];
 const f=fixture(t,async b=>sent.push(b),{scope:'audit-account',storage});
 t.mock.timers.tick(250);await drain();
 assert.equal(sent.length,1);const data=snapshot(sent[0]);
 assert.equal(data.reason,'previous-session-unclosed');assert.equal(data.previousSession.roomID,7);
 assert.equal(data.previousSession.memory.usedJSHeapSize,300000000);
 assert.equal(JSON.stringify(sent).includes('SECRET_TOKEN'),false);
 f.win.dispatchEvent(new Event('pagehide'));
 assert.equal(storage.size,0);
 f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));
 assert.equal(storage.size,0,'late visibilitychange after pagehide must not recreate a crash marker');
 f.doc.hidden=false;f.win.dispatchEvent(new Event('pageshow'));
 assert.equal(storage.size,1,'bfcache restoration resumes checkpointing');
 f.diagnostics.destroy();assert.equal(storage.size,0);
});

test('old, malformed and other-account checkpoints are not reported as current-account crashes',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const storage=new Map([
  ['mx_table_health:other-account',JSON.stringify({version:1,sessionID:'previous-1234',at:1700000000000})],
  ['mx_table_health:audit-account',JSON.stringify({version:1,sessionID:'previous-1234',at:1699990000000,visible:true,memory:{at:1699990000000}})],
 ]),sent=[],f=fixture(t,async b=>sent.push(b),{scope:'audit-account',storage});
 t.mock.timers.tick(250);await drain();assert.equal(sent.length,0);
 await f.diagnostics.upload();assert.equal(snapshot(sent[0]).previousSession,null);
 f.diagnostics.visibility(false);assert.equal(JSON.parse(storage.get('mx_table_health:audit-account')).visible,false);
 f.diagnostics.destroy();assert.ok(storage.has('mx_table_health:other-account'));
});

test('retained CSS/Spine caches detect resource pressure even without a JS heap API',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const releaseA=retainResourceFootprint('imageCache',100*1048576),releaseB=retainResourceFootprint('spineImages',32*1048576);
 t.after(()=>{releaseA();releaseB();});
 const sent=[],f=fixture(t,async b=>sent.push(b));
 t.mock.timers.tick(250);await drain();
 assert.equal(sent.length,1);const data=snapshot(sent[0]);assert.equal(data.reason,'render-resource-pressure');
 assert.equal(data.memory.cachedImageBytesEstimate,100*1048576);assert.equal(data.memory.cachedSpineImages,1);
 releaseA();releaseA();releaseB();
 assert.deepEqual(resourceFootprint().imageCache,{count:0,bytes:0});
 f.advance(15000);await f.diagnostics.upload();assert.equal(snapshot(sent.at(-1)).memory.cachedSpineImageBytesEstimate,0);
});

test('active audio voices and AudioContext state are sampled, checkpointed, and trigger pressure when leaked',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const releases=Array.from({length:32},()=>retainAudioVoice());
 setAudioContextState('interrupted');
 t.after(()=>{releases.forEach(r=>r());setAudioContextState(null);});
 const sent=[],storage=new Map();
 const f=fixture(t,async b=>sent.push(b),{scope:'audit-account',storage});
 t.mock.timers.tick(250);await drain();
 assert.equal(sent.length,1);
 const data=snapshot(sent[0]);
 assert.equal(data.reason,'render-resource-pressure');
 assert.equal(data.memory.activeAudioVoices,32);
 assert.equal(data.memory.audioContextState,'interrupted');
 const checkpoint=JSON.parse(storage.get('mx_table_health:audit-account'));
 assert.equal(checkpoint.memory.activeAudioVoices,32);
 assert.equal(checkpoint.memory.audioContextState,'interrupted');
 releases.forEach(r=>r());setAudioContextState(null);
 assert.deepEqual(audioFootprint(),{activeVoices:0,contextState:null});
});
