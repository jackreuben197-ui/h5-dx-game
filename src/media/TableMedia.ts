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
type MediaKind = 'audio'|'video';
type RemoteTask = Promise<void> & {finish:()=>void};
const REMOTE_WAIT_MS=15_000;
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
  // Read existing SDK counters only. No extra subscription, device access, or RTC identifiers.
  diagnosticAudio(): number[] {
    const [, audio, video] = this.diagnosticTrackCounts;
    let delay = -1, frozen = -1;
    let discarded = -1;
    try {
      if (this.joined && audio && this.client) {
        for (const stats of Object.values(this.client.getRemoteAudioStats())) {
          if (Number.isFinite(stats.receiveDelay)) delay = Math.max(delay, Math.round(stats.receiveDelay));
          if (Number.isFinite(stats.totalFreezeTime)) frozen = Math.max(frozen, Math.round(stats.totalFreezeTime * 1000));
          if (Number.isFinite(stats.receivePacketsDiscarded)) discarded = Math.max(discarded, stats.receivePacketsDiscarded);
        }
      }
    } catch { /* SDK statistics may be unavailable during reconnect. */ }
    return [Number(this.joined), Number(this.microphoneActive), audio, video, this.subscribing.size,
      this.retries.size, this.audioRelease.size, discarded + 1, delay + 1, frozen + 1];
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
  private onAbort=()=>this.destroy();
  private resumeAudio=()=>{
    if(!this.joined||!this.canJoin)return;
    for(const user of this.client?.remoteUsers??[])if(this.audible(user)&&!user.audioTrack!.isPlaying){
      try{this.applyRemoteAudio(user);}catch(error){this.diagnose('playback-resume-failed',error);}
    }
  };
  private resumeMedia=()=>{
    if(!this.joined)return;
    if(document.visibilityState!=='hidden'){this.inspectMicrophone();this.resumeAudio();}
    this.changed();
  };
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
    signal.addEventListener('abort',this.onAbort,{once:true});
  }
  get setting() { return this.config.getSeatedSetting(); }
  get seated() { return !!this.data.snapshot?.playersList.some(p=>p.userRid===this.uid&&p.seatId>0&&p.seatId===this.data.snapshot?.myInfo?.seatId); }
  private get canJoin() { return this.config.isInVideoRoom&&!!this.data.record&&!!this.data.snapshot&&(this.seated||this.data.canManageRoom('viewVideo')); }
  private changed() {
    if(this.disposed)return;
    this.refreshVolumeTimer();
    this.emit(TableMedia.CHANGE);
  }
  private get hidden(){return typeof document!=='undefined'&&document.visibilityState==='hidden';}
  private audible(user:IAgoraRTCRemoteUser):boolean {
    // Callers already iterate the current client's remoteUsers. Avoid re-reading
    // the SDK user list and re-evaluating admin permissions for every level sample.
    const uid=Number(user.uid);
    return !!user.audioTrack&&user.hasAudio&&this.listening(uid)&&!this.departed.has(user)
      &&!this.remoteTasks.get(user)?.audio&&!!this.data.snapshot?.playersList.some(p=>p.userRid===uid);
  }
  private refreshVolumeTimer():void {
    if(this.hidden)this.speaking.clear();
    // Keep the native track-ended fallback even while speaker detection is suspended.
    const active=this.joined&&(this.audio?.enabled||(!this.hidden&&this.client?.remoteUsers.some(u=>this.audible(u))));
    if(!active){
      clearInterval(this.volumeTimer);this.volumeTimer=undefined;this.speaking.clear();
    }else if(this.volumeTimer===undefined)this.volumeTimer=setInterval(()=>this.pollVolume(),300);
  }
  private pollVolume():void {
    this.inspectMicrophone();
    if(!this.joined||this.hidden||!this.client)return;
    let uid=0,volume=0;
    if(this.remoteMicrophone)for(const user of this.client.remoteUsers){
      if(!this.audible(user))continue;
      const level=user.audioTrack!.getVolumeLevel();if(level>volume){volume=level;uid=Number(user.uid);}
    }
    if(this.microphoneActive){const level=this.audio!.getVolumeLevel();if(level>volume){volume=level;uid=this.uid;}}
    if(volume<0.6)uid=0;
    const interrupted=!!this.audio&&(this.audio.getMediaStreamTrack().muted||this.audio.getMediaStreamTrack().readyState!=='live');
    const previous=this.speaking.values().next().value??0;
    if(previous===uid&&interrupted===this.audioInterrupted)return;
    this.audioInterrupted=interrupted;
    this.speaking.clear();if(uid)this.speaking.add(uid);
    this.changed();
  }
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
      this.cancelRandom();this.randomActivated=false;
      // Revoking spectator access must silence tracks even if local work is blocked.
      const leaving=this.leave().catch(error=>this.diagnose('leave-failed',error));
      this.changed();
      if(identity&&this.seated)void this.watchMicrophonePermission(generation);
      void this.run(async()=>{
        await leaving;
        if(identity&&generation===this.generation&&!this.disposed)await this.join(generation);
      }).catch(()=>{});
    }
    if(!this.joined)return;
    if(this.config.isOrderMode&&this.seated){
      const own=this.data.snapshot!.operatorList.some(op=>op.seatId===this.data.snapshot!.myInfo?.seatId&&!op.isInsurance&&!op.isAgreeSecondPc);
      if(own!==this.lastOrder){this.lastOrder=own;void this.setLocal(own,own).catch(()=>{});}
    }
    this.syncRoster();
  }
  // Snapshots may mutate in place. Keep only the fields relevant to remote media.
  private roster?:{userRid:number;seatId:number;videoMaskId?:number}[];
  private syncRoster(force=false):void {
    const players=this.data.snapshot?.playersList;
    if(!this.joined||!players||!this.client)return;
    const previous=this.roster;
    if(!force&&previous?.length===players.length&&players.every((p,i)=>{
      const old=previous[i]!;
      return p.userRid===old.userRid&&p.seatId===old.seatId&&p.videoMaskId===old.videoMaskId;
    }))return;
    this.roster=players.map(({userRid,seatId,videoMaskId})=>({userRid,seatId,videoMaskId}));
    const ids=new Set(players.map(p=>p.userRid));
    for(const id of this.blockedVideo)if(!ids.has(id))this.blockedVideo.delete(id);
    for(const id of this.blockedAudio)if(!ids.has(id))this.blockedAudio.delete(id);
    for(const id of this.audioRelease.keys())if(!ids.has(id))this.cancelAudioRelease(id);
    for(const user of this.client.remoteUsers){
      if(!ids.has(Number(user.uid)))this.speaking.delete(Number(user.uid));
      void this.subscribe(user);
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
      const current=()=>valid()&&this.client===client;
      client.on('token-privilege-will-expire',()=>{if(current())void this.token(channel).then(token=>{if(current())return client.renewToken(token);}).catch(error=>{if(current())this.fail(error);});});
      client.on('user-published',user=>{
        if(!current()||!this.joined)return;
        this.departed.delete(user);
        this.syncTrack(user,'video');this.syncTrack(user,'audio');this.changed();
      });
      client.on('user-unpublished',(user,kind)=>{
        if(!current())return;
        if(kind==='video')user.videoTrack?.stop();
        else {this.cancelAudioRelease(Number(user.uid));this.speaking.delete(Number(user.uid));user.audioTrack?.stop();}
        this.changed();
      });
      client.on('user-left',user=>{
        if(!current())return;
        this.departed.add(user);
        this.cancelAudioRelease(Number(user.uid));user.videoTrack?.stop();user.audioTrack?.stop();
        const pending=this.remoteTasks.get(user);
        pending?.audio?.finish();pending?.video?.finish();this.remoteTasks.delete(user);
        this.cancelRetry(user);
        this.speaking.delete(Number(user.uid));this.changed();
      });
      client.on('connection-state-change',(state,previous,reason)=>{
        if(!current())return;
        this.diagnose(`connection:${previous}->${state}`,{code:reason});
        if(state==='CONNECTED'&&this.joined)this.syncRoster(true);else this.changed();
      });
      client.on('user-info-updated',()=>{if(current())this.changed();});
      client.on('stream-message',(uid,payload)=>{if(current()&&payload instanceof Uint8Array)void this.handleStreamMessage(Number(uid),payload,client,generation);});

      const token=await this.token(channel);
      if(!valid()){await this.leave();return;}
      await client.join(AgoraConfig.appId,channel,token,this.uid);
      if(!current()){await client.leave();return;}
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
      this.config.start();this.lastOrder=false;this.sync();
    } catch(error){await this.leave();if(valid())throw error;}
    finally{this.busy=false;this.changed();}
  }
  private departed=new WeakSet<IAgoraRTCRemoteUser>();
  // Only active waits are strongly held. A timed-out SDK call must not pin a departed peer.
  private subscribing=new Set<RemoteTask>();
  private remoteTasks=new WeakMap<IAgoraRTCRemoteUser,Partial<Record<MediaKind,RemoteTask>>>();
  private retries=new Map<IAgoraRTCRemoteUser,Partial<Record<MediaKind,ReturnType<typeof setTimeout>>>>();
  private cancelRetry(user:IAgoraRTCRemoteUser):void {
    const pending=this.retries.get(user);
    clearTimeout(pending?.audio);clearTimeout(pending?.video);this.retries.delete(user);
  }
  private retryRemote(user:IAgoraRTCRemoteUser,kind:MediaKind):void {
    const pending=this.retries.get(user)??{};
    if(pending[kind]!==undefined)return;
    pending[kind]=setTimeout(()=>{
      if(this.retries.get(user)!==pending)return;
      delete pending[kind];
      if(pending.audio===undefined&&pending.video===undefined)this.retries.delete(user);
      if(this.client?.remoteUsers.includes(user))this.syncTrack(user,kind,!this.audioRelease.has(Number(user.uid)),false);
    },2000);
    this.retries.set(user,pending);
  }
  private currentPeer(user:IAgoraRTCRemoteUser):boolean {
    return !!(this.joined&&!this.disposed&&!this.departed.has(user)&&this.canJoin&&this.client?.remoteUsers.includes(user)
      &&this.data.snapshot?.playersList.some(p=>p.userRid===Number(user.uid)));
  }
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
      if(this.audioRelease.get(uid)!==timer)return;
      this.audioRelease.delete(uid);
      if(client===this.client&&generation===this.generation&&!this.listening(uid))void this.syncTrack(user,'audio',true);
    },10000);
    this.audioRelease.set(uid,timer);
  }
  private subscribe(user:IAgoraRTCRemoteUser):Promise<void>|undefined {
    const video=this.syncTrack(user,'video'),audio=this.syncTrack(user,'audio');
    if(!video||!audio)return video??audio;
    return Promise.all([video,audio]).then(()=>{});
  }
  /** Serialize per peer and media kind, independently of local anti-cheat capture. */
  private syncTrack(user:IAgoraRTCRemoteUser,kind:MediaKind,releaseMuted=false,allowRetry=true):Promise<void>|undefined {
    const client=this.client,generation=this.generation,uid=Number(user.uid);
    if(!client||!this.joined||this.disposed||this.departed.has(user))return;
    const tasks=this.remoteTasks.get(user)??{};
    const track=kind==='audio'?user.audioTrack:user.videoTrack;
    const present=this.currentPeer(user)&&(kind==='audio'?user.hasAudio:user.hasVideo);
    const wanted=present&&(kind==='audio'?this.listening(uid):this.remoteCamera&&!this.blockedVideo.has(uid));
    if(tasks[kind]){
      if(!wanted&&track?.isPlaying)track.stop();
      return tasks[kind];
    }
    if(track&&present&&kind==='audio'&&(wanted||!releaseMuted)){
      this.applyRemoteAudio(user);return;
    }
    if(!!track===!!wanted)return;
    if(!wanted)track?.stop();

    // Bound the caller's wait without starting overlapping SDK calls on timeout.
    let resolve!:()=>void;
    const wait=new Promise<void>(done=>{resolve=done;});
    const finish=()=>{
      clearTimeout(deadline);
      this.subscribing.delete(task);
      resolve();
    };
    const deadline=setTimeout(()=>{
      this.diagnose(wanted?'subscribe-timeout':'unsubscribe-timeout');
      finish();
    },REMOTE_WAIT_MS);
    const task=Object.assign(wait,{finish});
    tasks[kind]=task;
    this.remoteTasks.set(user,tasks);this.subscribing.add(task);
    const valid=()=>client===this.client&&generation===this.generation&&!this.disposed&&this.remoteTasks.get(user)===tasks;
    const execute=async()=>{
      try{
        if(wanted)await client.subscribe(user,kind);
        else await client.unsubscribe(user,kind);
        const result=kind==='audio'?user.audioTrack:user.videoTrack;
        if(!valid()){
          if(wanted&&!this.currentPeer(user))result?.stop();
          return;
        }
        delete tasks[kind];
        // Departure, mute or power saving may have overtaken the SDK call.
        if(!!result===!!wanted)await this.syncTrack(user,kind,true);
        if(valid())this.changed();
      }catch(error){
        if(!valid())return;
        if(allowRetry&&(!wanted||this.currentPeer(user)))this.retryRemote(user,kind);
        if(wanted&&this.currentPeer(user)&&allowRetry)this.fail(error);
        else this.diagnose(wanted?'remote-subscribe-failed':'remote-release-failed',error);
      }finally{
        if(tasks[kind]===task)delete tasks[kind];
        finish();
      }
    };
    void execute();
    return task;
  }
  /** Apply listening choices immediately, even while a subscription or local capture is pending. */
  private applyRemoteAudio(user:IAgoraRTCRemoteUser):void {
    if(!this.currentPeer(user)||!user.hasAudio){user.audioTrack?.stop();return;}
    const uid=Number(user.uid),allowed=this.listening(uid);
    if(allowed)this.cancelAudioRelease(uid);
    const track=user.audioTrack;
    if(!track)return;
    const volume=allowed?100:0;
    if(this.playbackVolumes.get(track)!==volume){track.setVolume(volume);this.playbackVolumes.set(track,volume);}
    if(!allowed){if(track.isPlaying)track.stop();this.speaking.delete(uid);this.scheduleAudioRelease(user);}
    else if(!track.isPlaying){
      try{track.play();}catch(error){this.diagnose('playback-failed',error);}
    }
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
    const tasks:Promise<void>[]=[];
    for(const user of this.client?.remoteUsers??[]){
      if(uid!==undefined&&Number(user.uid)!==uid)continue;
      const task=this.syncTrack(user,kind);
      if(task)tasks.push(task);
    }
    this.changed();
    await Promise.all(tasks);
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
    this.roster=undefined;
    for(const task of this.subscribing)task.finish();
    this.remoteTasks=new WeakMap();
    this.departed=new WeakSet();
    for(const user of this.retries.keys())this.cancelRetry(user);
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
    this.signal.removeEventListener('abort',this.onAbort);
    if(typeof document!=='undefined'){
      document.removeEventListener('pointerdown',this.resumeAudio);document.removeEventListener('visibilitychange',this.resumeMedia);
    }
    this.unwatchPermission?.();this.unwatchPermission=undefined;
    this.cancelRandom();
    // Release listeners, devices and tracks synchronously even if a local operation is stuck.
    this.queue=this.leave().catch(error=>this.diagnose('leave-failed',error));
    this.clear();
  }
}
