import { activeProbe } from '../../../../core/CrashProbe.js';
import spine from '../../../../effects/spine/vendor/spine38.js';
import { trackSpine } from './SpineMetrics.js';
import { usesReducedTableRendering } from '../../table/layouts/stage-scaling.js';
import { EmojiSpineAssets, type SpineClipConfig } from './EmojiSpineAssets.js';
export interface EmojiAnchor { x: number; y: number; scale: number; rotation?: number; opacity?: number; maxSize?: number; clip?: DOMRectReadOnly; }
export type EffectAnchor = (elapsed: number, duration: number) => EmojiAnchor | null;
interface Bounds { x: number; y: number; size: number; }
interface PropPage {
    image: Promise<HTMLImageElement>;
    controller: AbortController;
    texture?: spine.webgl.GLTexture;
    users: number;
}
interface PropPages { urls: Set<string>; controller: AbortController; released: boolean; }
interface ClipEntry {
    task: Promise<spine.SkeletonData>;
    textures: spine.webgl.GLTexture[];
    pages?: PropPages;
    users: number;
    bytes: number;
}
interface Playing { skeleton: spine.Skeleton; state: spine.AnimationState; duration: number; elapsed: number; loop: boolean; limit?: number; anchor: EffectAnchor; bounds?: Bounds; complete?: (finished: boolean) => void; }
/** One transparent context for all previews or all seat emojis; no game engine dependencies. */
export class EmojiSpineRenderer {
    private canvas = document.createElement('canvas');
    private context: spine.webgl.ManagedWebGLRenderingContext;
    private shader: spine.webgl.Shader;
    private batch: spine.webgl.PolygonBatcher;
    private renderer: spine.webgl.SkeletonRenderer;
    private projection = new spine.webgl.Matrix4();
    private data = new Map<string, ClipEntry>();
    // The table's prop atlases use the same linear filtering and clamp mode.
    // Share identical pages only within this WebGL context, never animation state.
    private propPages = new Map<string, PropPage>();
    private decoding = 0;
    private decodeQueue: (() => void)[] = [];
    private static readonly MAX_DECODES = 2;
    private drawingRect?: DOMRectReadOnly;
    get frameRect(): DOMRectReadOnly | undefined { return this.drawingRect; }
    private idleTimer?: ReturnType<typeof setTimeout>;
    private readonly reduced = usesReducedTableRendering(document);
    private bounds = new Map<string, Bounds>();
    private playing = new Map<string, Playing>();
    private tokens = new Map<string, {cancelLoad?: () => void}>();
    private frame = 0;
    private last = 0;
    private dead = false;
    private lost = false;
    private visibility = () => {
        if (document.hidden) { this.releaseSurface(); this.trimIdleTextures(); }
        else this.wake();
    };
    private contextLost = (event: Event) => { event.preventDefault(); this.lost = true; this.releaseSurface(); };
    private contextRestored = () => {
        try { this.context.restorables.slice().forEach(r => r.restore()); this.lost = false; this.wake(); }
        catch (error) { this.fail(error); }
    };
    constructor(private layer: HTMLElement, private fail: (error: unknown) => void) {
        this.canvas.setAttribute('aria-hidden', 'true');
        this.canvas.className = 'mx-emoji-canvas';
        const gl = this.canvas.getContext('webgl', {alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false});
        if (!gl) throw new Error('WebGL unavailable for emoji');
        this.context = new spine.webgl.ManagedWebGLRenderingContext(gl);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        this.shader = spine.webgl.Shader.newColoredTextured(this.context);
        this.batch = new spine.webgl.PolygonBatcher(this.context, false);
        this.renderer = new spine.webgl.SkeletonRenderer(this.context, false);
        this.renderer.premultipliedAlpha = false;
        layer.append(this.canvas);
        trackSpine(this.canvas, this.context, () => this.playing.size);
        this.canvas.addEventListener('webglcontextlost', this.contextLost);
        this.canvas.addEventListener('webglcontextrestored', this.contextRestored);
        document.addEventListener('visibilitychange', this.visibility);
    }
    private loadPropPage(url: string, signal: AbortSignal): Promise<HTMLImageElement> {
        return new Promise((resolve, reject) => {
            const cancel = () => {
                const index = this.decodeQueue.indexOf(start);
                if (index >= 0) this.decodeQueue.splice(index, 1);
                reject(new DOMException('Disposed', 'AbortError'));
            };
            const start = () => {
                signal.removeEventListener('abort', cancel);
                this.decoding++;
                void EmojiSpineAssets.loadImage(url, signal).then(resolve, reject).finally(() => {
                    this.decoding--;
                    this.decodeQueue.shift()?.();
                });
            };
            if (this.decoding < EmojiSpineRenderer.MAX_DECODES) start();
            else {
                this.decodeQueue.push(start);
                signal.addEventListener('abort', cancel, {once:true});
            }
        });
    }
    private acquirePage(pages: PropPages, url: string): Promise<HTMLImageElement> {
        if (this.dead || pages.released) throw new DOMException('Disposed', 'AbortError');
        let page = this.propPages.get(url);
        if (!page) {
            const controller = new AbortController();
            page = {image: this.loadPropPage(url, controller.signal), controller, users: 0};
            this.propPages.set(url, page);
        }
        if (!pages.urls.has(url)) {
            pages.urls.add(url);
            page.users++;
        }
        return page.image;
    }
    private disposeEntry(entry: ClipEntry): void {
        entry.textures.splice(0).forEach(texture => { texture.dispose(); activeProbe?.release(texture); });
        if (!entry.pages || entry.pages.released) return;
        entry.pages.released = true;
        entry.pages.controller.abort();
        for (const url of entry.pages.urls) {
            const page = this.propPages.get(url);
            if (page && --page.users === 0) {
                page.controller.abort();
                page.texture?.dispose();
                if (page.texture) activeProbe?.release(page.texture);
                this.propPages.delete(url);
            }
        }
        entry.pages.urls.clear();
    }
    private async decode(config: SpineClipConfig, textures: spine.webgl.GLTexture[], pages?: PropPages): Promise<spine.SkeletonData> {
        const asset = pages
            ? await EmojiSpineAssets.loadProp(config, url => this.acquirePage(pages, url), pages.controller.signal)
            : await EmojiSpineAssets.load(config);
        if (this.dead || pages?.released) throw new DOMException('Disposed', 'AbortError');
        const atlas = new spine.TextureAtlas(asset.atlas, name => {
            const image = asset.images.get(name);
            if (!image) throw new Error('Missing emoji texture ' + name);
            const page = pages && this.propPages.get(image.src);
            if (page?.texture) return page.texture;
            const texture = new spine.webgl.GLTexture(this.context, image);
            activeProbe?.retain(texture, image);
            if (page) return page.texture = texture;
            textures.push(texture);
            return texture;
        });
        const reader = new spine.SkeletonBinary(new spine.AtlasAttachmentLoader(atlas));
        reader.scale = config.importScale ?? 1;
        return reader.readSkeletonData(asset.binary);
    }
    private load(config: SpineClipConfig): ClipEntry {
        const key = config.spine;
        let entry = this.data.get(key);
        if (!entry) {
            const textures: spine.webgl.GLTexture[] = [];
            const pages = config.propCode === 'throw' ? {urls: new Set<string>(), controller: new AbortController(), released: false} : undefined;
            const task = this.decode(config, textures, pages).then(data => {
                entry!.bytes = textures.reduce((sum, texture) => {
                    const image = texture.getImage();
                    return sum + image.width * image.height * 4;
                }, 0);
                return data;
            }).catch(error => {
                this.disposeEntry(entry!);
                if (this.data.get(key) === entry) this.data.delete(key);
                throw error;
            });
            entry = {task, textures, pages, users: 0, bytes: 0};
        }
        this.data.delete(key);
        this.data.set(key, entry);
        entry.users++;
        return entry;
    }
    // A sequence holds one reference across delayed or chained clips. Individual
    // play() calls also take references, including when several throws overlap.
    retainProp(config: SpineClipConfig): {ready: Promise<unknown>; release(): void} {
        const entry = this.load(config);
        let released = false;
        return {
            ready: entry.task,
            release: () => {
                if (released) return;
                released = true;
                this.releaseEntry(config.spine, entry);
            },
        };
    }
    private releaseEntry(key: string, entry: ClipEntry): void {
        entry.users--;
        if (!entry.pages) {
            this.trim((this.reduced ? 4 : 8) * 1024 * 1024);
        } else if (!entry.users && this.data.get(key) === entry) {
            this.data.delete(key);
            this.disposeEntry(entry);
        }
    }
    private trim(budget: number): void {
        let bytes = 0;
        for (const entry of this.data.values()) bytes += entry.bytes;
        for (const [key, entry] of this.data) {
            if (budget && bytes <= budget) break;
            if (entry.users && !this.dead) continue;
            this.disposeEntry(entry);
            this.data.delete(key);
            bytes -= entry.bytes;
        }
    }
    // Keep DX's short texture cache independent of the drawing buffer lifetime.
    private trimIdleTextures(): void {
        clearTimeout(this.idleTimer);
        this.idleTimer = undefined;
        this.trim(0);
    }
    private scheduleIdle(): void {
        if (this.dead || this.playing.size || this.idleTimer !== undefined) return;
        this.idleTimer = setTimeout(() => this.trimIdleTextures(), 5000);
    }
    async play(key: string, config: SpineClipConfig, anchor: EffectAnchor, loop = false, fit = false, complete?: (finished: boolean) => void): Promise<boolean> {
        this.stop(key);
        const token: {cancelLoad?: () => void} = {};
        this.tokens.set(key, token);
        // Release large picker textures when this avatar finishes or is replaced.
        const owned = config.loopSeconds && config.propCode !== 'throw' ? [] as spine.webgl.GLTexture[] : undefined;
        const entry = owned ? undefined : this.load(config);
        let released = false;
        const release = () => {
            if (released) return;
            released = true;
            owned?.splice(0).forEach(texture => { texture.dispose(); activeProbe?.release(texture); });
            if (entry) this.releaseEntry(config.spine, entry);
            this.scheduleIdle();
        };
        if (entry?.pages) token.cancelLoad = release;
        try {
            const data = await (owned ? this.decode(config, owned) : entry!.task);
            token.cancelLoad = undefined;
            if (this.dead || this.tokens.get(key) !== token) { release(); return false; }
            const skeleton = new spine.Skeleton(data), state = new spine.AnimationState(new spine.AnimationStateData(data));
            const animation = config.animation ? data.findAnimation(config.animation) : data.animations[0];
            if (!animation) throw new Error('Missing emoji animation ' + config.animation);
            if (!config.setupSeconds) {
                state.setAnimation(0, animation.name, loop);
                state.apply(skeleton);
            }
            const bounds = fit ? this.measure(data, {...config, animation: animation.name}) : undefined;
            this.playing.set(key, {skeleton, state, duration: config.setupSeconds ?? animation.duration, limit: config.loopSeconds, elapsed: 0, loop, anchor, bounds,
                complete: finished => { release(); complete?.(finished); }});
            clearTimeout(this.idleTimer); this.idleTimer = undefined;
            this.wake(); return true;
        } catch (error) {
            release();
            if (this.tokens.get(key) === token) this.tokens.delete(key);
            throw error;
        }
    }
    private measure(data: spine.SkeletonData, config: SpineClipConfig): Bounds {
        const key = config.spine + ':' + config.animation, cached = this.bounds.get(key); if (cached) return cached;
        const animation = data.findAnimation(config.animation)!, skeleton = new spine.Skeleton(data), offset = new spine.Vector2(), size = new spine.Vector2();
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        // CC UIEmojiItem fits 12 samples, so all frames stay inside the preview tile.
        for (let i = 0; i <= 12; i++) {
            skeleton.setToSetupPose();
            animation.apply(skeleton, 0, animation.duration * i / 12, false, [], 1, spine.MixBlend.replace, spine.MixDirection.mixIn);
            skeleton.updateWorldTransform(); skeleton.getBounds(offset, size, []);
            minX = Math.min(minX, offset.x); minY = Math.min(minY, offset.y); maxX = Math.max(maxX, offset.x + size.x); maxY = Math.max(maxY, offset.y + size.y);
        }
        const result = {x: (minX + maxX) / 2, y: (minY + maxY) / 2, size: Math.max(maxX - minX, maxY - minY, 1)};
        this.bounds.set(key, result); return result;
    }
    stop(key: string, finished = false): void {
        this.tokens.get(key)?.cancelLoad?.();
        this.tokens.delete(key);
        const item = this.playing.get(key);
        this.playing.delete(key);
        item?.complete?.(finished);
        if (this.playing.size) this.wake(); else this.releaseSurface();
    }
    clear(): void {
        this.tokens.forEach(token => token.cancelLoad?.());
        this.tokens.clear();
        this.playing.forEach(item => item.complete?.(false));
        this.playing.clear();
        this.scheduleIdle();
        this.releaseSurface();
    }
    private wake(): void { if (!this.frame && !this.dead && !this.lost && !document.hidden && this.playing.size) this.frame = requestAnimationFrame(this.draw); }
    private draw = (time: number): void => {
        this.frame = 0; if (this.dead || this.lost) return;
        if (!this.playing.size) { this.releaseSurface(); return; }
        try {
            const rect = this.layer.getBoundingClientRect(); if (!rect.width || !rect.height) { this.last = 0; return; }
            const dpr = Math.min(devicePixelRatio || 1, this.reduced ? 1.5 : 2), width = Math.max(1, Math.round(rect.width * dpr)), height = Math.max(1, Math.round(rect.height * dpr));
            if (this.canvas.width !== width || this.canvas.height !== height) { this.canvas.width = width; this.canvas.height = height; }
            const gl = this.context.gl; gl.viewport(0, 0, width, height); gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
            const dt = this.last ? Math.min((time - this.last) / 1000, .1) : 0; this.last = time;
            this.projection.ortho(0, rect.width, 0, rect.height, -1, 1);
            this.shader.bind(); this.shader.setUniformi(spine.webgl.Shader.SAMPLER, 0); this.shader.setUniform4x4f(spine.webgl.Shader.MVP_MATRIX, this.projection.values);
            this.drawingRect = rect;
            for (const [key, item] of this.playing) {
                item.elapsed += dt;
                const anchor = item.anchor(item.elapsed, item.duration);
                if (!anchor || (item.elapsed >= (item.limit ?? (item.loop ? Infinity : item.duration)))) { this.stop(key, !!anchor); continue; }
                item.state.update(dt); item.state.apply(item.skeleton);
                item.skeleton.color.a = anchor.opacity ?? 1;
                const scale = item.bounds ? (anchor.maxSize ?? 130) / item.bounds.size : anchor.scale;
                item.skeleton.scaleX = item.skeleton.scaleY = scale;
                item.skeleton.x = anchor.x - rect.left - (item.bounds?.x ?? 0) * scale;
                item.skeleton.y = rect.height - (anchor.y - rect.top) - (item.bounds?.y ?? 0) * scale;
                item.skeleton.updateWorldTransform();
                if (anchor.rotation) {
                    const cosine = Math.cos(anchor.rotation), sine = Math.sin(anchor.rotation);
                    for (const bone of item.skeleton.bones) {
                        const x = bone.worldX - item.skeleton.x, y = bone.worldY - item.skeleton.y;
                        bone.rotateWorld(anchor.rotation * 180 / Math.PI);
                        bone.worldX = item.skeleton.x + x * cosine - y * sine;
                        bone.worldY = item.skeleton.y + x * sine + y * cosine;
                    }
                }
                if (anchor.clip) {
                    const left = Math.max(rect.left, anchor.clip.left), top = Math.max(rect.top, anchor.clip.top), right = Math.min(rect.right, anchor.clip.right), bottom = Math.min(rect.bottom, anchor.clip.bottom);
                    if (right <= left || bottom <= top) continue;
                    gl.enable(gl.SCISSOR_TEST); gl.scissor(Math.round((left - rect.left) * dpr), Math.round((rect.bottom - bottom) * dpr), Math.round((right - left) * dpr), Math.round((bottom - top) * dpr));
                } else gl.disable(gl.SCISSOR_TEST);
                this.batch.begin(this.shader); this.renderer.draw(this.batch, item.skeleton); this.batch.end();
            }
            gl.disable(gl.SCISSOR_TEST);
            if (this.playing.size) this.wake(); else this.releaseSurface();
        } catch (error) { this.clear(); this.fail(error); }
        finally { this.drawingRect = undefined; }
    };
    private cancelFrame(): void { cancelAnimationFrame(this.frame); this.frame = 0; }
    private releaseSurface(): void {
        this.cancelFrame();
        this.last = 0;
        if (this.canvas.width !== 1) this.canvas.width = 1;
        if (this.canvas.height !== 1) this.canvas.height = 1;
    }
    destroy(): void {
        if (this.dead) return; this.dead = true; this.cancelFrame(); this.clear();
        document.removeEventListener('visibilitychange', this.visibility);
        this.canvas.removeEventListener('webglcontextlost', this.contextLost); this.canvas.removeEventListener('webglcontextrestored', this.contextRestored);
        clearTimeout(this.idleTimer);
        this.trim(0); this.batch.dispose(); this.shader.dispose(); this.canvas.remove();
        this.context.gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
}
