import type { MagicEmojiDefinition } from '../../../../logic/MagicEmojiConfig.js';
import { tableDiagnostic } from '../../../../core/TableDiagnostics.js';
import { atlasCache } from './SpineMetrics.js';
export type SpineClipConfig = Pick<MagicEmojiDefinition, 'spine' | 'animation'> & Partial<Pick<MagicEmojiDefinition, 'propCode' | 'type' | 'sound'>> & {assetGroup?: 'emoji' | 'prop' | 'diamond'; loopSeconds?: number; setupSeconds?: number; importScale?: number; file?: (name: string) => string};
export interface EmojiSpineAsset { atlas: string; binary: Uint8Array; images: Map<string, HTMLImageElement>; }
/** Original multi-page Spine atlases, loaded per category/effect; Vite hashes URLs at build. */
export class EmojiSpineAssets {
    private static urls = import.meta.glob<string>(['../../resources/spine/emoji/**/*', '../../resources/audio/emoji/**/*', '../../resources/spine/prop/**/*', '../../resources/audio/prop/**/*', '../../resources/spine/diamond/**/*'], {eager: true, query: '?url', import: 'default'});
    private static pending = new Map<string, Promise<EmojiSpineAsset>>();
    static url(path: string): string {
        const url = this.urls[`../../resources/${path}`];
        if (!url) throw new Error(`Missing emoji asset: ${path}`);
        return new URL(url, import.meta.url).href;
    }
    static sound(config: MagicEmojiDefinition): string { return this.url(`audio/emoji/${config.sound.split('/').at(-1)}.mp3`); }
    static load(config: SpineClipConfig): Promise<EmojiSpineAsset> {
        let pending = this.pending.get(config.spine);
        if (!pending) {
            pending = this.read(config).then(asset => {
                if (!config.loopSeconds) {
                    atlasCache.count++;
                    atlasCache.bytes += asset.binary.byteLength;
                    for (const img of asset.images.values()) atlasCache.bytes += img.naturalWidth * img.naturalHeight * 4;
                }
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
    private static async read(config: SpineClipConfig): Promise<EmojiSpineAsset> {
        const path = config.assetGroup === 'diamond' ? `spine/diamond/${config.spine.split('/').at(-1)}` : `spine/${config.assetGroup || 'emoji'}/${config.spine.split('/').slice(-2).join('/')}`;
        const read = async (suffix: string) => {
            const url = config.file ? config.file(config.spine.split('/').at(-1)! + suffix) : this.url(path + suffix);
            const response = await fetch(url, {signal: AbortSignal.timeout(15000)});
            if (!response.ok) throw new Error(`Emoji resource HTTP ${response.status}`);
            return response;
        };
        const [atlas, binary] = await Promise.all([read('.atlas').then(r => r.text()), read('.skel').then(r => r.arrayBuffer())]);
        const names = [...atlas.matchAll(/^([^\r\n]+\.png)\s*$/gm)].map(m => m[1]!.trim());
        const images = new Map<string, HTMLImageElement>();
        await Promise.all(names.map(async name => {
            const image = await new Promise<HTMLImageElement>((resolve, reject) => {
                const img = new Image(); img.crossOrigin = 'anonymous';
                const timer = setTimeout(() => { img.src = ''; reject(new Error('Emoji texture timeout')); }, 15000);
                img.onload = () => { clearTimeout(timer); img.decode().then(() => resolve(img), reject); };
                img.onerror = () => { clearTimeout(timer); reject(new Error('Emoji texture failed')); };
                img.src = config.file ? config.file(name) : this.url(`${path.slice(0, path.lastIndexOf('/') + 1)}${name}`);
            });
            images.set(name, image);
        }));
        return {atlas, binary: new Uint8Array(binary), images};
    }
}
