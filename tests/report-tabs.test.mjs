import test from 'node:test';
import assert from 'node:assert/strict';
import { ReportController } from '../.test-build/logic/ReportController.js';
import { pb } from './helpers/protocol-fixture.mjs';
test('report publishes one loading snapshot and one result, ignoring late responses after close',async()=>{
 const pending=Promise.withResolvers();
 const controller=new ReportController({data:{},refreshReport:()=>pending.promise});
 const states=[];
 controller.on(ReportController.CHANGE,state=>states.push([state.open,state.loading,state.error]));
 controller.open();
 pending.resolve();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(states,[[true,true,''],[true,false,'']]);
 controller.open();
 controller.close();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(states.slice(2),[[true,true,''],[false,false,'']]);
 controller.destroy();
});
test('report tabs interpret protocol flags and omit the insurance page',()=>{
 const record=new pb.RoomRecord().toObject(),snapshot=new pb.ServerMessageEnterRoom().toObject();
 snapshot.roomInfo=new pb.RoomInfo().toObject();snapshot.handInfo=new pb.HandInfo().toObject();
 const controller=new ReportController({data:{record,snapshot}});
 record.jackpot=2;assert.deepEqual(controller.tabs,['battle']);
 record.insuranceOn=1;assert.deepEqual(controller.tabs,['battle']);
 record.squidBase=10;assert.deepEqual(controller.tabs,['battle','mode']);
 record.jackpot=1;assert.deepEqual(controller.tabs,['battle','jackpot','mode']);
 record.squidBase=0;record.jackpot=2;record.mushroomMode=1;assert.deepEqual(controller.tabs,['battle','mode']);
});
