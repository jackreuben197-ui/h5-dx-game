import assert from 'node:assert/strict';
import test from 'node:test';
import {playerProfileMetrics,playerProfileStats} from '../.test-build/logic/PlayerProfileStats.js';

test('cash profile uses the new action metrics, per-mille table VPIP and AF multiplier',()=>{
 const stats=playerProfileStats({user_random_id:105,room_total_hand:24,pool_rate:255,room_data:[{
  total_game_cnt:12,total_hand:98,user_play_duration_total:3661,
  vpip:99,prf:99,long_vpip_rate:25,short_vpip_rate:null,preflop_raise_rate:12.34,
  aggression_factor:3,wins:31,fold_rate:60,showdown_rate:33.33,showdown_win_rate:0,
 }]});
 assert.deepEqual(playerProfileMetrics(stats),{
  totalGames:'12',totalHands:'98',totalDuration:'1 h',
  longVpip:'25%',shortVpip:'—',preflopRaise:'12.3%',aggressionFactor:'3.0',
  wins:'31%',tableVpip:'25.5%',fold:'60%',showdown:'33.3%',showdownWin:'0%',
 });
});

test('zero-valued samples stay visible; zero table hands suppress only table VPIP',()=>{
 const metrics=playerProfileMetrics({room_total_hand:0,pool_rate:0,room_data:{
  total_game_cnt:0,total_hand:0,user_play_duration_total:0,long_vpip_rate:0,short_vpip_rate:0,
  preflop_raise_rate:0,aggression_factor:0,wins:0,fold_rate:0,showdown_rate:0,showdown_win_rate:0,
 }});
 assert.deepEqual(Object.values(metrics),['0','0','0 min','0%','0%','0%','0.0','0%','—','0%','0%','0%']);
 assert.equal(playerProfileMetrics({room_total_hand:1,pool_rate:0}).tableVpip,'0%');
});

test('absent and null metrics show dashes without using the legacy VPIP and PFR',()=>{
 assert.ok(Object.values(playerProfileMetrics()).every(value=>value==='—'));
 const metrics=playerProfileMetrics({room_data:{total_hand:2,vpip:45,prf:20,wins:0,aggression_factor:null}});
 assert.equal(metrics.totalHands,'2');assert.equal(metrics.wins,'0%');
 for(const key of ['longVpip','shortVpip','preflopRaise','aggressionFactor','fold','showdown','showdownWin','totalDuration','tableVpip'])assert.equal(metrics[key],'—');
 assert.equal(playerProfileMetrics({room_data:{long_vpip_rate:NaN,aggression_factor:Infinity}}).aggressionFactor,'—');
});

test('total duration rounds positive sub-minute play up and complete minutes/hours down',()=>{
 const labels={minutes:'{0} 分钟',hours:'{0} 小时'};
 for(const [seconds,expected]of [[0,'0 分钟'],[0.1,'1 分钟'],[1,'1 分钟'],[59.9,'1 分钟'],[60,'1 分钟'],[719,'11 分钟'],[720,'12 分钟'],[779,'12 分钟'],[3599.9,'59 分钟'],[3600,'1 小时'],[3601,'1 小时'],[7199,'1 小时'],[7680,'2 小时'],[90061.9,'25 小时'],[null,'—'],[undefined,'—']]){
  assert.equal(playerProfileMetrics({room_data:{user_play_duration_total:seconds}},labels).totalDuration,expected,`${seconds} seconds`);
 }
});
