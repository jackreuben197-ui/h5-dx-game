import type { EmojiSpineRenderer, EmojiAnchor } from './EmojiSpineRenderer.js';
import { EmojiSpineAssets } from './EmojiSpineAssets.js';
import type { TableSound } from '../../audio/TableSound.js';
import type { ThrowPropBroadcastData } from '../../../../data/TexasGameRoomDataEmoji.js';
import type { SpineClipConfig } from './EmojiSpineAssets.js';

import { type Clip, THROW_PROP_EFFECTS } from './ThrowPropConfig.js';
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
  private skinPlayer?: SkinPropPlayer;
  private serial = 0;
  private keys = new Set<string>();
  private delays = new Map<ReturnType<typeof setTimeout>, () => void>();
  private releases = new Set<() => void>();
  private sounds = new Set<() => void>();
  private dead = false;
  constructor(private renderer: EmojiSpineRenderer, private sound: TableSound,
    private anchor: (userRID: number) => EmojiAnchor | null, private screen: () => EmojiAnchor | null,
    private ownRID: number, private fail: (error: unknown) => void, art?: TableEffectArt['throwProps']) {
    if (art) this.skinPlayer = new SkinPropPlayer(renderer, sound, anchor, art, fail);
  }

  play(data: ThrowPropBroadcastData): void { if (!this.skinPlayer?.play(data)) void this.preloadAndPlay(data); }
  private async preloadAndPlay(data: ThrowPropBroadcastData): Promise<void> {
    const clips = THROW_PROP_EFFECTS[data.type];
    if (!clips || this.dead) return;
    const role = data.userID === this.ownRID ? 'sender' : data.targetUserID === this.ownRID ? 'receiver' : 'bystander';
    const chains = plan(data.type, role);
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
    const held = [...unique.values()].map(config => this.renderer.retainProp(config));
    const release = () => {
      if (this.releases.delete(release)) held.forEach(handle => handle.release());
    };
    this.releases.add(release);
    try {
      await Promise.all(held.map(handle => handle.ready));
      if (this.dead || !this.anchor(data.userID) || !this.anchor(data.targetUserID)) return;
      const id = ++this.serial;
      const place = (where: Place) => where === 'screen' ? this.screen() : this.anchor(where === 'sender' ? data.userID : data.targetUserID);
      await Promise.all(chains.map(async chain => {
        try {
          for (const step of chain) {
            await this.delay(step.delay ?? 0);
            if (this.dead || !place(step.where)) return;
            const key = `prop-${id}-${step.name}-${step.where}`;
            const config = configs.get(step.name)!;
            const item = clips[step.name]!;
            if (!await this.playStep(key, step, config, item, place)) return;
          }
        } catch (error) {
          // Other chains may still need the same atlas.
          if (!this.dead) this.fail(error);
        }
      }));
    } catch (error) {
      if (!this.dead) this.fail(error);
    } finally {
      release();
    }
  }

  private async playStep(key: string, step: Step, config: SpineClipConfig, item: Clip,
    place: (where: Place) => EmojiAnchor | null): Promise<boolean> {
    const {where, duration, moveTo, moveMs = 0} = step;
    let started = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let finish!: (finished: boolean) => void;
    const done = new Promise<boolean>(resolve => { finish = resolve; });
    this.keys.add(key);
    try {
      const played = await this.renderer.play(key, config, () => {
        const a = place(where), b = moveTo ? place(moveTo) : null;
        if (!a || (moveTo && !b)) return null;
        if (!started) started = performance.now();
        const progress = b && moveMs > 0 ? Math.min(1, (performance.now() - started) / moveMs) : 0;
        const eased = progress * progress * (3 - 2 * progress);
        return {x:a.x+(b ? (b.x-a.x)*eased : 0),y:a.y+(b ? (b.y-a.y)*eased : 0),scale:a.scale,opacity:item.opacity};
      }, !!item.loop, false, finish);
      if (!played || this.dead) return false;
      if (item.sound) this.sound.playExternalEffect(EmojiSpineAssets.url(`audio/prop/${item.sound}.ogg`), this.sounds, 'prop');
      if (item.loop || duration) timer = setTimeout(() => this.renderer.stop(key), duration ?? 3000);
      return await done;
    } catch (error) {
      this.renderer.stop(key);
      throw error;
    } finally {
      clearTimeout(timer);
      this.keys.delete(key);
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => {
      const timer = setTimeout(() => { this.delays.delete(timer); resolve(); }, ms);
      this.delays.set(timer, resolve);
    });
  }

  destroy(): void {
    this.skinPlayer?.destroy();
    this.dead = true;
    this.delays.forEach((resolve, timer) => { clearTimeout(timer); resolve(); });
    this.delays.clear();
    this.keys.forEach(key => this.renderer.stop(key)); this.keys.clear();
    this.releases.forEach(release => release());
    this.sounds.forEach(stop => stop()); this.sounds.clear();
  }
}
