import { MediaElementSegment } from '../media/MediaElementSegment.js';
import type { MediaRule } from './MediaRule.js';
import config from './TableSound/config.json';
import { AudioSpritePlayer } from './AudioSpritePlayer.js';
import { PropSoundCache } from './PropSoundCache.js';
import { tableDiagnostic } from '../../../core/TableDiagnostics.js';
import type { TableSnapshot } from '../../../core/types.js';
import type { TableUiConfig } from '../../../ui/TableUiConfig.js';
type SoundCue = Exclude<keyof typeof config.paths, 'bgm'> | keyof NonNullable<TableUiConfig['tableSounds']>;
const classicChipSounds: Partial<Record<SoundCue, 'chips' | 'allin'>> = {
  chips: 'chips', call: 'chips', raise: 'chips', smallBlind: 'chips', bigBlind: 'chips',
  collectPot: 'chips', allin: 'allin',
};
/** Native audio only. Sound stays outside protocol/data and never blocks entry. */
export class TableSound {
  readonly root = document.createElement('div');
  enabled = false;
  private clips=new AudioSpritePlayer();
  private readonly propSounds = new PropSoundCache();
  private previous?: TableSnapshot;
  private settlementSoundHandled = false;
  private bgm?: HTMLAudioElement;
  private bgmSegment?: MediaElementSegment;
  private effects = new Set<() => void>();
  private disposed = false;
  private urls?: typeof import('./assets.js');
  private generation = 0;
  get playbackGeneration(): number { return this.generation; }
  get activeCount(): number {
    return this.clips.activeCount + this.effects.size + Number(!!this.bgm && !this.bgm.paused);
  }
  get cachedCount(): number { return this.clips.cachedCount + this.propSounds.cachedCount; }
  get decodedBytes(): number { return this.clips.decodedBytes + this.propSounds.decodedBytes; }
  private turnTimer?:ReturnType<typeof setInterval>;
  private timerKey='';
  private lastRemaining=Infinity;
  private lastSliderTick = -Infinity;
  private visibility = () => { if (document.hidden) this.stop(); else if (this.enabled) void this.music(); };
  constructor(private readonly tableSounds?: TableUiConfig['tableSounds'], private readonly synchronized = false,
    private readonly useClassicChipSounds?: () => boolean) {
    this.root.hidden = true;
    document.addEventListener('visibilitychange', this.visibility);
  }
  async setEnabled(value: boolean): Promise<void> {
    this.enabled = value; this.generation++;
    if (!value) { this.stop(); return; }
    this.clips.unlock();
    if (this.useClassicChipSounds) {
      this.clips.preload(config.paths.chips);
      this.clips.preload(config.paths.allin);
    }
    if (this.synchronized) for (const url of new Set(Object.values(this.tableSounds ?? {}))) this.clips.preloadFile(url);
    for(const [key,rule] of Object.entries(config.media))if(key!=='bgm'&&rule.preload==='auto')this.clips.preload(config.paths[key as keyof typeof config.paths]);
    await this.music();
  }
  private async music(): Promise<void> {
    if (!config.media.bgm.enabled) return;
    const urls = this.urls ??= await import('./assets.js');
    if (this.disposed || !this.enabled || document.hidden) return;
    if (!this.bgm) {
      this.bgm = new Audio(urls.bgm); this.bgmSegment=new MediaElementSegment(this.bgm,config.media.bgm as MediaRule); this.bgm.dataset.kind = "bgm"; this.root.append(this.bgm);
    }
    try { await this.bgm.play(); } catch { /* A later user gesture can retry. */ }
  }
  private effect(key: SoundCue): void {
    if (key === 'otherWin' || key === 'myWin' || key === 'collectPot')
      tableDiagnostic('dx.sound', key === 'collectPot' ? 2 : 1, Number(this.enabled && !document.hidden));
    if (!this.enabled || document.hidden) return;
    if (key === 'sliderTick') {
      const url = this.tableSounds?.sliderTick;
      if (!url || this.disposed) return;
      // One 28 ms sample per audible step, even when a single move skips many steps.
      const now = performance.now();
      if (now - this.lastSliderTick < 30) return;
      this.lastSliderTick = now;
      this.clips.playReadyFile(url);
      return;
    }
    const classic = this.useClassicChipSounds?.() && classicChipSounds[key];
    if (classic) {
      this.clips.play(config.paths[classic], config.media[classic]);
      return;
    }
    const sounds: Readonly<Partial<Record<typeof key, string>>> = this.tableSounds ?? {};
    const url = sounds[key];
    if (url) { this.clips.playFile(url); return; }
    switch (key) {
      case 'boardDeal': key = 'deal'; break;
      case 'call': case 'raise': key = 'chips'; break;
      case 'smallBlind': case 'bigBlind': case 'myWin': case 'otherWin': case 'collectPot': return;
    }
    this.clips.play(config.paths[key],config.media[key]);
  }
  cue(key: keyof NonNullable<TableUiConfig['tableSounds']>): void {
    this.effect(key);
  }
  boardAccent(): void { if (this.enabled && !document.hidden) this.clips.accent(); }
  playPotCollection(): void { this.effect('collectPot'); }

  /** Room effects use the same mute/visibility lifecycle as table sound. */
  playExternalEffect(url: string, owner?: Set<() => void>, kind: 'emoji' | 'prop' = 'emoji'): () => void {
    if (this.disposed || !this.enabled || document.hidden) return () => {};
    let audio: HTMLAudioElement | undefined;
    let source: AudioBufferSourceNode | undefined;
    const disconnect = () => {
      if (!source) return;
      source.onended = null;
      source.disconnect();
      source = undefined;
    };
    const stop = () => {
      if (!this.effects.delete(stop)) return;
      owner?.delete(stop);
      source?.stop();
      disconnect();
      if (audio) {
        audio.onended = audio.onerror = null;
        audio.pause(); audio.removeAttribute('src'); audio.remove();
        audio = undefined;
      }
    };
    const active = () => this.effects.has(stop) && !this.disposed && this.enabled && !document.hidden;
    const native = () => {
      if (!active()) return stop();
      audio = new Audio(url);
      audio.onended = audio.onerror = stop;
      this.root.append(audio);
      void audio.play().catch(stop);
    };
    this.effects.add(stop);
    owner?.add(stop);
    const context = kind === 'prop' && this.clips.runningContext;
    if (!context) native();
    else void this.propSounds.get(context, url).then(buffer => {
      if (!active()) return stop();
      if (context.state !== 'running') return native();
      source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      source.onended = () => { disconnect(); stop(); };
      source.start();
    }).catch(() => {
      // Keep the media element path for browsers that cannot decode this Ogg file.
      disconnect();
      native();
    });
    return stop;
  }
  present(state: TableSnapshot): void {
    const old = this.previous; this.previous = state;
    const timer=state.actions.length?state.countdowns?.find(v=>v.seat===state.mySeat):undefined;
    const key=timer?`${state.roomID}:${state.handNum}:${timer.deadline}`:'';
    if(key!==this.timerKey){
      if(this.turnTimer)clearInterval(this.turnTimer);
      this.turnTimer=undefined;this.timerKey=key;this.lastRemaining=Infinity;
      if(timer){
        const tick=()=>{
          const left=Math.ceil(timer.deadline-Date.now()/1000);
          if(left<=0){if(this.turnTimer)clearInterval(this.turnTimer);this.turnTimer=undefined;return;}
          if(left<=Math.floor(timer.totalTime/3)&&this.lastRemaining>Math.floor(timer.totalTime/3))void this.effect('alert');
          if(left<=3&&this.lastRemaining>3)void this.effect('three');
          this.lastRemaining=left;
        };
        tick();this.turnTimer=setInterval(tick,250);
      }
    }
    const sameHand = old?.roomID === state.roomID && old.matchID === state.matchID && old.handNum === state.handNum;
    if (!sameHand) this.settlementSoundHandled = false;
    if (!this.settlementSoundHandled && state.players.some(player => player.settlement?.win)) {
      this.settlementSoundHandled = true;
      if (!this.synchronized && sameHand && state.presentation !== 'sync') {
        const iWon = this.tableSounds?.myWin && state.players.some(player => player.seat === state.mySeat && player.settlement?.win);
        this.effect(iWon ? 'myWin' : 'otherWin');
      }
    }
    if (!old || state.presentation === 'sync') return;
    if (!this.synchronized && state.presentation === 'deal' && old.handNum !== state.handNum) void this.effect('deal');
    const boardDealt = state.community.length > old.community.length;
    if (!this.synchronized && boardDealt) void this.effect('boardDeal');
    for (const p of state.players) {
      const before = old.players.find(v => v.seat === p.seat);
      if (!before || before.userRid !== p.userRid) continue;
      const action = p.action.split(' ', 1)[0];
      const repeatedBet = old.handNum === state.handNum && old.community.length === state.community.length
        && (action === '跟注' || action === '加注') && (p.roundBet ?? 0) > (before.roundBet ?? 0);
      if (before.action === p.action && !repeatedBet) continue;
      if (this.synchronized && action !== '过牌') continue;
      switch (action) {
        case '弃牌': this.effect('fold'); break;
        case '过牌': this.effect('check'); break;
        case '全下': this.effect('allin'); break;
        case '下注': this.effect('chips'); break;
        case '跟注': this.effect('call'); break;
        case '加注': this.effect('raise'); break;
        case '小盲': this.effect('smallBlind'); break;
        case '大盲': this.effect('bigBlind'); break;
      }
    }
    if (state.betting && state.betting.id !== old.betting?.id) void this.effect('turn');
  }
  private stop(): void {
    this.clips.stop();
    this.bgm?.pause();
    this.effects.forEach(stop => stop());
  }
  destroy(): void {
    if(this.turnTimer)clearInterval(this.turnTimer);
    this.disposed = true; this.generation++; this.stop();
    this.propSounds.destroy();
    this.clips.destroy();
    this.bgmSegment?.destroy();
    this.bgm?.removeAttribute('src'); this.root.remove(); this.previous = undefined;
    document.removeEventListener('visibilitychange', this.visibility);
  }
}
