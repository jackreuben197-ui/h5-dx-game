import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const bundled = await build({entryPoints:['src/assets/style1/table/SeatRenderState.ts'],bundle:true,write:false,format:'esm'});
const {sameSeatRenderState,sameSeatPlacement} = await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const seat = () => ({mine:false,dealer:false,acting:true,handNum:2,presentation:'live',dealIndex:0,
  countdown:{seat:2,deadline:100,totalTime:20},
  player:{seat:2,userRid:12,name:'Player',chips:100,cards:[0,0],action:'',showCardsSelection:[],
    settlement:{cards:{highlight:[14]},win:{handValueType:2,collectedChips:100}}}});

test('cloned unchanged seats skip painting, full sync always reconciles animations',()=>{
  const previous=seat();
  assert.equal(sameSeatRenderState(undefined,previous),false);
  assert.equal(sameSeatRenderState(previous,structuredClone(previous)),true);
  assert.equal(sameSeatRenderState(previous,{...previous,presentation:'sync'}),false);
});

test('seat identity, countdown, cards, selections, settlement and layout presentation changes paint',()=>{
  const previous=seat();
  for(const change of [
    s=>{s.mine=true;},s=>{s.dealer=true;},s=>{s.acting=false;},s=>{s.handNum++;},
    s=>{s.presentation='deal';},s=>{s.showBB=true;},s=>{s.foldCountdown=true;},
    s=>{s.countdown.deadline++;},s=>{s.countdown.totalTime++;},
    s=>{s.player.userRid++;},s=>{s.player.chips++;},s=>{s.player.name='Renamed';},
    s=>{s.player.cards[0]=14;},s=>{s.player.folded=true;},s=>{s.player.showCardsSelection=[1];},
    s=>{s.player.settlement.cards.highlight=[29];},s=>{s.player.settlement.win.collectedChips++;},
    s=>{s.player=undefined;},
  ]) {const current=structuredClone(previous);change(current);assert.equal(sameSeatRenderState(previous,current),false);}
});

test('placement caching accounts for every layout coordinate and optional field',()=>{
  const position={x:10,y:20,controlsY:18,scale:1,edge:'left',cardsX:1,cardsY:2,cardScale:1,
    handSpread:3,backHandSpread:4,betX:5,betY:6,betIconX:7,betAnchor:'left',dealerX:8,dealerY:9,microphoneSide:'right'};
  assert.equal(sameSeatPlacement(undefined,position),false);
  assert.equal(sameSeatPlacement(position,{...position}),true);
  for(const key of Object.keys(position)){
    const changed={...position,[key]:typeof position[key]==='number'?position[key]+1:'different'};
    assert.equal(sameSeatPlacement(position,changed),false,key);
    const removed={...position};delete removed[key];
    assert.equal(sameSeatPlacement(position,removed),false,key);
  }
});
