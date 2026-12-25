import { tableDiagnostic } from '../../../../core/TableDiagnostics.js';
import { atlasCache } from './SpineMetrics.js';
import { retainResourceFootprint } from '../../../../logic/ResourceFootprint.js';
export interface SpineClipConfig {
    spine: string; animation: string; propCode?: string; type?: number; sound?: string; assetGroup?: 'prop' | 'diamond';
    loopSeconds?: number; setupSeconds?: number; importScale?: number; file?: (name: string) => string;
}
export interface EmojiSpineAsset { atlas: string; binary: Uint8Array; images: Map<string, HTMLImageElement>; }
/** Original multi-page Spine atlases, loaded per category/effect; Vite hashes URLs at build. */
export class EmojiSpineAssets {
    private static urls = import.meta.glob<string>(['../../resources/spine/prop/**/*', '../../resources/audio/prop/**/*', '../../resources/spine/diamond/**/*'], {eager: true, query: '?url', import: 'default'});
    private static pending = new Map<string, Promise<EmojiSpineAsset>>();
    private static footprints = new Map<string, Array<() => void>>();
    private static sizes = new Map<string, number>();
    private static readonly budget = 8 * 1024 * 1024;
    private static remember(key: string, asset: EmojiSpineAsset): void {
        let bytes = asset.binary.byteLength;
        for (const img of asset.images.values()) bytes += img.naturalWidth * img.naturalHeight * 4;
        this.sizes.set(key, bytes);
        this.footprints.set(key, Array.from(asset.images.values(), image =>
            retainResourceFootprint('spineImages', image.naturalWidth * image.naturalHeight * 4)));
        atlasCache.bytes += bytes;
        // Drop only cache references. In-flight decoders and live GL textures own their images.
        for (const [old, size] of this.sizes) {
            if (atlasCache.bytes <= this.budget) break;
            this.pending.delete(old);
            this.footprints.get(old)?.forEach(release => release());
            this.footprints.delete(old);
            this.sizes.delete(old);
            atlasCache.bytes -= size;
        }
        atlasCache.count = this.sizes.size;
    }
    static url(path: string): string {
        const url = this.urls[`../../resources/${path}`];
        if (!url) throw new Error(`Missing emoji asset: ${path}`);
        return new URL(url, import.meta.url).href;
    }
    // Throw props hold their pages in the renderer until the last active sequence ends.
    // Do not insert these large atlases into the general emoji LRU.
    static loadProp(config: SpineClipConfig, acquire: (url: string) => Promise<HTMLImageElement>, signal: AbortSignal): Promise<EmojiSpineAsset> {
        return this.read(config, acquire, signal).catch(error => {
            // A table can close while the atlas or skeleton is still in flight.
            if (error?.name !== 'AbortError') tableDiagnostic('dx.asset', 3, error?.name === 'TimeoutError' ? 1 : 2);
            throw error;
        });
    }
    static load(config: SpineClipConfig): Promise<EmojiSpineAsset> {
        let pending = this.pending.get(config.spine);
        const size = this.sizes.get(config.spine);
        if (size !== undefined) {
            this.sizes.delete(config.spine);
            this.sizes.set(config.spine, size);
        }
        if (!pending) {
            pending = this.read(config).then(asset => {
                if (!config.loopSeconds) this.remember(config.spine, asset);
                return asset;
            }).catch(error => {
                tableDiagnostic('dx.asset', 3, error?.name === 'TimeoutError' ? 1 : 2);
                this.pending.delete(config.spine);
                throw error;
            });
            if (config.loopSeconds) pending = pending.finally(() => this.pending.delete(config.spine));
            this.pending.set(config.spine, pending);
        }
        return pending;
    }
    static loadImage(url: string, signal?: AbortSignal): Promise<HTMLImageElement> {
        return new Promise<HTMLImageElement>((resolve, reject) => {
            if (signal?.aborted) return reject(new DOMException('Disposed', 'AbortError'));
            const img = new Image(); img.crossOrigin = 'anonymous';
            const release = () => {
                clearTimeout(timer);
                signal?.removeEventListener('abort', abort);
                img.onload = img.onerror = null;
            };
            const fail = (error: unknown) => { release(); img.removeAttribute('src'); reject(error); };
            const abort = () => fail(new DOMException('Disposed', 'AbortError'));
            const timer = setTimeout(() => fail(new Error('Emoji texture timeout')), 15000);
            signal?.addEventListener('abort', abort, {once:true});
            img.onload = () => { img.decode().then(() => { release(); resolve(img); }, fail); };
            img.onerror = () => fail(new Error('Emoji texture failed'));
            img.src = url;
        });
    }
    private static async read(config: SpineClipConfig, acquire: (url: string) => Promise<HTMLImageElement> = this.loadImage, signal?: AbortSignal): Promise<EmojiSpineAsset> {
        const path = config.assetGroup === 'diamond' ? `spine/diamond/${config.spine.split('/').at(-1)}` : `spine/${config.assetGroup || 'prop'}/${config.spine.split('/').slice(-2).join('/')}`;
        const read = async (suffix: string) => {
            const url = config.file ? config.file(config.spine.split('/').at(-1)! + suffix) : this.url(path + suffix);
            const timeout = AbortSignal.timeout(15000);
            const response = await fetch(url, {signal: signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : timeout});
            if (!response.ok) throw new Error(`Emoji resource HTTP ${response.status}`);
            return response;
        };
        const [atlas, binary] = await Promise.all([read('.atlas').then(r => r.text()), read('.skel').then(r => r.arrayBuffer())]);
        const pages = [...atlas.matchAll(/^([^\r\n]+\.png)[ \t]*(?:\r?\nsize:[ \t]*(\d+),[ \t]*(\d+))?/gm)];
        const images = new Map<string, HTMLImageElement>();
        await Promise.all(pages.map(async match => {
            const name = match[1]!.trim();
            const url = config.file ? config.file(name) : this.url(`${path.slice(0, path.lastIndexOf('/') + 1)}${name}`);
            const image = await acquire(url);
            // Spine 3.8 reads image.width/height for atlas UVs and meshes. WebGL
            // uploads the smaller natural bitmap, without a full-size canvas copy.
            if (config.propCode === 'throw' && match[2] && match[3]) {
                const width = Number(match[2]), height = Number(match[3]);
                if (width > image.naturalWidth && width * image.naturalHeight === height * image.naturalWidth) {
                    image.width = width;
                    image.height = height;
                }
            }
            images.set(name, image);
        }));
        return {atlas, binary: new Uint8Array(binary), images};
    }
}
