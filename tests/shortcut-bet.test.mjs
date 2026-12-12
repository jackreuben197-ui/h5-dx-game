import test from 'node:test';
import assert from 'node:assert/strict';
import { ShortcutBet } from '../.test-build/logic/ShortcutBet.js';

const shortcuts=[{name:'50%',percent:.5},{name:'100%',percent:1},{name:'150%',percent:1.5}];
const turn=()=>({
  mySeat:4,players:[{seat:1,chips:50},{seat:4,chips:1000}],pot:900,
  actions:['call','raise','allin'],betting:{call:50,min:100,max:999,allIn:1000,step:1},
});

test('quick bets reaching or exceeding the balance become all-in before the raise cap',()=>{
  assert.deepEqual(ShortcutBet.calculate(shortcuts,turn()),[
    {label:'50%',amount:525,action:'raise'},
    {label:'100%',amount:1000,action:'allin'},
    {label:'150%',amount:1000,action:'allin'},
  ]);
});

test('quick bets below the balance retain the authoritative raise limits',()=>{
  const state=turn();state.betting.max=800;
  assert.deepEqual(ShortcutBet.calculate([{name:'90%',percent:.9}],state),[
    {label:'90%',amount:800,action:'raise'},
  ]);
});

test('quick bets cannot become all-in when the server does not allow it',()=>{
  const state=turn();state.actions=['call','raise'];
  assert.deepEqual(ShortcutBet.calculate(shortcuts,state).map(({amount,action})=>({amount,action})),[
    {amount:525,action:'raise'},{amount:999,action:'raise'},{amount:999,action:'raise'},
  ]);
});

test('all-in-only raises retain every configured shortcut',()=>{
  const state=turn();state.actions=['call','allin'];
  assert.deepEqual(ShortcutBet.calculate(shortcuts,state).map(({amount,action})=>({amount,action})),[
    {amount:1000,action:'allin'},{amount:1000,action:'allin'},{amount:1000,action:'allin'},
  ]);
});
