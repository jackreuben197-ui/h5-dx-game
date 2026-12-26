/** Numeric gauges only: never retain assets, URLs or callbacks to resource owners. */
export type ResourceKind = 'imageCache' | 'spineImages' | 'audioBuffers';
const gauges = {
  imageCache: {count:0,bytes:0}, spineImages: {count:0,bytes:0}, audioBuffers: {count:0,bytes:0},
};
const audioStates = new Set(['running','suspended','interrupted','closed']);
const audioStatus: {activeVoices:number;contextState:string|null} = {activeVoices:0,contextState:null};
export function retainResourceFootprint(kind: ResourceKind, bytes: number): () => void {
  if(!Number.isFinite(bytes) || bytes<=0)return ()=>{};
  const gauge=gauges[kind];gauge.count++;gauge.bytes+=bytes;
  let released=false;
  return ()=>{if(released)return;released=true;gauge.count--;gauge.bytes-=bytes;};
}
export function retainAudioVoice(): () => void {
  audioStatus.activeVoices++;
  let released=false;
  return ()=>{if(released)return;released=true;audioStatus.activeVoices=Math.max(0,audioStatus.activeVoices-1);};
}
export function setAudioContextState(state: string | null): void {
  audioStatus.contextState=state&&audioStates.has(state)?state:null;
}
export function resourceFootprint(): Record<ResourceKind,{count:number;bytes:number}> {
  return {imageCache:{...gauges.imageCache},spineImages:{...gauges.spineImages},audioBuffers:{...gauges.audioBuffers}};
}
export function audioFootprint(): {activeVoices:number;contextState:string|null} {
  return {...audioStatus};
}
