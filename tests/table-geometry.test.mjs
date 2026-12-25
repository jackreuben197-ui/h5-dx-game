import test from 'node:test';
import assert from 'node:assert/strict';
import {TableGeometry, sameControlLayout} from '../.test-build/assets/style1/table/layouts/TableGeometry.js';
import {defaultTableUi} from '../.test-build/assets/style1/table/layouts/DefaultTableUi.js';

const initial = () => ({
  seatCount:8, mySeat:1, gameType:0, community:[], secondCommunity:[],
  players:[{seat:1,cards:[14,29]}, {seat:2,cards:[0,0]}],
});

test('unchanged geometry skips work while mutable seat, card and viewport inputs invalidate it', () => {
  const cache = new TableGeometry(), state = initial();
  let layout = defaultTableUi.createLayout('classic');
  const update = (board = 100, button = 100) => cache.update(layout, state, board, button);
  assert.equal(update(), true);
  state.players = structuredClone(state.players);
  Object.assign(state.players[1], {action:'call',chips:120,roundBet:40});
  assert.equal(update(), false);
  for (const change of [
    () => state.players[1].cards[0] = 11,
    () => state.players[1].cards.push(0),
    () => state.players[1].settlement = {win:{}},
    () => state.players[1].seat = 3,
    () => state.players.pop(),
    () => state.mySeat = 0,
    () => state.seatCount = 9,
    () => state.gameType = 1,
    () => state.community.push(14,15,16),
    () => state.secondCommunity.push(18,19,20),
    () => layout.bettingLayout = 'round',
    () => layout = defaultTableUi.createLayout('classic'),
    () => cache.invalidate(),
  ]) {
    change();
    assert.equal(update(), true, change.toString());
    assert.equal(update(), false);
  }
  assert.equal(update(110), true);
  assert.equal(update(110,90), true);
  assert.equal(update(110,90), false);
});

test('skipped seat and control calculations match fresh geometry across streets and layouts', () => {
  for (const id of ['original','classic','balanced','oval']) for (const mode of ['original','round','mixed']) {
    const layout = defaultTableUi.createLayout(id);
    layout.bettingLayout = mode;
    layout.resize(360,693,false,636);
    const cache = new TableGeometry(), state = initial();
    const measure = () => [layout.positions(state), layout.controls(state,1)];
    let result;
    for (const community of [[],[],[1,2,3],[1,2,3,4],[1,2,3,4,5],[]]) {
      state.community = community;
      if (cache.update(layout,state,100,100)) result = measure();
      assert.deepEqual(result,measure(),id+' '+mode);
    }
  }
});

test('control comparison checks scale, removed overrides and changed or added styles', () => {
  const a = {scale:1,styles:{left:'8px',top:'2px'}};
  assert.equal(sameControlLayout(undefined,a),false);
  assert.equal(sameControlLayout(a,structuredClone(a)),true);
  assert.equal(sameControlLayout(a,{...a,scale:1.1}),false);
  assert.equal(sameControlLayout(a,{...a,styles:{left:'8px'}}),false);
  assert.equal(sameControlLayout(a,{...a,styles:{...a.styles,top:'3px'}}),false);
  assert.equal(sameControlLayout(a,{...a,styles:{...a.styles,right:'1px'}}),false);
});
