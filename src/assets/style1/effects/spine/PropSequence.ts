import type { ThrowPropBroadcastData } from '../../../../data/TexasGameRoomDataEmoji.js';
import type { TableSound } from '../../audio/TableSound.js';
import { EmojiSpineAssets, type SpineClipConfig } from './EmojiSpineAssets.js';
import type { EffectAnchor, EmojiSpineRenderer } from './EmojiSpineRenderer.js';

/** Own all clips and delayed steps for one broadcast, never other table effects. */
export class PropSequence {
  private timers = new Map<ReturnType<typeof setTimeout>, () => void>();
  private keys = new Set<string>();
  private handles: ReturnType<EmojiSpineRenderer['retainProp']>[] = [];
  private voices = new Set<() => void>();
  closed = false;

  constructor(readonly data: ThrowPropBroadcastData, private renderer: EmojiSpineRenderer,
    private sound: TableSound, private sounds: Set<() => void>) {}

  async preload(configs: Iterable<SpineClipConfig>): Promise<void> {
    for (const config of configs) this.handles.push(this.renderer.retainProp(config));
    await Promise.all(this.handles.map(handle => handle.ready));
  }

  delay(ms: number): Promise<void> {
    if (this.closed) return Promise.resolve();
    return new Promise(resolve => {
      const timer = setTimeout(() => { this.timers.delete(timer); resolve(); }, ms);
      this.timers.set(timer, resolve);
    });
  }

  async clip(key: string, config: SpineClipConfig, anchor: EffectAnchor,
    sound?: string, loop = false, duration?: number): Promise<boolean> {
    if (this.closed) return false;
    let finish!: (finished: boolean) => void;
    const done = new Promise<boolean>(resolve => { finish = resolve; });
    this.keys.add(key);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const played = await this.renderer.play(key, config, anchor, loop, false, finish);
      if (!played || this.closed) return false;
      if (sound) this.voices.add(this.sound.playExternalEffect(EmojiSpineAssets.url('audio/prop/' + sound + '.ogg'), this.sounds, 'prop'));
      if (loop || duration) timer = setTimeout(() => this.renderer.stop(key), duration ?? 3000);
      return await done;
    } catch (error) {
      this.renderer.stop(key);
      throw error;
    } finally {
      clearTimeout(timer);
      this.keys.delete(key);
    }
  }

  close(cancel: boolean): void {
    if (this.closed) return;
    this.closed = true;
    for (const [timer, resolve] of this.timers) { clearTimeout(timer); resolve(); }
    this.timers.clear();
    for (const key of this.keys) this.renderer.stop(key);
    this.keys.clear();
    for (const handle of this.handles) handle.release();
    this.handles.length = 0;
    // Audio may intentionally outlast its last visual frame.
    if (cancel) for (const stop of this.voices) stop();
    this.voices.clear();
  }
}
