import { tableDiagnostic } from '../../core/TableDiagnostics.js';
import { retainResourceFootprint } from '../../logic/ResourceFootprint.js';
import { TexasGamePersonalSettings } from '../../data/TexasGamePersonalSettings.js';

const sources = [
  new URL('./cards/deck-0.png', import.meta.url).href,
  new URL('./cards/deck-1.png', import.meta.url).href,
] as const;
type Deck = 0 | 1;
const timeoutMs = 4000;
const retryMs = 400;

/** Room-scoped skin and reserve artwork. Neither is needed to render a known card. */
export class FaceDecks {
  private readonly started = new Set<Deck>();
  private readonly images = new Map<Deck, HTMLImageElement>();
  private readonly reserve = new Map<string, HTMLImageElement>();
  private readonly tracked = new Map<HTMLImageElement, () => void>();
  private readonly unavailable = new Set<Deck>();
  private readonly selectedDeck: () => Deck;
  private readonly reported = new Set<number>();
  private readonly lifetime = new AbortController();
  private readonly off: (() => void)[];

  constructor(private readonly root: HTMLElement, settings: TexasGamePersonalSettings) {
    this.selectedDeck = () => settings.tableCardType === 2 ? 1 : 0;
    const selected = () => this.ensure(this.selectedDeck());
    this.off = [
      settings.on(TexasGamePersonalSettings.POKER_CARD_TYPE_CHANGE, selected),
      settings.on(TexasGamePersonalSettings.ACCOUNT_CHANGE, selected),
    ];
    document.addEventListener('visibilitychange', this.resume);
    window.addEventListener('pageshow', this.resume);
    selected();
  }

  // dx.asset 8: 4 slow skin, 5 reserve failed, 6 lost skin URL, 7 both unavailable.
  // Report transitions once per room. No ranks, suits, URLs or player data.
  private report(reason: number): void {
    if (this.reported.has(reason)) return;
    this.reported.add(reason);
    tableDiagnostic('dx.asset', 8, reason);
  }

  private track(image: HTMLImageElement): void {
    this.tracked.set(image, retainResourceFootprint('imageCache', image.naturalWidth * image.naturalHeight * 4));
  }

  stats() {
    let bytes = 0;
    for (const image of this.tracked.keys()) bytes += image.naturalWidth * image.naturalHeight * 4;
    return { count: this.tracked.size, bytes };
  }

  private untrack(image: HTMLImageElement): void {
    this.tracked.get(image)?.();
    this.tracked.delete(image);
  }

  retain(urls: readonly string[]): void {
    if (this.lifetime.signal.aborted) return;
    for (const [url, image] of this.reserve) {
      if (urls.includes(url)) continue;
      this.reserve.delete(url);
      this.untrack(image);
      image.removeAttribute('src');
    }
    for (const url of urls) {
      if (this.reserve.has(url)) continue;
      const image = new Image();
      image.fetchPriority = 'high';
      this.reserve.set(url, image);
      image.src = url;
      void image.decode().then(() => {
        if (this.reserve.get(url) === image) this.track(image);
      }, () => {
        if (this.reserve.get(url) !== image) return;
        this.report(5);
        this.checkReserve();
      });
    }
  }

  private checkReserve(): void {
    if (!this.unavailable.has(this.selectedDeck())) return;
    for (const image of this.reserve.values()) {
      if (image.complete && !image.naturalWidth) {
        this.report(7);
        break;
      }
    }
  }

  private readonly resume = () => {
    if (document.hidden) return;
    for (const [deck, image] of this.images) void this.verify(deck, image);
  };

  // An already decoded Image can outlive its blob URL. Check the local handle
  // on activation/resume, never per card or per animation frame.
  private async verify(deck: Deck, image: HTMLImageElement): Promise<void> {
    try {
      const probe = new Image();
      probe.src = image.src;
      await probe.decode();
      return;
    } catch { /* Revoked URL or page teardown. */ }
    if (this.lifetime.signal.aborted || this.images.get(deck) !== image) return;
    this.release(deck, image);
    this.unavailable.add(deck);
    this.report(6);
    this.checkReserve();
  }

  private release(deck: Deck, image: HTMLImageElement): void {
    this.root.removeAttribute(`data-faces-${deck}`);
    this.root.style.removeProperty(`--fish-faces-${deck}`);
    URL.revokeObjectURL(image.src);
    this.untrack(image);
    this.images.delete(deck);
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
          signal: request.signal, cache: attempt ? 'reload' : 'default', priority: 'high',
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
        this.track(image);
        this.root.style.setProperty(`--fish-faces-${deck}`, `url("${url}")`);
        this.root.setAttribute(`data-faces-${deck}`, '');
        void this.verify(deck, image);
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
    if (!this.images.has(deck)) {
      this.unavailable.add(deck);
      this.checkReserve();
    }
    tableDiagnostic('dx.load', 3, Math.min(3600000, Math.round(performance.now() - start)));
  }

  destroy(): void {
    this.lifetime.abort();
    document.removeEventListener('visibilitychange', this.resume);
    window.removeEventListener('pageshow', this.resume);
    this.off.forEach(off => off());
    for (const [deck, image] of this.images) this.release(deck, image);
    for (const image of this.reserve.values()) {
      this.untrack(image);
      image.removeAttribute('src');
    }
    this.reserve.clear();
  }
}
