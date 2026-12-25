import { activeProbe } from '../../../../core/CrashProbe.js';
import type { EmojiSpineRenderer, EmojiAnchor } from './EmojiSpineRenderer.js';
import { PropSequence } from './PropSequence.js';
import type { TableSound } from '../../audio/TableSound.js';
import type { ThrowPropBroadcastData } from '../../../../data/TexasGameRoomDataEmoji.js';
import type { SpineClipConfig } from './EmojiSpineAssets.js';

import { THROW_PROP_EFFECTS } from './ThrowPropConfig.js';
import { SkinPropPlayer } from './SkinPropPlayer.js';
import type { TableEffectArt } from '../../../../ui/TableEffectArt.js';
type Place = 'sender' | 'receiver' | 'screen';

type Role = 'sender' | 'receiver' | 'bystander';
interface Step {
  name: string;
  where: Place;
  delay?: number;
  duration?: number;
  moveTo?: Place;
  moveMs?: number;
}

// Chains run in parallel. Within a chain, wait for the preceding clip to finish.
// Use this same plan for preloading and playback so unused views are never loaded.
function plan(type: number, role: Role): Step[][] {
  const parallel = (...steps: Step[]) => steps.map(step => [step]);
  if ((type >= 600 && type <= 603) || type === 605) {
    return parallel({name: 'hit', where: 'receiver', delay: 500, duration: type === 605 ? 3000 : undefined});
  }
  switch (type) {
    case 604:
      return role === 'bystander'
        ? parallel({name: 'seat', where: 'sender'}, {name: 'seat', where: 'receiver'})
        : parallel({name: 'screen', where: 'screen'}, {name: 'seatScreen', where: 'sender'}, {name: 'seatScreen', where: 'receiver'});
    case 606:
      return parallel({name: 'sender', where: 'sender'}, {name: 'receiver', where: 'receiver'});
    case 607:
      return parallel({name: 'hand', where: 'sender', moveTo: 'receiver', moveMs: 500}, {name: 'receiver', where: 'receiver', delay: 450});
    case 608:
      return [[
        role === 'sender' ? {name: 'senderScreen', where: 'screen'} : {name: 'receiverPunch', where: 'sender'},
        role === 'receiver' ? {name: 'receiverScreen', where: 'screen'} : {name: 'senderHit', where: 'receiver'},
      ]];
    case 609:
      return parallel({name: 'receiver', where: 'receiver'});
    case 610:
      if (role === 'sender') return parallel({name: 'senderScreen', where: 'screen'}, {name: 'waveSender', where: 'screen'});
      if (role === 'receiver') return parallel({name: 'receiverScreen', where: 'screen'}, {name: 'waveReceiver', where: 'screen'});
      return parallel(
        {name: 'fishSwim', where: 'sender', duration: 2000, moveTo: 'receiver', moveMs: 2000},
        {name: 'fishExit', where: 'receiver', delay: 2000},
        {name: 'splash', where: 'receiver', delay: 2200},
        {name: 'waveOther', where: 'screen'},
      );
    case 611: {
      const prefix = role === 'bystander' ? 'other' : role;
      const steps: Step[] = [
        {name: prefix + 'Start', where: 'sender'},
        {name: prefix + 'Fly', where: 'sender', delay: 950, duration: 350, moveTo: 'receiver', moveMs: 333},
        {name: prefix + 'Hit', where: 'receiver', delay: 1300},
      ];
      if (role === 'bystander') steps.push({name: 'otherExit', where: 'receiver', delay: 2300});
      return parallel(...steps);
    }
    default: return [];
  }
}

/** Plays CC's exported skeletons on the table's existing transparent WebGL layer. */
export class ThrowPropSpinePlayer {
  private static readonly MAX_ACTIVE = 5;
  private static readonly MAX_WAITING = 6;
  // Allow a second burst to wait for a full fish/cheers animation.
  private static readonly MAX_WAIT_MS = 6000;
  // The longest authored sequence (boxing) is just under ten seconds.
  private static readonly TIMEOUT_MS = 25000;
  private skinPlayer?: SkinPropPlayer;
  private serial = 0;
  private jobs = new Map<PropSequence, ReturnType<typeof setTimeout>>();
  private queue: {data: ThrowPropBroadcastData; expires: number}[] = [];
  private nextPersonal: 'sender' | 'receiver' = 'sender';
  private sounds = new Set<() => void>();
  private dead = false;

  constructor(private renderer: EmojiSpineRenderer, private sound: TableSound,
    private anchor: (userRID: number) => EmojiAnchor | null, private screen: () => EmojiAnchor | null,
    private ownRID: number, private fail: (error: unknown) => void, private art?: TableEffectArt['throwProps']) {
    if (art) this.skinPlayer = new SkinPropPlayer(anchor);
  }

  private role(data: ThrowPropBroadcastData): Role {
    return data.userID === this.ownRID ? 'sender' : data.targetUserID === this.ownRID ? 'receiver' : 'bystander';
  }

  private evictionIndex(incoming: Role): number {
    const bystander = this.queue.findIndex(item => this.role(item.data) === 'bystander');
    if (bystander >= 0 || incoming === 'bystander') return bystander;
    // Protect a lone send from a burst of incoming throws, and vice versa.
    const senders = this.queue.filter(item => this.role(item.data) === 'sender').length;
    const receivers = this.queue.length - senders;
    const evict = senders === receivers ? incoming : senders > receivers ? 'sender' : 'receiver';
    return this.queue.findIndex(item => this.role(item.data) === evict);
  }

  private nextPlayable(): number {
    let personal = -1, bystander = -1;
    for (const [index, {data}] of this.queue.entries()) {
      if (!this.available(data)) continue;
      const role = this.role(data);
      if (role === this.nextPersonal) return index;
      if (role === 'bystander') {
        if (bystander < 0) bystander = index;
      } else if (personal < 0) personal = index;
    }
    return personal >= 0 ? personal : bystander;
  }

  play(data: ThrowPropBroadcastData): void {
    if (this.dead || document.hidden || (!this.art?.[data.type] && !THROW_PROP_EFFECTS[data.type])) return;
    const now = performance.now();
    this.expire(now);
    // Queue only metadata. Never acquire an atlas or start audio while waiting.
    if (this.queue.length >= ThrowPropSpinePlayer.MAX_WAITING) {
      const index = this.evictionIndex(this.role(data));
      if (index < 0) { activeProbe?.finish(undefined, data.type, this.role(data), 5); return; }
      const removed = this.queue.splice(index, 1)[0]!.data;
      activeProbe?.finish(undefined, removed.type, this.role(removed), 5);
    }
    this.queue.push({data, expires: now + ThrowPropSpinePlayer.MAX_WAIT_MS});
    this.drain();
    activeProbe?.queue(this.jobs.size, this.queue.length);
  }

  private expire(now: number): void {
    while (this.queue.length && this.queue[0]!.expires <= now) {
      const old = this.queue.shift()!.data;
      activeProbe?.finish(undefined, old.type, this.role(old), 6);
    }
  }

  private available(data: ThrowPropBroadcastData): boolean {
    // Custom skin effects previously shared a lane per seat.
    if (this.art?.[data.type]) {
      for (const {data: other} of this.jobs.keys()) {
        if (!this.art[other.type]) continue;
        if (other.userID === data.userID || other.userID === data.targetUserID ||
            other.targetUserID === data.userID || other.targetUserID === data.targetUserID) return false;
      }
    }
    return true;
  }

  private drain(): void {
    if (this.dead || document.hidden) return;
    this.expire(performance.now());
    while (this.jobs.size < ThrowPropSpinePlayer.MAX_ACTIVE && this.queue.length) {
      const index = this.nextPlayable();
      if (index < 0) return;
      const {data} = this.queue.splice(index, 1)[0]!;
      if (!this.anchor(data.userID) || !this.anchor(data.targetUserID)) {
        activeProbe?.finish(undefined, data.type, this.role(data), 5);
        continue;
      }
      const role = this.role(data);
      if (role !== 'bystander') this.nextPersonal = role === 'sender' ? 'receiver' : 'sender';
      const job = new PropSequence(data, this.renderer, this.sound, this.sounds);
      this.jobs.set(job, setTimeout(() => {
        this.finish(job, true, 3);
      }, ThrowPropSpinePlayer.TIMEOUT_MS));
      activeProbe?.start(job, data.type, this.jobs.size, this.queue.length);
      const art = this.art?.[data.type];
      const task = art && this.skinPlayer ? this.skinPlayer.present(job, art) : this.preloadAndPlay(data, job);
      void task.then(() => this.finish(job, false), error => {
        if (job.closed) return;
        this.finish(job, true, 4);
        this.fail(error);
      });
    }
  }

  private finish(job: PropSequence, cancel: boolean, status: 1 | 2 | 3 | 4 = cancel ? 2 : 1): void {
    if (!this.jobs.has(job)) return;
    clearTimeout(this.jobs.get(job));
    this.jobs.delete(job);
    job.close(cancel);
    activeProbe?.finish(job, job.data.type, this.role(job.data), status);
    this.drain();
    activeProbe?.queue(this.jobs.size, this.queue.length);
  }

  private async preloadAndPlay(data: ThrowPropBroadcastData, job: PropSequence): Promise<void> {
    const clips = THROW_PROP_EFFECTS[data.type];
    if (!clips || this.dead) return;
    const chains = plan(data.type, this.role(data));
    const configs = new Map<string, SpineClipConfig>();
    const unique = new Map<string, SpineClipConfig>();
    for (const {name} of chains.flat()) {
      const item = clips[name];
      if (!item) return;
      const config: SpineClipConfig = {
        propCode: 'throw', type: data.type, spine: `dynamic/prop/anim/${item.spine}`,
        animation: item.animation, sound: '', assetGroup: 'prop',
      };
      configs.set(name, config);
      unique.set(config.spine, config);
    }
    await job.preload(unique.values());
    if (job.closed || !this.anchor(data.userID) || !this.anchor(data.targetUserID)) return;
    const id = ++this.serial;
    const place = (where: Place) => where === 'screen' ? this.screen() : this.anchor(where === 'sender' ? data.userID : data.targetUserID);
    await Promise.all(chains.map(async chain => {
      for (const step of chain) {
        await job.delay(step.delay ?? 0);
        if (job.closed || !place(step.where)) return;
        const key = `prop-${id}-${step.name}-${step.where}`;
        const item = clips[step.name]!;
        const {where, moveTo, moveMs = 0} = step;
        let started = 0;
        const completed = await job.clip(key, configs.get(step.name)!, () => {
          const a = place(where), b = moveTo ? place(moveTo) : null;
          if (!a || (moveTo && !b)) return null;
          if (!started) started = performance.now();
          const progress = b && moveMs > 0 ? Math.min(1, (performance.now() - started) / moveMs) : 0;
          const eased = progress * progress * (3 - 2 * progress);
          return {x:a.x+(b ? (b.x-a.x)*eased : 0),y:a.y+(b ? (b.y-a.y)*eased : 0),scale:a.scale,opacity:item.opacity};
        }, item.sound, !!item.loop, step.duration);
        if (!completed) return;
      }
    }));
  }

  clear(): void {
    if (activeProbe) for (const {data} of this.queue) activeProbe.finish(undefined, data.type, this.role(data), 2);
    this.queue.length = 0;
    activeProbe?.queue(this.jobs.size, 0);
    this.nextPersonal = 'sender';
    for (const job of this.jobs.keys()) this.finish(job, true);
    this.sounds.forEach(stop => stop());
    this.sounds.clear();
  }

  destroy(): void {
    this.dead = true;
    this.clear();
  }
}
