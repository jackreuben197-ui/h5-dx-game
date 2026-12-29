import type { TableEffectArt } from '../../../ui/TableEffectArt.js';
import { tableDiagnostic } from '../../../core/TableDiagnostics.js';
import { SpecialTrace } from '../../../core/SpecialTrace.js';
import type { EmojiSpineRenderer } from './spine/EmojiSpineRenderer.js';

type Opening = keyof TableEffectArt['opening'];
export class OpeningSpineEffect {
  private renderer?: EmojiSpineRenderer;
  private loading?: Promise<EmojiSpineRenderer>;
  private active = new Map<Opening, SpecialTrace>();
  private images = new Map<Opening, () => void>();
  private dead = false;
  constructor(private layer: HTMLElement, private clips: TableEffectArt['opening'], private reduced = false,
    private squidCovered: () => boolean = () => false) {}
  // A hidden opening is consumed by SquidView. Never replay it on dismissal or resume.
  cancelObscuredSquid(): void {
    if (this.reduced && this.images.has('squid') && (this.layer.ownerDocument.hidden || this.squidCovered())) {
      this.stop('squid');
    }
  }
  forKind(kind: Opening): OpeningSpineEffect | undefined {
    return !this.reduced || this.clips[kind].lightweight ? this : undefined;
  }
  private anchor(r = this.layer.getBoundingClientRect()) {
    const unit = Math.min(r.width / 1242, r.height / 2208);
    return {x: r.left + r.width / 2, y: r.top + r.height / 2 - 144 * unit, scale: unit, maxSize: 900 * unit};
  }
  private playImage(kind: Opening): void {
    const clip = this.clips[kind].lightweight;
    if (!clip) return;
    const trace = new SpecialTrace(kind, 'image');
    const image = this.layer.ownerDocument.createElement('img');
    image.alt = '';
    image.className = 'mx-opening-image';
    image.style.cssText = 'position:absolute;left:50%;height:auto;max-width:none;transform:translate(-50%,-50%);pointer-events:none';
    // Use the same screen-space anchor as Spine, including when the stage is scaled.
    const position = () => {
      const r = this.layer.getBoundingClientRect(), anchor = this.anchor(r);
      if (!r.width || !r.height) return;
      image.style.width = (100 * clip.width * anchor.scale / r.width) + '%';
      image.style.top = (100 * (anchor.y - r.top) / r.height) + '%';
    };
    const resize = new ResizeObserver(position);
    let timer: ReturnType<typeof setTimeout>;
    const dispose = (reason: 'finished' | 'cancelled' | 'failed' = 'cancelled') => {
      if (this.images.get(kind) !== dispose) return;
      clearTimeout(timer);
      resize.disconnect();
      image.onload = image.onerror = null;
      // Clearing src after detaching can retain the image via a viewport listener.
      image.remove();
      this.images.delete(kind);
      trace.release(reason);
    };
    this.images.set(kind, dispose);
    image.onload = () => {
      if (this.images.get(kind) !== dispose || !image.onload) return;
      image.onload = null;
      clearTimeout(timer);
      trace.playing();
      timer = setTimeout(() => dispose('finished'), clip.duration);
    };
    const failed = () => {
      if (this.images.get(kind) !== dispose) return;
      dispose('failed');
      tableDiagnostic('dx.asset', 4, 2);
    };
    image.onerror = failed;
    // Also release the observer if the resource never fires load/error.
    timer = setTimeout(failed, 10000);
    position();
    resize.observe(this.layer);
    this.layer.append(image);
    image.src = clip.url;
  }
  play(kind: Opening): void {
    if (this.dead) return;
    if (this.reduced && kind === 'squid' &&
        (this.images.has(kind) || this.layer.ownerDocument.hidden || this.squidCovered())) return;
    this.stop(kind);
    if (this.reduced) return this.playImage(kind);
    const request = new SpecialTrace(kind, 'spine');
    this.active.set(kind, request);
    this.loading ??= import('./spine/EmojiSpineRenderer.js').then(({EmojiSpineRenderer}) => {
      if (this.dead) throw new DOMException('Disposed', 'AbortError');
      return this.renderer = new EmojiSpineRenderer(this.layer, e => console.warn('[DX opening]', e));
    }).catch(error => { this.loading = undefined; throw error; });
    void this.loading.then(async renderer => {
      if (this.dead || this.active.get(kind) !== request) return;
      const done = (finished: boolean) => {
        if (this.active.get(kind) !== request) return;
        this.active.delete(kind);
        request.release(finished ? 'finished' : 'cancelled');
      };
      const started = await renderer.play(kind, this.clips[kind], () => this.anchor(), false, kind === 'critical', done);
      if (this.active.get(kind) !== request) return;
      if (started) request.playing();
      else done(false);
    }).catch(error => {
      if (this.dead || this.active.get(kind) !== request) return;
      this.active.delete(kind);
      request.release('failed');
      tableDiagnostic('dx.asset', 5, 2);
      console.warn('[DX opening]', kind, error);
      this.playImage(kind);
    });
  }
  stop(kind: Opening): void {
    const trace = this.active.get(kind);
    this.active.delete(kind);
    this.images.get(kind)?.();
    this.renderer?.stop(kind);
    trace?.release();
  }
  destroy(): void {
    this.dead = true;
    this.stop('squid');
    this.stop('critical');
    this.renderer?.destroy();
  }
}
