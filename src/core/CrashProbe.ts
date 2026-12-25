// Optional same-document diagnostics. Only the dedicated H5 build answers the handshake.
// Do not retain users, packets, audio tracks or DOM nodes in telemetry.
type Kind = 'cr.gauge' | 'cr.render' | 'cr.cache' | 'cr.images' | 'cr.audio' | 'cr.prop' | 'cr.queue' | 'cr.dxio' | 'cr.assets' | 'cr.avatar';
type Role = 'sender' | 'receiver' | 'bystander';
type Run = { at: number; before: number; peak: number; active: number; waiting: number };
export const kb = (bytes: number) => Math.round(bytes / 1024);
export function sendProbe(event: Kind, ...values: number[]) {
  try {
    window.dispatchEvent(new CustomEvent('dx:crash', { detail: { event, values } }));
  } catch { /* Diagnostics are optional. */ }
}

export let activeProbe: CrashProbe | undefined;

export function connectProbe(read: (probe: CrashProbe, flush: boolean) => void): CrashProbe | undefined {
  try {
    const request = new Event('dx:crash-ready', { cancelable: true });
    window.dispatchEvent(request);
    if (!request.defaultPrevented) return;
    activeProbe?.stop();
    const p = new CrashProbe(read);
    activeProbe = p;
    window.addEventListener('h5:crash-probe', p.tick);
    p.flush();
    return p;
  } catch { return; }
}

export function writeDx(store: Storage, key: string, value: string, group: 8 | 9 | 10) {
  if (!activeProbe) return store.setItem(key, value);
  const at = performance.now();
  let failed = 1;
  try {
    store.setItem(key, value);
    failed = 0;
  } finally {
    sendProbe('cr.dxio', group, value.length * 2, Math.round(performance.now() - at), failed);
  }
}

export class CrashProbe {
  private bytes = 0;
  private high = 0;
  private created = 0;
  private released = 0;
  private textures = new WeakMap<object, number>();
  private running = new Map<object, Run>();
  private counts = this.empty();
  private active = 0;
  private waiting = 0;
  private latest = 0;
  private images = 0;
  private canvas = 0;
  private detail = 0;
  loads = 0;
  hits = 0;
  drops = 0;
  constructor(private read: (p: CrashProbe, flush: boolean) => void) {}
  private empty() {
    return { starts: 0, completed: 0, cancelled: 0, timeout: 0, failed: 0, skipped: 0, active: 0, waiting: 0, omitted: 0 };
  }
  tick = (e: Event) => {
    try { this.read(this, (e as CustomEvent).detail?.flush === true); } catch { /* Already tearing down. */ }
  };
  flush() {
    try { this.read(this, true); } catch { /* Only collect available metrics. */ }
  }
  stop() {
    if (activeProbe === this) activeProbe = undefined;
    window.removeEventListener('h5:crash-probe', this.tick);
    this.running.clear();
  }
  private gauge() {
    sendProbe('cr.gauge', this.images, this.canvas, kb(this.bytes), kb(this.high), this.latest, this.active, this.waiting);
  }
  retain(texture: object, image: HTMLImageElement) {
    if (this.textures.has(texture)) return;
    const size = image.naturalWidth * image.naturalHeight * 4;
    if (!Number.isFinite(size) || size <= 0) return;
    this.textures.set(texture, size);
    this.created++;
    this.bytes += size;
    this.high = Math.max(this.high, this.bytes);
    for (const run of this.running.values()) run.peak = Math.max(run.peak, this.bytes);
    this.gauge();
  }
  release(texture: object) {
    const size = this.textures.get(texture);
    if (!size) return;
    this.textures.delete(texture);
    this.released++;
    this.bytes -= size;
    this.gauge();
  }
  queue(active: number, waiting: number) {
    this.active = active;
    this.waiting = waiting;
    this.counts.active = Math.max(this.counts.active, active);
    this.counts.waiting = Math.max(this.counts.waiting, waiting);
    this.gauge();
  }
  start(job: object, type: number, active: number, waiting: number) {
    this.latest = type;
    this.counts.starts++;
    this.running.set(job, { at: performance.now(), before: this.bytes, peak: this.bytes, active, waiting });
    this.queue(active, waiting);
  }
  finish(job: object | undefined, type: number, role: Role, status: 1 | 2 | 3 | 4 | 5 | 6) {
    const run = job && this.running.get(job);
    if (job && !run) return;
    if (job) this.running.delete(job);
    const c = this.counts;
    if (status === 1) c.completed++;
    else if (status === 2) c.cancelled++;
    else if (status === 3) c.timeout++;
    else if (status === 4) c.failed++;
    else c.skipped++;
    if (this.detail++ >= 12) { c.omitted++; return; }
    // Shared pages mean this is a table-wide window around the prop, not its exclusive cost.
    sendProbe('cr.prop', type, role === 'sender' ? 1 : role === 'receiver' ? 2 : 3, status,
      run ? Math.round(performance.now() - run.at) : 0, this.running.size,
      run?.active ?? this.active, run?.waiting ?? this.waiting, kb(run?.before ?? this.bytes),
      kb(run?.peak ?? this.bytes), kb(this.bytes));
  }
  sample(images: number, canvas: number, flush: boolean, contexts: number, textures: number, textureKB: number, animations: number) {
    this.images = images;
    this.canvas = canvas;
    this.gauge();
    if (!flush) return;
    sendProbe('cr.render', images, canvas, contexts, textures, textureKB, kb(Math.max(this.high, textureKB * 1024)),
      this.created, this.released, animations, this.running.size);
    const c = this.counts;
    if (c.starts || c.completed || c.cancelled || c.timeout || c.failed || c.skipped || this.running.size || this.waiting)
      sendProbe('cr.queue', c.starts, c.completed, c.cancelled, c.timeout, c.failed, c.skipped, c.active, c.waiting, c.omitted, this.latest);
    this.counts = this.empty();
    this.counts.active = this.active;
    this.counts.waiting = this.waiting;
    this.high = this.bytes;
    this.detail = this.created = this.released = this.loads = this.hits = this.drops = 0;
  }
}
