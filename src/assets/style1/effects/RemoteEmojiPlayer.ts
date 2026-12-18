import { RemoteEmojiImage } from './RemoteEmojiImage.js';
import type { EmojiResources } from '../../../logic/EmojiResources.js';
import type { TableSound } from '../audio/TableSound.js';
interface Playing { resources: EmojiResources; resolve?: () => EmojiResources | null; image: RemoteEmojiImage; anchor: () => DOMRectReadOnly | null; timer?: ReturnType<typeof setTimeout>; stopSound?: () => void; }
interface Settings { emojiDurationMs: number; emojiSizeRatio: number; emojiAnchorY: number; }
/** One CMS animation per sender, following the avatar through layout/seat changes. */
export class RemoteEmojiPlayer {
    private active = new Map<number, Playing>();
    private frame = 0;
    private dead = false;
    constructor(private layer: HTMLElement, private sound: TableSound, private settings: Settings) {
        document.addEventListener('visibilitychange', this.visibility);
    }
    private visibility = () => { if (document.hidden) this.clear(); };
    play(userID: number, resources: EmojiResources, anchor: () => DOMRectReadOnly | null, resolve?: () => EmojiResources | null): void {
        this.stop(userID);
        if (this.dead || document.hidden || !anchor()) return;
        const image = new RemoteEmojiImage(document.createElement('img'));
        Object.assign(image.image.style, {position:'absolute',objectFit:'contain',transform:'translate(-50%, -50%)',pointerEvents:'none'});
        const item: Playing = {image, anchor, resources, resolve};
        this.active.set(userID, item); this.layer.append(image.image);
        image.load(resources.animationUrls, () => {
            if (this.active.get(userID) !== item || !anchor()) { this.stop(userID); return; }
            if (resources.soundUrl) item.stopSound = this.sound.playExternalEffect(resources.soundUrl);
            item.timer = setTimeout(() => this.stop(userID), this.settings.emojiDurationMs);
        }, () => { if (this.active.get(userID) === item) this.stop(userID); });
        if (!this.frame && this.active.size) this.frame = requestAnimationFrame(this.draw);
    }
    refreshResources(): void {
        for (const [userID, item] of [...this.active]) {
            if (!item.resolve) continue;
            const resources = item.resolve();
            if (!resources) this.stop(userID);
            else if (JSON.stringify(resources) !== JSON.stringify(item.resources)) this.play(userID, resources, item.anchor, item.resolve);
        }
    }
    private draw = () => {
        this.frame = 0;
        if (this.dead || document.hidden) { this.clear(); return; }
        const frame = this.layer.getBoundingClientRect();
        const scaleX = frame.width ? (this.layer.clientWidth || frame.width) / frame.width : 1;
        const scaleY = frame.height ? (this.layer.clientHeight || frame.height) / frame.height : 1;
        for (const [userID, item] of this.active) {
            const avatar = item.anchor();
            if (!avatar) { this.stop(userID); continue; }
            Object.assign(item.image.image.style, {
                left:`${(avatar.left + avatar.width / 2 - frame.left) * scaleX}px`,
                top:`${(avatar.top + avatar.height * this.settings.emojiAnchorY - frame.top) * scaleY}px`,
                width:`${avatar.width * this.settings.emojiSizeRatio * scaleX}px`,
                height:`${avatar.width * this.settings.emojiSizeRatio * scaleY}px`,
            });
        }
        if (this.active.size) this.frame = requestAnimationFrame(this.draw);
    };
    stop(userID: number): void {
        const item = this.active.get(userID); if (!item) return;
        this.active.delete(userID); clearTimeout(item.timer); item.stopSound?.(); item.image.destroy();
        if (!this.active.size) { cancelAnimationFrame(this.frame); this.frame = 0; }
    }
    clear(): void { for (const id of this.active.keys()) this.stop(id); }
    destroy(): void { this.dead = true; this.clear(); document.removeEventListener('visibilitychange', this.visibility); }
}
