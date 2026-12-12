import test from 'node:test';
import assert from 'node:assert/strict';
import {VideoAntiCheatConfig,VideoModel} from '../.test-build/logic/VideoModel.js';
import {TableMedia} from '../.test-build/media/TableMedia.js';
import {ProtocolRoomData} from '../.test-build/data/ProtocolRoomData.js';
import {GlobalConfigStore} from '../.test-build/data/GlobalConfigStore.js';
import {VideoMaskChange} from '../.test-build/net/messages/texas/VideoMaskChange.js';
import {MessageContext} from '../.test-build/net/messages/MessageContext.js';
import {pb} from './helpers/protocol-fixture.mjs';
const config=(type,mode,...switches)=>new VideoAntiCheatConfig(type,30,mode,...(switches.length?switches:[true,true,true,true,true,true,true]),1,1);
// Run the room lifecycle against SDK/device boundaries; count live capture, not just UI flags.
function mediaFixture(t,type=2,mode=0,record={}){
 const data=new ProtocolRoomData(),abort=new AbortController(),global=new GlobalConfigStore(),errors=[],tracks=[],clients=[],audioConfigs=[],subscriptions=[],standups=[];
 const diagnostics=[];t.mock.method(console,'warn',(...args)=>diagnostics.push(args));
 data.record={...new pb.RoomRecord().toObject(),rid:42,antiCheatType:type,antiCheatVideoType:mode,...record};
 data.snapshot={playersList:[{seatId:1,userRid:8},{seatId:2,userRid:9}],myInfo:{seatId:1},operatorList:[]};
 function createTrack(kind){
  const listeners=new Map();
  const native=()=>Object.assign(new EventTarget(),{kind,readyState:'live',muted:false,stop(){this.readyState='ended';}});
  let current=native();
  const track={kind,enabled:true,muted:false,closed:false,
   on(event,callback){listeners.set(event,callback);},
   off(event,callback){if(listeners.get(event)===callback)listeners.delete(event);},
   emit(event){listeners.get(event)?.();},
   stop(){},close(){this.closed=true;current.stop();},
   getMediaStreamTrack:()=>current,getVolumeLevel:()=>1,
   async setMuted(muted){this.muted=muted;},
   async setEnabled(enabled){
    assert.equal(this.closed,false);current.stop();this.enabled=enabled;
    if(enabled)current=native();
    listeners.get('track-updated')?.();
   }
  };
  tracks.push(track);return track;
 }
 const sdk={setLogLevel(){},
  createClient(){
   const client={remoteUsers:[],published:[],handlers:new Map(),
    on(event,callback){this.handlers.set(event,callback);},removeAllListeners(){this.handlers.clear();},
    async join(){},async leave(){this.left=true;this.published=[];},
    async publish(value){
     const list=Array.isArray(value)?value:[value];
     assert.equal(this.published.some(previous=>list.some(track=>track!==previous&&track.kind===previous.kind)),false,'old publication must be removed before publishing another track of the same kind');
     this.published.push(...list);
    },
    async unpublish(value){const list=Array.isArray(value)?value:[value];this.published=this.published.filter(track=>!list.includes(track));},
    async subscribe(user,kind){subscriptions.push([user.uid,kind]);user[`${kind}Track`]={isPlaying:false,plays:0,volumes:[],setVolume(volume){this.volumes.push(volume);},play(){this.isPlaying=true;this.plays++;},stop(){this.isPlaying=false;},getVolumeLevel:()=>0};}
   };
   clients.push(client);return client;
  },
  async createMicrophoneAudioTrack(config){audioConfigs.push(config);return createTrack('audio');},
  async createCameraVideoTrack(){return createTrack('video');}
 };
 const media=new TableMedia(data,8,{async request(){return 'test-token';}},global,abort.signal,error=>errors.push(error),0,async()=>{standups.push(data.snapshot.myInfo.seatId);});
 media.loadSdk=async()=>({default:sdk});
 t.after(async()=>{abort.abort();await media.queue;});
 return {media,data,global,abort,errors,tracks,clients,sdk,createTrack,audioConfigs,subscriptions,standups,diagnostics,
  get captures(){return tracks.filter(track=>track.kind==='audio'&&track.getMediaStreamTrack().readyState==='live').length;},
  async join(){media.sync();await media.queue;assert.equal(media.joined,true);}
 };
}
test('CC voice, forced, random and sequence initial capture/permission branches',()=>{
 const audio=config(2,0).getSeatedSetting();assert.equal(audio.enableCamera,false);assert.equal(audio.canOpMicrophone,true);assert.equal(audio.openMicrophone,false);
 for(const mode of [VideoModel.FULL_TIME,VideoModel.FORCE]){const s=config(3,mode).getSeatedSetting();assert.equal(s.openCamera,true);assert.equal(s.openMicrophone,true);assert.equal(s.canOpCamera,false);assert.equal(s.canOpMicrophone,false);assert.equal(s.canDisablePowerSaving,false);}
 for(const mode of [VideoModel.RANDOM,VideoModel.SEQUENCE]){const s=config(3,mode).getSeatedSetting();assert.equal(s.openCamera,false);assert.equal(s.openMicrophone,false);assert.equal(s.canSwitchPowerSaving,false);}
});
test('CC optional mask and middle switches remain independent',()=>{
 const c=config(3,VideoModel.HUMAN,false,true,true,false,true,false,true),s=c.getSeatedSetting();
 assert.equal(s.openCamera,true);assert.equal(s.canOpCamera,false);assert.equal(s.openMicrophone,false);assert.equal(s.canOpMicrophone,true);assert.equal(s.openPowerSaving,false);assert.equal(s.canDisablePowerSaving,true);
 assert.equal(c.getVisibleVideoMaskId(0),0);assert.equal(c.getVisibleVideoMaskId(5),1);assert.equal(config(3,1).getVisibleVideoMaskId(0),1);
});
test('1133 changes only current occupant and normalizes old mask ids',()=>{
 const d=new ProtocolRoomData();d.snapshot={playersList:[{seatId:1,userRid:8,videoMaskId:0}],myInfo:{seatId:0}};
 const c=new MessageContext(d,pb);assert.equal(VideoMaskChange({userRid:7,videoMaskId:2},c),false);assert.equal(VideoMaskChange({userRid:8,videoMaskId:6},c),true);assert.equal(d.snapshot.playersList[0].videoMaskId,1);
});
test('remote media cannot appear on an empty or replaced seat; abort closes local tracks',async()=>{
 const d=new ProtocolRoomData(),abort=new AbortController();d.record={...new pb.RoomRecord().toObject(),antiCheatType:3};d.snapshot={playersList:[{seatId:1,userRid:8}],myInfo:{seatId:1}};
 const media=new TableMedia(d,8,{},new GlobalConfigStore(),abort.signal,()=>{},0);let stopped=0;
 media.video={close(){stopped++},stop(){},};media.joined=true;media.camera=true;assert.ok(media.videoTrack(8));
 d.snapshot.playersList=[{seatId:1,userRid:9}];assert.equal(media.videoTrack(8),undefined);assert.equal(media.seated,false);
 abort.abort();await media.queue;assert.ok(stopped>=1);assert.equal(media.joined,false);assert.equal(media.video,undefined);
});
test('902 random countdown opens capture, blocks closing during verification, then retains the open tracks',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:10000});
 const f=mediaFixture(t,3,VideoModel.RANDOM,{powerSaving:1}),{media}=f;
 f.global.setConfig({anti_cheat_video_config:{random_countdown:1,time_limit:2}});await f.join();
 assert.equal(f.captures,0);
 media.randomVerify();media.randomVerify();assert.equal(media.timers.length,2);assert.equal(media.camera,false);
 t.mock.timers.tick(1000);await media.queue;assert.equal(media.camera,true);assert.equal(media.microphone,true);assert.equal(media.canSwitchMask,true);assert.equal(f.captures,1);
 await media.toggle('camera');assert.equal(media.camera,true);
 t.mock.timers.tick(2000);assert.equal(media.camera,true);assert.equal(media.canOpCamera,true);await media.toggle('camera');assert.equal(media.camera,false);
});
test('sequence follows only ordinary own operator and closes on action completion',async(t)=>{
 const f=mediaFixture(t,3,VideoModel.SEQUENCE),{data:d,media}=f;await f.join();assert.equal(f.captures,0);
 d.snapshot.operatorList=[{seatId:1,isInsurance:true}];media.sync();await media.queue;assert.equal(media.camera,false);
 d.snapshot.operatorList=[{seatId:1}];media.sync();await media.queue;assert.equal(media.camera,true);assert.equal(media.microphone,true);assert.equal(f.captures,1);
 d.snapshot.operatorList=[{seatId:2}];media.sync();await media.queue;assert.equal(media.camera,false);assert.equal(media.microphone,false);assert.equal(f.captures,0);
 d.snapshot.operatorList=[{seatId:1}];media.sync();await media.queue;assert.equal(media.microphoneActive,true);assert.equal(f.captures,1);
});

test('remote preferences apply before seating and preserve individual blocks on restore',async()=>{
 const d=new ProtocolRoomData();d.record={antiCheatType:3};d.snapshot={playersList:[{userRid:8},{userRid:9},{userRid:10}]};
 const media=new TableMedia(d,8,{},new GlobalConfigStore(),new AbortController().signal,()=>{},0);
 await media.setRemoteEnabled('video',false);await media.setRemoteEnabled('audio',false);
 const viewers=[9,10].map(uid=>({uid,hasVideo:true,hasAudio:true}));
 media.client={remoteUsers:viewers,async subscribe(user,kind){
   if(kind==='video')user.videoTrack={stop(){}};
   else user.audioTrack={setVolume(value){user.volume=value;},isPlaying:true};
 },async unsubscribe(user,kind){delete user[kind+'Track'];}};
 media.joined=true;
 for(const user of viewers)await media.subscribe(user);
 assert.deepEqual(viewers.map(u=>[u.volume,!!u.videoTrack]),[[0,false],[0,false]]);
 await media.toggleRemote('audio',9);await media.toggleRemote('video',9);
 await media.setRemoteEnabled('audio',true);await media.setRemoteEnabled('video',true);
 assert.deepEqual(viewers.map(u=>[u.volume,!!u.videoTrack]),[[0,false],[100,true]]);
 await media.setRemoteEnabled('video',false);assert.equal(viewers[1].videoTrack,undefined);assert.equal(viewers[1].volume,100);
 media.client=undefined;media.destroy();await media.queue;
});

test('microphone icon follows native interruption and remote publication state',()=>{
 const d=new ProtocolRoomData(),abort=new AbortController();d.record={...new pb.RoomRecord().toObject(),antiCheatType:2};
 const media=new TableMedia(d,8,{},new GlobalConfigStore(),abort.signal,()=>{},0);
 const track={readyState:'live',muted:false};media.audio={enabled:true,getMediaStreamTrack:()=>track};media.microphone=true;
 assert.equal(media.microphoneActive,true);track.muted=true;assert.equal(media.audioEnabled(8),false);
 track.muted=false;assert.equal(media.audioEnabled(8),true);track.readyState='ended';assert.equal(media.audioEnabled(8),false);
 const user={uid:9,hasAudio:false};media.client={remoteUsers:[user]};assert.equal(media.audioEnabled(9),false);
 user.hasAudio=true;assert.equal(media.audioEnabled(9),true);media.blockedAudio.add(9);assert.equal(media.audioEnabled(9),false);
 media.audio=undefined;media.client=undefined;media.destroy();
});

test('voice room listens without capture; repeated mic toggles stop and restart the device',async(t)=>{
 const f=mediaFixture(t),{media}=f;await f.join();
 assert.equal(f.tracks.length,0,'default closed mic must not request a capture track');
 assert.equal(media.microphoneActive,false);
 const client=f.clients[0],remote={uid:9,hasAudio:true};client.remoteUsers.push(remote);
 client.handlers.get('user-published')(remote,'audio');await media.subscribe(remote);
 assert.equal(remote.audioTrack.isPlaying,true,'closed local mic must still hear other players');
 for(let i=0;i<3;i++){
  await media.toggle('voice');assert.equal(f.captures,1);assert.equal(media.microphoneActive,true);
  const native=media.audio.getMediaStreamTrack();
  native.muted=true;native.dispatchEvent(new Event('mute'));assert.equal(media.audioInterrupted,true);
  native.muted=false;native.dispatchEvent(new Event('unmute'));assert.equal(media.microphoneActive,true);
  await media.toggle('voice');assert.equal(f.captures,0);assert.equal(native.readyState,'ended');assert.equal(media.microphoneActive,false);
  assert.equal(remote.audioTrack.isPlaying,true);
 }
 await media.toggle('voice');
 assert.deepEqual(f.audioConfigs,[{encoderConfig:'speech_standard'}],'conversation must use the speech encoder profile');
 const audio=media.audio;
 f.data.snapshot.myInfo.seatId=0;media.sync();await media.queue;
 assert.equal(audio.closed,true);assert.equal(f.captures,0);
 f.data.snapshot.myInfo.seatId=1;await f.join();
 assert.equal(f.captures,0);assert.equal(media.audio,undefined);assert.equal(media.microphone,false);
 assert.deepEqual(f.errors,[]);
 assert.deepEqual(f.standups,[],'normal mic toggles and standing must not be treated as permission loss');
});

test('forced video room still starts audio and abort releases all capture',async(t)=>{
 const f=mediaFixture(t,3,VideoModel.FULL_TIME);await f.join();
 assert.equal(f.captures,1);assert.equal(f.media.microphoneActive,true);assert.equal(f.media.camera,true);
 await f.media.toggle('voice');assert.equal(f.captures,1,'forced mic cannot be disabled by the button');
 f.abort.abort();assert.equal(f.captures,0);await f.media.queue;
 assert.ok(f.tracks.every(track=>track.closed));assert.equal(f.media.joined,false);
});

for(const exit of ['stand','abort'])test(`late microphone permission after ${exit} cannot retain capture or publish`,async(t)=>{
 const f=mediaFixture(t);await f.join();
 let resolveCapture,requested;
 const requestStarted=new Promise(resolve=>{requested=resolve;});
 f.sdk.createMicrophoneAudioTrack=()=>{requested();return new Promise(resolve=>{resolveCapture=resolve;});};
 const opening=f.media.toggle('voice');await requestStarted;
 if(exit==='abort')f.abort.abort();else{f.data.snapshot.myInfo.seatId=0;f.media.sync();}
 const late=f.createTrack('audio');resolveCapture(late);await opening;await f.media.queue;
 assert.equal(late.closed,true);assert.equal(f.captures,0);assert.equal(f.clients[0].published.length,0);assert.equal(f.media.microphone,false);
});

test('failed audio publication releases capture and allows a later retry',async(t)=>{
 const f=mediaFixture(t);await f.join();
 const client=f.clients[0],publish=client.publish;
 client.publish=async()=>{throw new Error('publish failed');};
 await assert.rejects(f.media.toggle('voice'),/publish failed/);
 assert.equal(f.captures,0);assert.equal(f.media.audio,undefined);assert.equal(f.media.microphone,false);
 client.publish=publish;await f.media.toggle('voice');assert.equal(f.captures,1);assert.equal(f.media.microphoneActive,true);
});

test('failed device restart releases a partially acquired microphone and can retry',async(t)=>{
 const f=mediaFixture(t);await f.join();await f.media.toggle('voice');await f.media.toggle('voice');
 const audio=f.media.audio,setEnabled=audio.setEnabled;
 audio.setEnabled=async function(enabled){await setEnabled.call(this,enabled);throw new Error('device restart failed');};
 await assert.rejects(f.media.toggle('voice'),/device restart failed/);
 assert.equal(f.captures,0);assert.equal(audio.closed,true);assert.equal(f.media.microphone,false);
 await f.media.toggle('voice');assert.equal(f.captures,1);assert.equal(f.media.microphoneActive,true);
});

test('unchanged nine-player room updates do not reconfigure playback or multiply media renders',async(t)=>{
 const f=mediaFixture(t);await f.join();clearInterval(f.media.volumeTimer);
 const users=Array.from({length:8},(_,i)=>({uid:i+9,hasAudio:true}));
 f.data.snapshot.playersList=[{seatId:1,userRid:8},...users.map((user,i)=>({seatId:i+2,userRid:user.uid}))];
 f.clients[0].remoteUsers.push(...users);
 await Promise.all(users.map(user=>f.media.subscribe(user)));
 let changes=0;f.media.on(TableMedia.CHANGE,()=>changes++);
 for(let i=0;i<100;i++){f.media.sync();await Promise.all([...f.media.subscribing.values()]);}
 assert.equal(changes,100,'only the room update should notify; already subscribed peers do not each re-render');
 assert.equal(f.subscriptions.length,8);
 for(const user of users){assert.deepEqual(user.audioTrack.volumes,[100]);assert.equal(user.audioTrack.plays,1);}
 await f.media.toggleRemote('audio',9);assert.deepEqual(users[0].audioTrack.volumes,[100,0]);
 for(let i=0;i<5;i++){f.media.sync();await Promise.all([...f.media.subscribing.values()]);}
 assert.deepEqual(users[0].audioTrack.volumes,[100,0]);
 await f.media.toggleRemote('audio',9);assert.deepEqual(users[0].audioTrack.volumes,[100,0,100]);
});

test('muted remote audio is excluded from speaker polling',async(t)=>{
 t.mock.timers.enable({apis:['setInterval']});
 const f=mediaFixture(t);await f.join();
 const user={uid:9,hasAudio:true};f.clients[0].remoteUsers.push(user);await f.media.subscribe(user);
 user.audioTrack.getVolumeLevel=()=>.9;
 t.mock.timers.tick(300);assert.deepEqual([...f.media.speaking],[9]);
 await f.media.toggleRemote('audio',9);
 t.mock.timers.tick(300);assert.deepEqual([...f.media.speaking],[]);
});

test('republishing a retained remote track still notifies the microphone view',async(t)=>{
 const f=mediaFixture(t);await f.join();clearInterval(f.media.volumeTimer);
 const user={uid:9,hasAudio:false};f.clients[0].remoteUsers.push(user);
 await f.clients[0].subscribe(user,'audio');
 let changes=0;f.media.on(TableMedia.CHANGE,()=>changes++);
 user.hasAudio=true;f.clients[0].handlers.get('user-published')(user,'audio');
 await f.media.subscribe(user);await Promise.resolve();
 assert.equal(f.media.audioEnabled(9),true);assert.ok(changes>0);
 assert.equal(f.subscriptions.length,1,'an existing track does not need a duplicate subscription');
});

function mockPermission(t,query){
 const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{permissions:{query}}});
 t.after(()=>{if(original)Object.defineProperty(globalThis,'navigator',original);else delete globalThis.navigator;});
}

for(const source of ['native','sdk','poll'])test(`${source} recording end requests one standup, releases capture and retains the room`,async(t)=>{
 t.mock.timers.enable({apis:['setInterval']});
 const f=mediaFixture(t);await f.join();await f.media.toggle('voice');
 const audio=f.media.audio,native=audio.getMediaStreamTrack();
 if(source==='sdk')audio.emit('track-ended');
 else{native.readyState='ended';if(source==='native')native.dispatchEvent(new Event('ended'));else t.mock.timers.tick(300);}
 native.dispatchEvent(new Event('ended'));audio.emit('track-ended');
 await f.media.queue;
 assert.deepEqual(f.standups,[1]);assert.equal(f.errors.length,1);assert.match(f.errors[0],/麦克风录音已停止/);
 assert.equal(audio.closed,true);assert.equal(f.captures,0);assert.equal(f.media.joined,false);assert.equal(f.clients[0].left,true);
 assert.equal(f.data.snapshot.myInfo.seatId,1,'only the authoritative server message may release the seat');
 f.media.sync();await f.media.queue;await f.media.toggle('voice');
 assert.equal(f.clients.length,1,'room updates must not reopen capture while waiting for standup');
 assert.equal(f.captures,0);
 f.data.snapshot.myInfo.seatId=0;f.media.sync();await f.media.queue;
 f.data.snapshot.myInfo.seatId=1;await f.join();await f.media.toggle('voice');
 assert.equal(f.media.microphoneActive,true,'a later seat session can acquire capture again');
});

test('temporary native mute and RTC reconnect do not stand up; muted local audio is not shown as speaking',async(t)=>{
 t.mock.timers.enable({apis:['setInterval']});
 const f=mediaFixture(t);await f.join();await f.media.toggle('voice');
 const native=f.media.audio.getMediaStreamTrack();
 native.muted=true;native.dispatchEvent(new Event('mute'));t.mock.timers.tick(900);
 assert.equal(f.media.microphoneActive,false);assert.deepEqual([...f.media.speaking],[]);
 f.clients[0].handlers.get('connection-state-change')('RECONNECTING','CONNECTED','NETWORK_ERROR');
 native.muted=false;native.dispatchEvent(new Event('unmute'));t.mock.timers.tick(300);
 assert.equal(f.media.microphoneActive,true);assert.deepEqual(f.standups,[]);assert.deepEqual(f.errors,[]);
 const metadata=f.diagnostics.map(entry=>entry[1]);
 assert.ok(metadata.some(value=>value.event==='track-muted'));
 assert.ok(metadata.every(value=>!('uid' in value)&&!('token' in value)&&!('channel' in value)));
});

test('permission revocation while mic is closed still stands up once and detaches the permission listener',async(t)=>{
 const permission=Object.assign(new EventTarget(),{state:'granted'});
 mockPermission(t,async()=>permission);
 const f=mediaFixture(t);await f.join();assert.equal(f.captures,0);
 permission.state='denied';permission.dispatchEvent(new Event('change'));permission.dispatchEvent(new Event('change'));
 await f.media.queue;
 assert.deepEqual(f.standups,[1]);assert.equal(f.errors.length,1);assert.match(f.errors[0],/麦克风权限已关闭/);
 assert.equal(f.media.permission,undefined);assert.equal(f.clients[0].left,true);
});

test('unsupported permission query uses native track events without failing the room',async(t)=>{
 mockPermission(t,()=>{throw new TypeError('microphone permission is unsupported');});
 const f=mediaFixture(t);await f.join();await f.media.toggle('voice');
 f.media.audio.emit('track-ended');await f.media.queue;
 assert.deepEqual(f.standups,[1]);assert.equal(f.errors.length,1);
});

for(const exit of ['stand','abort'])test(`late permission query after ${exit} cannot stand up an expired session`,async(t)=>{
 let resolvePermission;
 mockPermission(t,()=>new Promise(resolve=>{resolvePermission=resolve;}));
 const f=mediaFixture(t);await f.join();
 if(exit==='abort')f.abort.abort();else{f.data.snapshot.myInfo.seatId=0;f.media.sync();}
 const permission=Object.assign(new EventTarget(),{state:'denied'});
 resolvePermission(permission);await f.media.queue;
 permission.dispatchEvent(new Event('change'));
 assert.deepEqual(f.standups,[]);assert.deepEqual(f.errors,[]);assert.equal(f.media.permission,undefined);
});

for(const stage of ['create','restart','join'])test(`microphone permission denial during ${stage} becomes a standup instead of a raw error or rejoin`,async(t)=>{
 const f=mediaFixture(t,stage==='join'?3:2,stage==='join'?VideoModel.FULL_TIME:0);
 const denied=Object.assign(new Error('device permission denied'),{code:'PERMISSION_DENIED'});
 if(stage==='restart'){
  await f.join();await f.media.toggle('voice');await f.media.toggle('voice');
  f.media.audio.setEnabled=async()=>{throw denied;};
 }else f.sdk.createMicrophoneAudioTrack=async()=>{throw denied;};
 if(stage==='join'){f.media.sync();await f.media.queue;}
 else{if(stage!=='restart')await f.join();await f.media.toggle('voice');}
 await f.media.queue;
 assert.deepEqual(f.standups,[1]);assert.equal(f.errors.length,1);assert.match(f.errors[0],/麦克风权限已关闭/);
 assert.equal(f.captures,0);assert.equal(f.media.joined,false);assert.equal(f.media.microphone,false);
 assert.ok(f.tracks.every(track=>track.closed));
});

test('failed automatic standup remains in the room with a manual retry prompt and no duplicate request',async(t)=>{
 const f=mediaFixture(t);await f.join();await f.media.toggle('voice');
 let attempts=0;
 f.media.standupForMicrophone=async()=>{attempts++;throw new Error('standup timeout');};
 f.media.audio.emit('track-ended');await f.media.queue;await Promise.resolve();
 assert.equal(attempts,1);assert.equal(f.errors.length,2);assert.match(f.errors[1],/自动站起失败/);
 assert.equal(f.data.snapshot.myInfo.seatId,1);assert.equal(f.captures,0);
 f.media.sync();await f.media.queue;assert.equal(attempts,1);
});
