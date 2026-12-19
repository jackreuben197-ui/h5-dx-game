import type { TableEffectArt } from '../../../ui/TableEffectArt.js';
import { tableDiagnostic } from '../../../core/TableDiagnostics.js';
import type { EmojiSpineRenderer } from './spine/EmojiSpineRenderer.js';

type Opening = keyof TableEffectArt['opening'];
export class OpeningSpineEffect {
  private renderer?: EmojiSpineRenderer;
  private loading?: Promise<EmojiSpineRenderer>;
  private active = new Map<Opening, object>();
  private images = new Map<Opening, () => void>();
  private dead = false;
  constructor(private layer: HTMLElement, private clips: TableEffectArt['opening'], private reduced = false) {}
  forKind(kind: Opening): OpeningSpineEffect | undefined {
    return !this.reduced || this.clips[kind].lightweight ? this : undefined;
  }
  private anchor() {
    const r = this.layer.getBoundingClientRect();
    const unit = Math.min(r.width / 1242, r.height / 2208);
    return {x: r.left + r.width / 2, y: r.top + r.height / 2 - 144 * unit, scale: unit, maxSize: 900 * unit};
  }
  private playImage(kind: Opening): void {
    const clip = this.clips[kind].lightweight;
    if (!clip) return;
    const image = this.layer.ownerDocument.createElement('img');
    image.alt = '';
    image.className = 'mx-opening-image';
    image.style.cssText = 'position:absolute;left:50%;height:auto;max-width:none;transform:translate(-50%,-50%);pointer-events:none';
    // Use the same screen-space anchor as Spine, including when the stage is scaled.
    const position = () => {
      const r = this.layer.getBoundingClientRect(), anchor = this.anchor();
      if (!r.width || !r.height) return;
      image.style.width = (100 * clip.width * anchor.scale / r.width) + '%';
      image.style.top = (100 * (anchor.y - r.top) / r.height) + '%';
    };
    const resize = new ResizeObserver(position);
    let timer: ReturnType<typeof setTimeout>;
    const dispose = () => {
      clearTimeout(timer);
      resize.disconnect();
      image.onload = image.onerror = null;
      // Clearing src after detaching can retain the image via a viewport listener.
      image.remove();
      this.images.delete(kind);
    };
    this.images.set(kind, dispose);
    image.onload = () => { timer = setTimeout(dispose, clip.duration); };
    image.onerror = () => { tableDiagnostic('dx.asset', 4, 2); dispose(); };
    position();
    resize.observe(this.layer);
    this.layer.append(image);
    image.src = clip.url;
  }
  play(kind: Opening): void {
    if (this.dead) return;
    this.stop(kind);
    if (this.reduced) return this.playImage(kind);
    const request = {};
    this.active.set(kind, request);
    this.loading ??= import('./spine/EmojiSpineRenderer.js').then(({EmojiSpineRenderer}) => {
      if (this.dead) throw new DOMException('Disposed', 'AbortError');
      return this.renderer = new EmojiSpineRenderer(this.layer, e => console.warn('[DX opening]', e));
    }).catch(error => { this.loading = undefined; throw error; });
    void this.loading.then(renderer => {
      if (this.dead || this.active.get(kind) !== request) return;
      return renderer.play(kind, this.clips[kind], () => this.anchor(), false, kind === 'critical');
    }).catch(error => {
      if (this.dead || this.active.get(kind) !== request) return;
      tableDiagnostic('dx.asset', 5, 2);
      console.warn('[DX opening]', kind, error);
      this.playImage(kind);
    });
  }
  stop(kind: Opening): void {
    this.active.delete(kind);
    this.images.get(kind)?.();
    this.renderer?.stop(kind);
  }
  destroy(): void {
    this.dead = true;
    this.active.clear();
    this.images.forEach(dispose => dispose());
    this.renderer?.destroy();
  }
}
