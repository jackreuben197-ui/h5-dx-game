import { componentBox } from '../../ComponentBox.js';
import viewConfig from './config.json';
import type { TableEffectArt } from '../../../../../ui/TableEffectArt.js';
import type { RoomEmojis } from '../../../../../core/RoomEmojis.js';
import type { EmojiAnchor, EmojiSpineRenderer } from '../../../effects/spine/EmojiSpineRenderer.js';
import type { DiamondGiftEffect } from '../../../effects/DiamondGiftEffect.js';
import { ThrowPropSpinePlayer } from '../../../effects/spine/ThrowPropSpinePlayer.js';
import { TexasGameRoomDataEmoji, type EmojiBroadcastData, type ThrowPropBroadcastData, type DiamondGiftBroadcastData } from '../../../../../data/TexasGameRoomDataEmoji.js';
import { findEmojiProp, resolveEmojiResources } from '../../../../../logic/EmojiResources.js';
import { i18nMgr } from '../../../../../i18n/i18nMgr.js';
import { RemoteEmojiPlayer } from '../../../effects/RemoteEmojiPlayer.js';
import { BindingScope } from '../../../../../binding/BindingScope.js';
import { bindEvent } from '../../../../../binding/bindEvent.js';
import type { TableSound } from '../../../audio/TableSound.js';
import { element } from '../../dom.js';
/** CC ThrowPropManager.playEmoji: one shot above sender avatar, replace per user, clear on leave. */
export class SeatEmojiView {
    readonly root = componentBox(element('div', 'mx-seat-emoji-layer'),viewConfig);
    private bindings = new BindingScope(this);
    private renderer?: EmojiSpineRenderer;
    private pending?: Promise<EmojiSpineRenderer>;
    private dead = false;
    private emojiPlayer: RemoteEmojiPlayer;
    private propPlayer?: ThrowPropSpinePlayer;
    private propGeneration = 0;
    private propFrame?: DOMRectReadOnly;
    private propAnchors = new Map<number, EmojiAnchor | null>();
    private hideProps = () => {
        this.propGeneration++;
        this.propPlayer?.clear();
        this.propFrame = undefined;
        this.propAnchors.clear();
    };
    private propVisibility = () => { if (document.hidden) this.hideProps(); };
    private diamond?: DiamondGiftEffect;
    private diamondPending?: Promise<DiamondGiftEffect>;
    private active = new Map<number, object>();
    private sounds = new Map<number, () => void>();
    constructor(private service: RoomEmojis, private avatar: (userRID:number)=>HTMLElement|null, private sound: TableSound, private art?: TableEffectArt) {
        this.emojiPlayer = new RemoteEmojiPlayer(this.root, sound, viewConfig.layout);
        this.bindings.bind({emoji: service.data});
        document.addEventListener('visibilitychange', this.propVisibility);
        window.addEventListener('pagehide', this.hideProps);
        i18nMgr.register(this);
    }
    @bindEvent(TexasGameRoomDataEmoji.EMOJI, {dataSource: 'emoji', initIgnore: true})
    private onEmoji(data: EmojiBroadcastData): void { void this.play(data); }
    @bindEvent(TexasGameRoomDataEmoji.THROW_PROP, {dataSource: 'emoji', initIgnore: true})
    private onThrowProp(data: ThrowPropBroadcastData): void { void this.playProp(data); }
    @bindEvent(TexasGameRoomDataEmoji.DIAMOND_GIFT, {dataSource:'emoji',initIgnore:true})
    private onDiamondGift(data: DiamondGiftBroadcastData): void {
        if(this.service.config.isChannelDiamondFreeMode)return;
        void this.getDiamond().then(effect=>effect.play(data)).catch(error=>{if(!this.dead)console.warn('[MX diamond] animation failed',error);});
    }
    private getDiamond():Promise<DiamondGiftEffect>{
        return this.diamondPending ??= import('../../../effects/DiamondGiftEffect.js').then(({DiamondGiftEffect})=>{
            if(this.dead)throw new DOMException('Disposed','AbortError');
            return this.diamond=new DiamondGiftEffect(this.root,this.avatar,()=>this.getRenderer());
        }).catch(error=>{this.diamondPending=undefined;throw error;});
    }
    private async getRenderer(): Promise<EmojiSpineRenderer> {
        return this.pending ??= import('../../../effects/spine/EmojiSpineRenderer.js').then(({EmojiSpineRenderer}) => {
            if (this.dead) throw new DOMException('Disposed', 'AbortError');
            return this.renderer = new EmojiSpineRenderer(this.root, error => console.warn('[MX effect]', error));
        }).catch(error => {this.pending = undefined;throw error;});
    }
    private propAnchor(userRID?: number): EmojiAnchor | null {
        // The renderer exposes its DOMRect only during draw. Never reuse it between frames.
        const frame = this.renderer?.frameRect;
        if (frame !== this.propFrame) {
            this.propAnchors.clear();
            this.propFrame = frame;
        }
        const key = userRID ?? 0;
        if (frame && this.propAnchors.has(key)) return this.propAnchors.get(key)!;
        const layer = frame ?? this.root.getBoundingClientRect();
        const r = userRID === undefined ? layer : this.avatar(userRID)?.getBoundingClientRect();
        const scale = layer.width / layer.height > viewConfig.layout.wideRatio
            ? layer.height / viewConfig.layout.screenHeight : layer.width / viewConfig.layout.screenWidth;
        const anchor = r ? {x:r.left+r.width/2, y:r.top+r.height/2, scale} : null;
        if (frame) this.propAnchors.set(key, anchor);
        return anchor;
    }
    private async playProp(data: ThrowPropBroadcastData): Promise<void> {
        if (this.dead || document.hidden || !this.service.seatForUser(data.userID) || !this.service.seatForUser(data.targetUserID)) return;
        const generation = this.propGeneration;
        try {
            const renderer = await this.getRenderer();
            if (this.dead || document.hidden || generation !== this.propGeneration) return;
            this.propPlayer ??= new ThrowPropSpinePlayer(renderer, this.sound, id => this.propAnchor(id),
                () => this.propAnchor(), this.service.userRID, error => console.warn('[MX prop]',error), this.art?.throwProps);
            this.propPlayer.play(data);
        } catch (error) {if (!this.dead) console.warn('[MX prop] load failed',error);}
    }
    private async play(data: EmojiBroadcastData): Promise<void> {
        const picker = data.propCode ? undefined : this.art?.emoji(data.type);
        if (!picker) {
            this.renderer?.stop(String(data.userID));
            this.active.delete(data.userID);
            this.sounds.get(data.userID)?.(); this.sounds.delete(data.userID);
            this.playRemote(data);
            return;
        }
        this.emojiPlayer.stop(data.userID);
        const token = {}; this.active.set(data.userID, token);
        this.sounds.get(data.userID)?.(); this.sounds.delete(data.userID);
        try {
            const renderer = await this.getRenderer();
            if (this.dead || this.active.get(data.userID) !== token) return;
            const played = await renderer.play(String(data.userID), picker.clip, () => {
                const seat = this.service.seatForUser(data.userID);
                if (!seat || this.active.get(data.userID) !== token) return null;
                const avatar = this.avatar(data.userID);
                if (!avatar) return null;
                const r = avatar.getBoundingClientRect();
                return {x: r.left + r.width / 2, y: r.top + r.height / 4, scale: r.width / viewConfig.layout.avatarSize, maxSize: r.width * 220 / viewConfig.layout.avatarSize};
            }, true, true, () => {
                if (this.active.get(data.userID) !== token) return;
                this.active.delete(data.userID); this.sounds.get(data.userID)?.(); this.sounds.delete(data.userID);
            });
            if (played && this.active.get(data.userID) === token) {
                const url = picker.sound;
                if (url && !this.dead && this.active.get(data.userID) === token) this.sounds.set(data.userID, this.sound.playExternalEffect(url));
            }
        } catch (error) { if (!this.dead) console.warn('[MX emoji] animation load failed', error); }
    }
    refreshLanguage(): void { if (!this.dead) this.emojiPlayer.refreshResources(); }
    private playRemote(data: EmojiBroadcastData): void {
        const resolve = () => {
            const prop = findEmojiProp(this.service.data.propList, data);
            return resolveEmojiResources(prop?.langConfig, i18nMgr.getResourceLocale());
        };
        const resources = resolve();
        if (!resources) return;
        this.emojiPlayer.play(data.userID, resources, () => {
            if (!this.service.seatForUser(data.userID)) return null;
            return this.avatar(data.userID)?.getBoundingClientRect() ?? null;
        }, resolve);
    }
    destroy(): void {
        document.removeEventListener('visibilitychange', this.propVisibility);
        window.removeEventListener('pagehide', this.hideProps);
        this.dead = true; this.bindings.destroy(); this.active.clear(); this.sounds.forEach(stop => stop()); this.sounds.clear(); this.emojiPlayer.destroy(); this.propPlayer?.destroy(); this.diamond?.destroy(); this.renderer?.destroy(); this.root.remove(); }
}
