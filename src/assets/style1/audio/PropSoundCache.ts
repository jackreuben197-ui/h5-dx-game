import { retainResourceFootprint } from '../../../logic/ResourceFootprint.js';

type Clip = { buffer: AudioBuffer; bytes: number; release: () => void };

/** Per-table decoded throw sounds only. Never evict the normal table audio sprites. */
export class PropSoundCache {
  private readonly ready = new Map<string, Clip>();
  private readonly pending = new Map<string, Promise<AudioBuffer>>();
  private readonly requests = new AbortController();
  private idle?: ReturnType<typeof setTimeout>;
  private bytes = 0;

  constructor(private readonly limit = 16 * 1024 * 1024) {}
  get decodedBytes(): number { return this.bytes; }
  get cachedCount(): number { return this.ready.size; }

  get(context: AudioContext, url: string): Promise<AudioBuffer> {
    if (this.requests.signal.aborted) return Promise.reject(new Error('Table closed'));
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.clear(), 30000);
    const hit = this.ready.get(url);
    if (hit) {
      this.ready.delete(url);
      this.ready.set(url, hit);
      return Promise.resolve(hit.buffer);
    }
    const loading = this.pending.get(url);
    if (loading) return loading;
    const task = this.decode(context, url).finally(() => this.pending.delete(url));
    this.pending.set(url, task);
    return task;
  }

  private async decode(context: AudioContext, url: string): Promise<AudioBuffer> {
    const signal = this.requests.signal;
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 15000);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error('Prop audio HTTP ' + response.status);
      const data = await response.arrayBuffer();
      if (controller.signal.aborted) throw new Error('Prop audio cancelled');
      const buffer = await context.decodeAudioData(data);
      const bytes = buffer.length * buffer.numberOfChannels * 4;
      if (!signal.aborted && this.idle !== undefined && bytes > 0 && bytes <= this.limit) {
        for (const key of this.ready.keys()) {
          if (this.bytes + bytes <= this.limit) break;
          this.evict(key);
        }
        this.ready.set(url, { buffer, bytes, release: retainResourceFootprint('audioBuffers', bytes) });
        this.bytes += bytes;
      }
      return buffer;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  }

  private evict(key: string): void {
    const clip = this.ready.get(key)!;
    this.ready.delete(key);
    this.bytes -= clip.bytes;
    clip.release();
  }

  private clear(): void {
    clearTimeout(this.idle);
    this.idle = undefined;
    for (const key of this.ready.keys()) this.evict(key);
  }

  destroy(): void {
    this.requests.abort();
    this.pending.clear();
    this.clear();
  }
}
