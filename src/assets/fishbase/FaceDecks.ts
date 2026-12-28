import { tableDiagnostic } from '../../core/TableDiagnostics.js';
import { TexasGamePersonalSettings } from '../../data/TexasGamePersonalSettings.js';

const sources = [
  new URL('./cards/deck-0.png', import.meta.url).href,
  new URL('./cards/deck-1.png', import.meta.url).href,
] as const;
type Deck = 0 | 1;
const timeoutMs = 4000;
const retryMs = 400;

/** Optional skin artwork. Entry and reveal always have the standard preloaded faces. */
export class FaceDecks {
  private readonly started = new Set<Deck>();
  private readonly images = new Map<Deck, HTMLImageElement>();
  private readonly lifetime = new AbortController();
  private readonly off: (() => void)[];

  constructor(private readonly root: HTMLElement, settings: TexasGamePersonalSettings) {
    const selected = () => this.ensure(settings.tableCardType === 2 ? 1 : 0);
    this.off = [
      settings.on(TexasGamePersonalSettings.POKER_CARD_TYPE_CHANGE, selected),
      settings.on(TexasGamePersonalSettings.ACCOUNT_CHANGE, selected),
    ];
    selected();
  }

  ensure(deck: Deck): void {
    if (this.started.has(deck) || this.lifetime.signal.aborted) return;
    this.started.add(deck);
    void this.load(deck);
  }

  private async load(deck: Deck): Promise<void> {
    const start = performance.now();
    const signal = this.lifetime.signal;
    let failure = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      const request = new AbortController();
      const image = new Image();
      const cancel = () => {
        request.abort();
        image.removeAttribute('src');
      };
      signal.addEventListener('abort', cancel);
      const timer = setTimeout(cancel, timeoutMs);
      let url: string | undefined;
      try {
        const response = await fetch(sources[deck], {
          signal: request.signal, cache: attempt ? 'reload' : 'default',
        });
        if (!response.ok) throw new Error('Deck unavailable');
        // CSS uses the decoded local bytes, even for a no-store CDN response.
        const blob = await response.blob();
        if (request.signal.aborted) throw new Error('Deck cancelled');
        url = URL.createObjectURL(blob);
        image.src = url;
        await Promise.race([
          image.decode(),
          new Promise<never>((_, reject) => request.signal.addEventListener('abort', () => reject(), {once:true})),
        ]);
        if (request.signal.aborted) throw new Error('Deck cancelled');
        if (image.naturalWidth !== 1560 || image.naturalHeight !== 704) throw new Error('Invalid deck');
        // A face may already be on screen when a slow first request completes.
        // Report the temporary fallback once, without inspecting individual cards.
        if (!failure && this.root.querySelector(
          `.mx-seat-mine .mx-hole-cards .mx-card[data-sprite^="raw/cards${deck ? '1' : ''}/"]:not([data-card-value="0"])`,
        )) tableDiagnostic('dx.asset', 8, 4);
        this.images.set(deck, image);
        this.root.style.setProperty(`--fish-faces-${deck}`, `url("${url}")`);
        this.root.setAttribute(`data-faces-${deck}`, '');
        break;
      } catch {
        if (url) URL.revokeObjectURL(url);
        if (signal.aborted) return;
        failure = request.signal.aborted ? 1 : url ? 3 : 2;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
      }
      if (!attempt) {
        await new Promise(resolve => setTimeout(resolve, retryMs));
        if (signal.aborted) return;
      }
    }
    // H5 accepts two bounded integers and deduplicates dx.asset for 2s.
    // Report once: 6 = standard faces retained, 7 = recovered on retry.
    // Reason 1/2/3 = timeout / transfer / decode. dx.load 3 = total elapsed ms.
    if (failure) tableDiagnostic('dx.asset', this.images.has(deck) ? 7 : 6, failure);
    tableDiagnostic('dx.load', 3, Math.min(3600000, Math.round(performance.now() - start)));
  }

  destroy(): void {
    this.lifetime.abort();
    this.off.forEach(off => off());
    for (const [deck, image] of this.images) {
      this.root.removeAttribute(`data-faces-${deck}`);
      this.root.style.removeProperty(`--fish-faces-${deck}`);
      URL.revokeObjectURL(image.src);
    }
    this.images.clear();
  }
}
