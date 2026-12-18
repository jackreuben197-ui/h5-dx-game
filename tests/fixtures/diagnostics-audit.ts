import {GameClient} from '../../src/GameClient.js';
import {TableDiagnostics} from '../../src/logic/TableDiagnostics.js';
import {TexasGamePersonalSettings} from '../../src/data/TexasGamePersonalSettings.js';
import type {RoomHost,TableSnapshot} from '../../src/core/types.js';
if(!import.meta.env.DEV)throw Error('Development-only audit');
const style=document.createElement('style');
style.textContent='body{margin:0;background:#141414;color:white;font:13px system-ui}#stage{position:relative;width:390px;height:844px}.mx-test-menu{display:none!important}pre{white-space:pre-wrap}';
document.head.append(style);
const stage=document.querySelector<HTMLElement>('#stage')!,output=document.querySelector<HTMLElement>('#reports')!;
const reports:unknown[]=[];
const diagnostic=new TableDiagnostics({roomID:42,matchID:0,roomType:512,gameType:0},async body=>{
 reports.push(body);output.textContent=JSON.stringify(reports,null,2);output.dataset.count=String(reports.length);
});
const snapshot:TableSnapshot={roomID:42,matchID:0,handNum:1,revision:1,name:'诊断离线桌',mySeat:0,seatCount:9,actingSeat:2,smallBlind:10,
 pot:150,community:[],actions:[],presentation:'sync',countdowns:[{seat:2,deadline:Date.now()/1000+180,totalTime:180}],
 players:Array.from({length:9},(_,i)=>({seat:i+1,userRid:i+1,name:`玩家 ${i+1}`,chips:2000,cards:[0,0],action:''}))};
const host:RoomHost={getDiagnostics:()=>diagnostic,async enter(){return snapshot;},async command(){}};
const prefs=new TexasGamePersonalSettings();prefs.setSoundOnToStorage(false);prefs.updateAppearance({layout:'balanced'});
const game=new GameClient(stage,{host,preferences:prefs,minimumLoadingMs:0,layout:'portrait'});
await game.enter({roomID:42,matchID:0,roomType:512});
document.body.dataset.ready=game.getState().phase;
document.querySelector<HTMLButtonElement>('#stall')!.onclick=()=>{
 const until=performance.now()+2100;while(performance.now()<until){/* Explicit audit-only blocking task. */}
};
window.addEventListener('pagehide',()=>{game.destroy();diagnostic.destroy();},{once:true});
