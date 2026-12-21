import type { IAgoraRTCClient, IAgoraRTCRemoteUser, ILocalAudioTrack, ILocalVideoTrack, IRemoteAudioTrack, IRemoteVideoTrack } from 'agora-rtc-sdk-ng';
import { EventSource } from '../binding/EventSource.js';
import type { ProtocolRoomData } from '../data/ProtocolRoomData.js';
import type { GlobalConfigStore } from '../data/GlobalConfigStore.js';
import type { HttpClient } from '../net/http/HttpClient.js';
import { VideoAntiCheatConfig, VideoModel } from '../logic/VideoModel.js';
import { i18nMgr } from '../i18n/i18nMgr.js';
import { AgoraConfig } from './AgoraConfig.js';
import { parseAgoraVoiceSubtitle, type VoiceSubtitleEntry } from './VoiceTranslationParser.js';
export type VideoTrack = ILocalVideoTrack | IRemoteVideoTrack;
/** One RTC client per room. Poker messages still travel exclusively through the H5 bridge. */
export class TableMedia extends EventSource {
  static readonly CHANGE = 'media-change';
  static readonly SUBTITLE = 'voice-subtitle';
  readonly config: VideoAntiCheatConfig;
  camera = false;
  microphone = false;
  remoteCamera = true;
  remoteMicrophone = true;
  oneKeyMute = false;
  oneKeyPowerSaving = false;
  joined = false;
  busy = false;
  maskId = 0;
  speaking = new Set<number>();
  subtitleEnabled = true;
  voiceTranslationActive = false;
  activeSubtitles: VoiceSubtitleEntry[] = [];
  subtitleHistory: VoiceSubtitleEntry[] = [];
  private subtitleFadeTimers = new Map<number, ReturnType<typeof setTimeout>>();
  get latestSubtitle(): VoiceSubtitleEntry | undefined { return this.activeSubtitles[0]; }
  get diagnosticTrackCounts(): [number, number, number] {
    const remote = this.client?.remoteUsers ?? [];
    return [Number(!!this.audio) + Number(!!this.video), remote.filter(u => !!u.audioTrack).length, remote.filter(u => !!u.videoTrack).length];
  }
  private client?: IAgoraRTCClient;
  private video?: ILocalVideoTrack;
  private audio?: ILocalAudioTrack;
  private disposed = false;
  private audioInterrupted = false;
  private audioChanging = false;
  private captureLost = false;
  private unwatchAudio?: () => void;
  private permission?: PermissionStatus;
  private unwatchPermission?: () => void;
  get microphoneActive(): boolean {
    const track=this.audio?.getMediaStreamTrack();
    return this.microphone && !!this.audio?.enabled && !this.audioInterrupted && !!track && track.readyState==='live' && !track.muted;
  }
  private generation = 0;
  private identity = '';
  private queue: Promise<unknown> = Promise.resolve();
  private randomActivated = false;
  get canOpCamera(){return this.seated&&(this.setting.canOpCamera||this.randomActivated);}
  get canOpMicrophone(){return this.seated&&(this.setting.canOpMicrophone||this.randomActivated);}
  get canSwitchMask(){return this.seated&&this.camera&&(this.setting.canSwitchPowerSaving||(this.randomActivated&&this.config.shouldShowVideoMask));}
  private randomStart = 0;
  private randomEnd = 0;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private blockedVideo = new Set<number>();
  private blockedAudio = new Set<number>();
  private lastOrder = false;
  private volumeTimer?: ReturnType<typeof setInterval>;
  private playbackVolumes=new WeakMap<IRemoteAudioTrack,number>();
  private resumeAudio=()=>{
    for(const user of this.client?.remoteUsers??[])if(this.remoteMicrophone&&!this.blockedAudio.has(Number(user.uid))&&user.audioTrack&&!user.audioTrack.isPlaying){
      try{user.audioTrack.play();}catch(error){this.diagnose('playback-resume-failed',error);}
    }
  };
  private resumeMedia=()=>{if(document.visibilityState!=='hidden'){this.inspectMicrophone();this.resumeAudio();}};
  constructor(readonly data: ProtocolRoomData, readonly uid: number, private http: HttpClient,
    private global: GlobalConfigStore, private signal: AbortSignal, private notify: (message: string) => void,
    private matchID: number, private standupForMicrophone: () => Promise<unknown> = async()=>{}) {
    super();
    const r = data.record!;
    this.config = new VideoAntiCheatConfig(r.antiCheatType,r.antiCheatTimelimit,r.antiCheatVideoType,
      r.micSeatSwitch===1,r.micMiddleSwitch===1,r.videoSeatSwitch===1,r.videoMiddleSwitch===1,
      r.powerSaving===1,r.powerSavingSeatSwitch===1,r.powerSavingMiddleSwitch===1,r.antiCheatOrderType,r.videoVerifyType);
    this.remoteCamera = this.setting.enableCamera;
    if(typeof document!=='undefined'){
      document.addEventListener('pointerdown',this.resumeAudio);
      document.addEventListener('visibilitychange',this.resumeMedia);
    }
    signal.addEventListener('abort',()=>this.destroy(),{once:true});
  }
  get setting() { return this.config.getSeatedSetting(); }
  get seated() { return !!this.data.snapshot?.playersList.some(p=>p.userRid===this.uid&&p.seatId>0&&p.seatId===this.data.snapshot?.myInfo?.seatId); }
  private get canJoin() { return this.config.isInVideoRoom&&!!this.data.record&&!!this.data.snapshot&&(this.seated||this.data.canManageRoom('viewVideo')); }
  private changed() { if(!this.disposed)this.emit(TableMedia.CHANGE); }
  private diagnose(event:string,error?:unknown) {
    // Codes and media state only: never log tokens, channel names or user IDs.
    try{console.warn('[MX RTC]',{event,code:(error as {code?:unknown;name?:unknown}|undefined)?.code??(error as {name?:unknown}|undefined)?.name,
      type:this.config.antiCheatType,joined:this.joined,seated:this.seated,microphone:this.microphone,
      visibility:typeof document==='undefined'?'unknown':document.visibilityState});}catch{}
  }
  private fail(error: unknown) { if(!this.disposed&&!this.signal.aborted){this.diagnose('error',error);this.notify(error instanceof Error?error.message:String(error));} }
  private run(task:()=>Promise<void>) { const result=this.queue.then(task);this.queue=result.catch(error=>this.fail(error));return result; }
  private loadSdk() { return import('agora-rtc-sdk-ng'); }
  private releaseAudio():void {
    this.unwatchAudio?.();this.unwatchAudio=undefined;
    const audio=this.audio;this.audio=undefined;this.audioInterrupted=false;
    audio?.stop();audio?.close();
  }
  private inspectMicrophone():void {
    if(this.permission?.state==='denied')this.microphoneUnavailable('permission-denied');
    else if(this.audio?.enabled&&!this.audioChanging&&this.audio.getMediaStreamTrack().readyState==='ended')
      this.microphoneUnavailable('track-ended');
  }
  private async watchMicrophonePermission(generation:number):Promise<void> {
    if(typeof navigator==='undefined'||!navigator.permissions?.query)return;
    try{
      const permission=await navigator.permissions.query({name:'microphone' as PermissionName});
      if(this.disposed||this.signal.aborted||generation!==this.generation||!this.seated)return;
      const changed=()=>{if(generation===this.generation)this.inspectMicrophone();};
      this.permission=permission;permission.addEventListener('change',changed);
      this.unwatchPermission=()=>{permission.removeEventListener('change',changed);this.permission=undefined;};
      changed();
    }catch{} // Older WebKit versions do not support querying microphone permission.
  }
  private microphoneUnavailable(reason:'permission-denied'|'track-ended'):void {
    if(this.disposed||this.signal.aborted||!this.seated||this.captureLost)return;
    this.diagnose(reason);this.captureLost=true;
    const generation=++this.generation;
    this.unwatchPermission?.();this.unwatchPermission=undefined;
    this.cancelRandom();this.randomActivated=false;
    this.microphone=false;this.camera=false;this.joined=false;this.speaking.clear();
    this.releaseAudio();this.video?.stop();this.video?.close();this.video=undefined;
    this.changed();
    this.notify(i18nMgr.Get(reason==='permission-denied'?'MX_MicrophonePermissionRevoked':'MX_MicrophoneCaptureEnded'));
    // Room membership belongs to the host. Only leave RTC; the server decides when the seat is released.
    void this.run(()=>this.leave()).catch(()=>{});
    void Promise.resolve().then(()=>{
      if(!this.disposed&&!this.signal.aborted&&generation===this.generation&&this.seated)return this.standupForMicrophone();
    }).catch(error=>{
      if(!this.disposed&&!this.signal.aborted&&generation===this.generation&&this.seated){
        this.diagnose('standup-failed',error);this.notify(i18nMgr.Get('MX_MicrophoneStandupFailed'));
      }
    });
  }
  private microphoneDenied(error:unknown,generation:number):boolean {
    const value=error as {code?:string;name?:string};
    if(!['PERMISSION_DENIED','NotAllowedError','PermissionDeniedError'].includes(value?.code??value?.name??''))return false;
    if(generation===this.generation)this.microphoneUnavailable('permission-denied');
    return true;
  }
  /** Muting only stops transmission; disabling also releases microphone capture on iOS. */
  private async setMicrophone(enabled:boolean,generation:number):Promise<void> {
    const client=this.client;
    const valid=()=>!this.disposed&&!this.captureLost&&generation===this.generation&&this.client===client&&this.seated;
    if(!client||!valid())return;
    if(this.audio){
      const audio=this.audio;
      this.audioChanging=true;
      try{if(audio.enabled!==enabled)await audio.setEnabled(enabled);}
      catch(error){
        if(this.audio===audio){this.releaseAudio();this.microphone=false;this.changed();}else audio.close();
        if(this.microphoneDenied(error,generation)){void client.unpublish(audio).catch(()=>{});return;}
        await client.unpublish(audio).catch(()=>{});
        throw error;
      }finally{this.audioChanging=false;}
      if(!valid()){audio.close();return;}
      const native=audio.getMediaStreamTrack();
      this.audioInterrupted=native.muted||native.readyState!=='live';
      if(enabled)this.inspectMicrophone();
      return;
    }
    // Listening and joining with the microphone off must not acquire a capture track.
    if(!enabled)return;
    const {default:AgoraRTC}=await this.loadSdk();
    if(!valid())return;
    let audio:ILocalAudioTrack;
    try{audio=await AgoraRTC.createMicrophoneAudioTrack({encoderConfig:AgoraConfig.audioEncoder});}
    catch(error){if(this.microphoneDenied(error,generation))return;throw error;}
    if(!valid()){audio.close();return;}
    this.audio=audio;this.audioInterrupted=false;
    const refresh=()=>{
      if(valid()&&this.audio===audio){
        const native=audio.getMediaStreamTrack();
        this.audioInterrupted=native.muted||native.readyState!=='live';this.inspectMicrophone();this.changed();
      }
    };
    let native:MediaStreamTrack;
    const ended=()=>{if(valid()&&this.audio===audio&&audio.enabled&&!this.audioChanging)this.microphoneUnavailable('track-ended');};
    const interrupted=()=>{if(valid()){this.diagnose('track-muted');refresh();}};
    const resumed=()=>{if(valid()){this.diagnose('track-unmuted');refresh();}};
    const unwatch=()=>{
      native?.removeEventListener('mute',interrupted);native?.removeEventListener('unmute',resumed);native?.removeEventListener('ended',ended);
    };
    const watch=()=>{
      unwatch();
      if(!valid()||this.audio!==audio)return;
      native=audio.getMediaStreamTrack();
      native.addEventListener('mute',interrupted);native.addEventListener('unmute',resumed);native.addEventListener('ended',ended);refresh();
    };
    audio.on('track-ended',ended);audio.on('track-updated',watch);
    this.unwatchAudio=()=>{unwatch();audio.off('track-ended',ended);audio.off('track-updated',watch);};watch();
    if(!valid())return;
    try{await client.publish(audio);}
    catch(error){if(this.audio===audio)this.releaseAudio();else audio.close();await client.unpublish(audio).catch(()=>{});throw error;}
    if(!valid()){audio.close();return;}
    refresh();
  }
  /** Permission check before Seated, as in CC. Never keep this temporary stream alive. */
  async prepareSeat():Promise<void> {
    if(!this.config.isInVideoRoom)return;
    if(!navigator.mediaDevices?.getUserMedia)throw new Error('当前浏览器不支持摄像头或麦克风，请使用 HTTPS 或本机地址');
    const stream=await navigator.mediaDevices.getUserMedia({video:this.setting.enableCamera,audio:true});
    stream.getTracks().forEach(track=>track.stop());
    this.signal.throwIfAborted();
  }
  private async token(channel:string):Promise<string> {
    const result=await this.http.request<string|{data?:string}>('/api/misc/agora/token',{channel_name:channel,role:1,uid:this.uid},{signal:this.signal});
    const token=typeof result==='string'?result:result?.data;
    if(!token)throw new Error('获取音视频令牌失败');
    return token;
  }
  sync():void {
    if(this.disposed)return;
    const identity=this.canJoin?`${this.data.record!.rid}:${this.matchID}:${this.seated?this.data.snapshot!.myInfo!.seatId:'observer'}`:'';
    if(identity!==this.identity){
      this.identity=identity;const generation=++this.generation;
      this.unwatchPermission?.();this.unwatchPermission=undefined;this.captureLost=false;
      this.video?.stop();this.video?.close();this.releaseAudio();
      this.cancelRandom();this.randomActivated=false;this.camera=false;this.microphone=false;this.joined=false;this.changed();
      if(identity&&this.seated)void this.watchMicrophonePermission(generation);
      void this.run(async()=>{await this.leave();if(identity&&generation===this.generation&&!this.disposed)await this.join(generation);}).catch(()=>{});
    }
    const ids=new Set(this.data.snapshot?.playersList.map(p=>p.userRid));
    for(const id of this.blockedVideo)if(!ids.has(id))this.blockedVideo.delete(id);
    for(const id of this.blockedAudio)if(!ids.has(id))this.blockedAudio.delete(id);
    for(const id of this.audioRelease.keys())if(!ids.has(id))this.cancelAudioRelease(id);
    for(const user of this.client?.remoteUsers??[])if(!ids.has(Number(user.uid))){
      user.videoTrack?.stop();user.audioTrack?.stop();
      if(user.videoTrack)void this.client?.unsubscribe(user,'video').catch(()=>{});
      if(user.audioTrack)void this.client?.unsubscribe(user,'audio').catch(()=>{});
    }
    if(this.joined){
      const own=this.data.snapshot?.operatorList.some(op=>op.seatId===this.data.snapshot?.myInfo?.seatId&&!op.isInsurance&&!op.isAgreeSecondPc)??false;
      if(this.seated&&this.config.isOrderMode&&own!==this.lastOrder){this.lastOrder=own;void this.setLocal(own,own).catch(()=>{});}
      for(const user of this.client?.remoteUsers??[])if(ids.has(Number(user.uid)))void this.subscribe(user).catch(error=>this.fail(error));
    }
    this.changed();
  }
  private async join(generation:number):Promise<void> {
    this.busy=true;this.changed();
    const valid=()=>!this.disposed&&!this.captureLost&&generation===this.generation&&this.canJoin;
    try {
      const {default:AgoraRTC}=await this.loadSdk();
      if(!valid())return;
      AgoraRTC.setLogLevel(3);
      const client=this.client=AgoraRTC.createClient({mode:'rtc',codec:'vp8'});
      this.remoteCamera=this.setting.enableCamera&&!this.oneKeyPowerSaving;this.remoteMicrophone=!this.oneKeyMute;
      const channel=`rtc_d_1-${this.matchID}-${this.data.record!.rid}`;
      client.on('token-privilege-will-expire',()=>{void this.token(channel).then(token=>{if(valid())return client.renewToken(token);}).catch(error=>this.fail(error));});
      client.on('user-published',user=>{if(valid())void this.subscribe(user).then(()=>{if(valid())this.changed();}).catch(error=>this.fail(error));});
      client.on('user-unpublished',(user,kind)=>{if(kind==='video')user.videoTrack?.stop();else {this.cancelAudioRelease(Number(user.uid));user.audioTrack?.stop();}this.changed();});
      client.on('user-left',user=>{this.cancelAudioRelease(Number(user.uid));user.videoTrack?.stop();user.audioTrack?.stop();this.speaking.delete(Number(user.uid));this.changed();});
      client.on('connection-state-change',(state,previous,reason)=>{if(valid()){this.diagnose(`connection:${previous}->${state}`,{code:reason});this.changed();}});
      client.on('user-info-updated',()=>this.changed());
      client.on('stream-message',(uid,payload)=>{if(valid()&&payload instanceof Uint8Array)void this.handleStreamMessage(Number(uid),payload,client,generation);});

      const token=await this.token(channel);
      if(!valid()){await this.leave();return;}
      await client.join(AgoraConfig.appId,channel,token,this.uid);
      if(!valid()){await this.leave();return;}
      void this.reportVoiceLanguage();
      const setting=this.setting;
      // Privileged spectators receive media without acquiring or publishing local devices.
      if(this.seated){
        await this.setMicrophone(setting.openMicrophone,generation);
        if(!valid()){await this.leave();return;}
        if(setting.enableCamera)this.video=await AgoraRTC.createCameraVideoTrack({encoderConfig:{...AgoraConfig.encoder}});
        if(!valid()){await this.leave();return;}
        await this.video?.setMuted(!setting.openCamera);
        if(!valid()){await this.leave();return;}
        if(this.video)await client.publish(this.video);
        if(!valid()){await this.leave();return;}
        const mine=this.data.snapshot!.playersList.find(p=>p.userRid===this.uid)!;
        this.maskId=setting.openPowerSaving?this.config.getVisibleVideoMaskId(mine.videoMaskId||1):0;
        if(this.config.isOptionalVideoMaskMode&&mine.videoMaskId!==this.maskId)await this.saveMask(this.maskId);
        if(!valid()){await this.leave();return;}
      }
      this.joined=true;this.camera=this.seated&&setting.openCamera;this.microphone=this.seated&&setting.openMicrophone;
      this.remoteCamera=setting.enableCamera&&!this.oneKeyPowerSaving;this.remoteMicrophone=!this.oneKeyMute;
      for(const user of client.remoteUsers)this.applyRemoteAudio(user);
      this.volumeTimer=setInterval(()=>{
        this.inspectMicrophone();if(!valid())return;
        let uid=0,volume=0;
        for(const user of client.remoteUsers){
          if(!this.remoteMicrophone||this.blockedAudio.has(Number(user.uid))||!user.hasAudio)continue;
          const level=user.audioTrack?.getVolumeLevel()??0;if(level>volume){volume=level;uid=Number(user.uid);}
        }
        if(this.microphoneActive){const level=this.audio!.getVolumeLevel();if(level>volume){volume=level;uid=this.uid;}}
        if(volume<0.6)uid=0;
        const interrupted=!!this.audio&&(this.audio.getMediaStreamTrack().muted||this.audio.getMediaStreamTrack().readyState!=='live');
        if(interrupted!==this.audioInterrupted){this.audioInterrupted=interrupted;this.changed();}
        const previous=this.speaking.values().next().value??0;
        if(previous!==uid){this.speaking=new Set(uid?[uid]:[]);this.changed();}
      },300);
      this.config.start();this.lastOrder=false;this.sync();
    } catch(error){await this.leave();if(valid())throw error;}
    finally{this.busy=false;this.changed();}
  }
  private subscribing=new Map<string,Promise<void>>();
  private audioRelease=new Map<number,ReturnType<typeof setTimeout>>();
  private listening(uid:number):boolean {return this.remoteMicrophone&&!this.blockedAudio.has(uid);}
  private cancelAudioRelease(uid:number):void {
    clearTimeout(this.audioRelease.get(uid));
    this.audioRelease.delete(uid);
  }
  /** Silence immediately, but keep the subscription briefly for quick toggles. */
  private scheduleAudioRelease(user:IAgoraRTCRemoteUser):void {
    const uid=Number(user.uid),client=this.client,generation=this.generation;
    if(!client||this.audioRelease.has(uid))return;
    const timer=setTimeout(()=>{
      void this.run(async()=>{
        if(this.audioRelease.get(uid)!==timer)return;
        this.audioRelease.delete(uid);
        if(this.disposed||client!==this.client||generation!==this.generation||this.listening(uid)||
           !client.remoteUsers.includes(user)||!user.audioTrack)return;
        await client.unsubscribe(user,'audio');
        if(client===this.client&&generation===this.generation)this.changed();
      }).catch(()=>{});
    },10000);
    this.audioRelease.set(uid,timer);
  }
  private subscribe(user:IAgoraRTCRemoteUser):Promise<void> {
    const uid=Number(user.uid),client=this.client,generation=this.generation;
    if(!client||!this.canJoin||!this.data.snapshot?.playersList.some(p=>p.userRid===uid))return Promise.resolve();
    const key=`${generation}:${uid}`;
    const existing=this.subscribing.get(key);if(existing)return existing;
    const valid=()=>!this.disposed&&this.canJoin&&this.client===client&&generation===this.generation&&this.data.snapshot?.playersList.some(p=>p.userRid===uid);
    const task=(async()=>{
      const video=user.videoTrack,audio=user.audioTrack;
      if(user.hasVideo&&this.remoteCamera&&!this.blockedVideo.has(uid)&&!user.videoTrack)await client.subscribe(user,'video');
      if(!valid()){user.videoTrack?.stop();return;}
      if((!this.remoteCamera||this.blockedVideo.has(uid))&&user.videoTrack){
        user.videoTrack.stop();await client.unsubscribe(user,'video').catch(()=>{});
        if(!valid())return;
      }
      if(user.hasAudio&&this.listening(uid)&&!user.audioTrack)await client.subscribe(user,'audio');
      if(!valid()){user.audioTrack?.stop();return;}
      this.applyRemoteAudio(user);
      if(video!==user.videoTrack||audio!==user.audioTrack)this.changed();
    })().finally(()=>this.subscribing.delete(key));
    this.subscribing.set(key,task);return task;
  }
  /** Apply listening choices immediately, even while a subscription or local capture is pending. */
  private applyRemoteAudio(user:IAgoraRTCRemoteUser):void {
    const uid=Number(user.uid),allowed=this.listening(uid);
    if(allowed)this.cancelAudioRelease(uid);
    const track=user.audioTrack;
    if(!track)return;
    const volume=allowed?100:0;
    if(this.playbackVolumes.get(track)!==volume){track.setVolume(volume);this.playbackVolumes.set(track,volume);}
    if(!allowed){if(track.isPlaying)track.stop();this.speaking.delete(uid);this.scheduleAudioRelease(user);}
    else if(!track.isPlaying)track.play();
  }
  videoTrack(uid:number):VideoTrack|undefined {
    if(!this.joined||this.oneKeyPowerSaving||!this.data.snapshot?.playersList.some(p=>p.userRid===uid))return;
    return uid===this.uid?(this.camera?this.video:undefined):(this.remoteCamera&&!this.blockedVideo.has(uid)?this.client?.remoteUsers.find(u=>Number(u.uid)===uid&&u.hasVideo)?.videoTrack:undefined);
  }
  visibleMask(uid:number):number {
    if(!this.videoTrack(uid))return 0;
    if(uid===this.uid)return this.maskId;
    return this.config.shouldShowVideoMask?this.config.getVisibleVideoMaskId(this.data.snapshot?.playersList.find(p=>p.userRid===uid)?.videoMaskId??0):0;
  }
  audioEnabled(uid:number):boolean {
    return uid===this.uid?this.microphoneActive:!!(this.remoteMicrophone&&!this.blockedAudio.has(uid)&&this.client?.remoteUsers.find(u=>Number(u.uid)===uid)?.hasAudio);
  }
  private async setLocal(camera:boolean,microphone:boolean):Promise<void> {
    const generation=this.generation;
    return this.run(async()=>{
      if(!this.joined||!this.seated||this.captureLost||generation!==this.generation)return;
      await this.video?.setMuted(!camera);await this.setMicrophone(microphone,generation);
      if(this.disposed||generation!==this.generation)return;
      this.camera=camera;this.microphone=microphone;this.changed();
    });
  }
  async toggle(action:'camera'|'voice'|'effect'):Promise<void> {
    if(!this.joined||this.busy)return;
    const left=Math.ceil((this.randomEnd-Date.now())/1000);
    if(action!=='effect'&&this.randomStart>0&&Date.now()>=this.randomStart&&left>0){this.notify(i18nMgr.Get('UIVideoModelverifyRandom01').replace('{0}',String(left)));return;}
    if(action==='camera'&&this.canOpCamera)await this.setLocal(!this.camera,this.microphone);
    if(action==='voice'&&this.canOpMicrophone)await this.setLocal(this.camera,!this.microphone);
    if(action==='effect'&&this.canSwitchMask){
      const next=this.maskId>=4?(this.setting.canDisablePowerSaving?0:1):this.maskId+1;
      await this.saveMask(next);
    }
  }
  private async saveMask(mask:number):Promise<void> {
    await this.http.request('/api/user/set_video_mask',{video_mask_id:mask},{signal:this.signal});
    if(!this.seated||this.disposed)return;
    this.maskId=mask;
    const mine=this.data.snapshot?.playersList.find(p=>p.userRid===this.uid);if(mine)mine.videoMaskId=mask;
    this.changed();
  }
  remoteState(kind:'video'|'audio',uid:number) {
    const blocked=(kind==='video'?this.blockedVideo:this.blockedAudio).has(uid);
    const user=this.client?.remoteUsers.find(u=>Number(u.uid)===uid);
    return {blocked,available:this.joined&&(blocked||!!(kind==='video'?user?.hasVideo:user?.hasAudio))};
  }
  async setOneKeyMute(muted:boolean):Promise<void> {
    return this.setRemoteEnabled('audio', !muted);
  }
  async setOneKeyPowerSaving(enabled:boolean):Promise<void> {
    return this.setRemoteEnabled('video', !enabled);
  }
  async toggleRemote(kind:'video'|'audio',uid?:number):Promise<void> {
    if(!this.joined)return;
    if(uid === undefined) return this.setRemoteEnabled(kind, !(kind==='video'?this.remoteCamera:this.remoteMicrophone));
    const set=kind==='video'?this.blockedVideo:this.blockedAudio;
    if(set.has(uid))set.delete(uid);else set.add(uid);
    await this.applyRemote(kind, uid);
  }
  async setRemoteEnabled(kind:'video'|'audio', enabled:boolean):Promise<void> {
    if (kind==='video') {
      this.oneKeyPowerSaving = !enabled;
      enabled = enabled && this.setting.enableCamera;
    } else this.oneKeyMute = !enabled;
    if ((kind==='video'?this.remoteCamera:this.remoteMicrophone) === enabled) return;
    if (kind==='video') this.remoteCamera=enabled; else this.remoteMicrophone=enabled;
    if (this.joined) await this.applyRemote(kind);
  }
  private async applyRemote(kind:'video'|'audio',uid?:number):Promise<void> {
    // Do not wait for the shared async queue or an in-flight subscribe to silence playback.
    if(kind==='audio')for(const user of this.client?.remoteUsers??[]){
      if(!uid||Number(user.uid)===uid)this.applyRemoteAudio(user);
    }
    this.changed();
    const client=this.client,generation=this.generation;
    await this.run(async()=>{
      if(!client||this.client!==client||generation!==this.generation)return;
      for(const user of client.remoteUsers){
        if(uid&&Number(user.uid)!==uid)continue;
        // A publication can already be subscribing when the player disables video.
        if (kind === 'video') await this.subscribing.get(`${generation}:${user.uid}`);
        if(this.client!==client||generation!==this.generation)return;
        if(kind==='video'&&(!this.remoteCamera||this.blockedVideo.has(Number(user.uid)))){
          user.videoTrack?.stop();if(user.videoTrack)await client.unsubscribe(user,'video');
        } else await this.subscribe(user);
        if(this.client!==client||generation!==this.generation)return;
      }
      this.changed();
    });
  }
  /** CC 902 random verification; 1132 remains the old empty ForceVideo message. */
  randomVerify():void {
    if(this.captureLost||this.config.mode!==VideoModel.RANDOM||!this.seated||this.randomStart)return;
    let raw=this.global.get<unknown>(this.matchID?'anti_cheat_video_config_mtt':'anti_cheat_video_config')??this.global.get('anti_cheat_video_config');
    if(typeof raw==='string'){try{raw=JSON.parse(raw);}catch{raw={};}}
    const value=(raw??{}) as {random_countdown?:number;time_limit?:number};
    const countdown=Number(value.random_countdown)||5,duration=Number(value.time_limit)||30;
    this.randomStart=Date.now()+countdown*1000;this.randomEnd=this.randomStart+duration*1000;
    this.notify(i18nMgr.Get('UIVideoModelverifyRandomCountDown').replace('{0}',String(countdown)));
    this.timers.push(setTimeout(()=>{if(!this.seated||this.disposed)return;this.randomActivated=true;void this.setLocal(true,true).catch(()=>{});this.notify(i18nMgr.Get('UIVideoModelverifyRandom01').replace('{0}',String(duration)));},countdown*1000));
    this.timers.push(setTimeout(()=>this.cancelRandom(),(countdown+duration)*1000));
  }
  private cancelRandom(){this.timers.forEach(clearTimeout);this.timers=[];this.randomStart=0;this.randomEnd=0;}
  private reportVoiceLanguage():Promise<void> {
    const lang=i18nMgr.getCurrentLocale()||i18nMgr.language;
    return this.http.request('/api/user/send_info',{
      client_language:lang,
      room_id:this.data.record?.rid??0,
      match_id:this.matchID,
    },{signal:this.signal}).then(()=>undefined,()=>undefined);
  }
  toggleSubtitle():void {
    this.subtitleEnabled=!this.subtitleEnabled;
    if(!this.disposed)this.emit(TableMedia.SUBTITLE);
  }
  private async handleStreamMessage(senderUid:number,payload:Uint8Array,client:IAgoraRTCClient,generation:number):Promise<void> {
    // Ignore botmgr's zh-CN-only transcription bot (4293888803); only consume throommgr's translation bot (4293888813).
    if(senderUid===4293888803)return;
    const entry=await parseAgoraVoiceSubtitle(payload,this.uid,i18nMgr.language).catch(()=>null);
    if(!entry||this.disposed||this.client!==client||generation!==this.generation)return;
    this.voiceTranslationActive=true;
    // Merge original text with translated text when Agora sends transcribe & translate as separate packets.
    const existingIdx=this.subtitleHistory.findIndex(item=>item.id===entry.id);
    let merged:VoiceSubtitleEntry=entry;
    if(existingIdx>=0){
      const prev=this.subtitleHistory[existingIdx]!;
      merged={
        ...prev,
        ...entry,
        text:entry.text||prev.text,
        originalText:entry.originalText||prev.originalText,
        sourceLang:entry.sourceLang||prev.sourceLang,
        isFinal:entry.isFinal||prev.isFinal,
      };
      this.subtitleHistory[existingIdx]=merged;
    } else if(entry.text||entry.originalText){
      this.subtitleHistory.push(merged);
      if(this.subtitleHistory.length>30)this.subtitleHistory.splice(0,this.subtitleHistory.length-30);
    }
    if(merged.text||merged.originalText){
      const next=this.activeSubtitles.filter(item=>item.speakerUid!==merged.speakerUid);
      next.unshift(merged);
      if(next.length>4)next.length=4;
      this.activeSubtitles=next;
      const prevTimer=this.subtitleFadeTimers.get(merged.speakerUid);
      if(prevTimer)clearTimeout(prevTimer);
      this.subtitleFadeTimers.set(merged.speakerUid,setTimeout(()=>{
        this.subtitleFadeTimers.delete(merged.speakerUid);
        this.activeSubtitles=this.activeSubtitles.filter(item=>item.speakerUid!==merged.speakerUid);
        if(!this.disposed)this.emit(TableMedia.SUBTITLE);
      },5500));
    }
    if(!this.disposed)this.emit(TableMedia.SUBTITLE);
  }
  private clearSubtitles():void {
    for(const timer of this.subtitleFadeTimers.values())clearTimeout(timer);
    this.subtitleFadeTimers.clear();
    this.activeSubtitles=[];this.subtitleHistory=[];this.voiceTranslationActive=false;
  }
  private async leave():Promise<void> {
    for(const uid of this.audioRelease.keys())this.cancelAudioRelease(uid);
    clearInterval(this.volumeTimer);this.volumeTimer=undefined;
    this.clearSubtitles();
    this.joined=false;this.camera=false;this.microphone=false;this.maskId=0;this.speaking.clear();this.blockedAudio.clear();this.blockedVideo.clear();
    this.video?.stop();this.video?.close();this.video=undefined;this.releaseAudio();
    const client=this.client;this.client=undefined;
    client?.remoteUsers.forEach(user=>{user.videoTrack?.stop();user.audioTrack?.stop();});
    client?.removeAllListeners();if(client)await client.leave();this.changed();
  }
  destroy():void {
    if(this.disposed)return;this.disposed=true;++this.generation;
    if(typeof document!=='undefined'){
      document.removeEventListener('pointerdown',this.resumeAudio);document.removeEventListener('visibilitychange',this.resumeMedia);
    }
    this.unwatchPermission?.();this.unwatchPermission=undefined;
    this.cancelRandom();this.video?.close();this.releaseAudio();void this.run(()=>this.leave()).catch(()=>{});this.clear();
  }
}
