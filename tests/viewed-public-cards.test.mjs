import assert from 'node:assert/strict';
import test from 'node:test';
import {mergeViewedPublicCards as merge} from '../.test-build/logic/MergeViewedPublicCards.js';

test('watch after a flop preserves the original three cards for incremental and cumulative replies',()=>{
  const flop=[10,49,48],turn=17,river=35;
  for(const reply of [[turn,river],[...flop,turn,river]]){
    const board=merge(flop,reply);
    assert.deepEqual(board,[...flop,turn,river]);
    assert.deepEqual(merge(board,reply),board,'a repeated reply cannot append a second board');
  }
  assert.deepEqual(merge(merge(flop,[turn]),[river]),[...flop,turn,river]);
  assert.deepEqual(merge(merge(flop,[...flop,turn]),[...flop,turn,river]),[...flop,turn,river]);
  assert.deepEqual(flop,[10,49,48],'the previous presentation remains immutable');
  assert.deepEqual(merge([],flop),flop);
});

test('watch rejects conflicting or overflowing cards without changing the current board',()=>{
  const flop=[10,49,48];
  for(const reply of [[17,35,40],[10,48,49,17,35],[49],[0],[NaN]])
    assert.throws(()=>merge(flop,reply),/公共牌回包无效/);
  assert.deepEqual(flop,[10,49,48]);
});
