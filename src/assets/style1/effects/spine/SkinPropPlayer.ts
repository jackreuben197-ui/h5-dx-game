import type { ThrowPropBroadcastData } from '../../../../data/TexasGameRoomDataEmoji.js';
import type { ThrowPropArt } from '../../../../ui/TableEffectArt.js';
import type { SpineClipConfig } from './EmojiSpineAssets.js';
import type { EmojiAnchor, EffectAnchor } from './EmojiSpineRenderer.js';
import type { PropSequence } from './PropSequence.js';

export class SkinPropPlayer {
  private serial = 0;
  constructor(private seat: (id: number) => EmojiAnchor | null) {}

  async present(job: PropSequence, art: ThrowPropArt): Promise<void> {
    const data = job.data;
    const prop = (config: SpineClipConfig) => ({...config, propCode: 'throw'});
    const clip = (config: SpineClipConfig, anchor: EffectAnchor, sound?: string) =>
      job.clip('skin-prop-' + ++this.serial, prop(config), anchor, sound);
    const target = () => this.seat(data.targetUserID);
    const atTarget = () => {
      const anchor = target();
      return anchor && {...anchor, scale: anchor.scale * .7};
    };
    if (art.mode === 'gun') {
      // Preload the shared atlas before starting the 700 ms impact delay on a cold cache.
      await job.preload([prop(art.sender)]);
      if (job.closed || !target() || !this.seat(data.userID)) return;
      await Promise.all([
        clip(art.sender, () => this.aim(data, false)),
        clip(art.trail, () => this.aim(data, true)),
        job.delay(700).then(() => clip(art.hit, target)),
      ]);
      return;
    }
    if (art.mode === 'fly') {
      const flight = art.intro ?? {...art.hit, setupSeconds: .5};
      const arrived = await clip(flight, (elapsed, duration) => {
        const a = this.seat(data.userID), b = target();
        if (!a || !b) return null;
        const t = Math.min(1, elapsed / Math.max(.3, Math.min(duration, 2)));
        const p = t < .5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2;
        return {x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, scale: a.scale * .7};
      });
      if (!arrived) return;
    } else if (art.intro && !await clip(art.intro, atTarget)) return;
    await clip(art.hit, atTarget, art.sound);
  }

  private aim(data: ThrowPropBroadcastData, trail: boolean): EmojiAnchor | null {
    const a = this.seat(data.userID), b = this.seat(data.targetUserID);
    if (!a || !b || !a.scale) return null;
    const dx = b.x - a.x, dy = b.y - a.y, distance = Math.hypot(dx, dy);
    const rotation = Math.atan2(-dx, -dy);
    if (!trail || !distance) return {...a, rotation};
    // Match the muzzle offset and the authored length of the Cocos Spine trail in design units.
    const scale = Math.max(.5, Math.min(1.8, (distance / a.scale - 86) / 740));
    const offset = (86 + 240 * scale) * a.scale / distance;
    return {x: a.x + dx * offset, y: a.y + dy * offset, rotation, scale: a.scale * scale};
  }
}
