import { componentBox } from '../../ComponentBox.js';
import viewConfig from './config.json';
import { RemoteEmojiImage } from '../../../effects/RemoteEmojiImage.js';
import { findEmojiProp, resolveEmojiResources } from '../../../../../logic/EmojiResources.js';
import { TexasGameRoomDataEmoji } from '../../../../../data/TexasGameRoomDataEmoji.js';
import { i18nMgr } from '../../../../../i18n/i18nMgr.js';
import { element } from '../../dom.js';
/** Chat history uses the same CMS resources as seat playback, without audio. */
export class ChatEmojiView {
  readonly root = componentBox(element('div','mx-chat-emoji-layer'),viewConfig);
  private active = new Map<HTMLElement, {key:string; image:RemoteEmojiImage}>();
  private enabled = false;
  private dead = false;
  private unbind: () => void;
  constructor(private list:HTMLElement, private data:TexasGameRoomDataEmoji) {
    this.unbind = data.on(TexasGameRoomDataEmoji.PROP_LIST_CHANGE, this.onProps);
    i18nMgr.register(this);
  }
  private onProps = () => { if (this.enabled) this.sync(); };
  refreshLanguage():void { if (this.enabled && !this.dead) this.sync(); }
  sync():void {
    if (this.dead) return;
    this.enabled = true;
    const slots = [...this.list.querySelectorAll<HTMLElement>('[data-chat-emoji]')];
    for (const [node, item] of this.active) if (!slots.includes(node)) { item.image.destroy(); this.active.delete(node); }
    for (const node of slots) {
      const prop = findEmojiProp(this.data.propList, {type:Number(node.dataset.chatEmoji), propCode:node.dataset.chatEmojiCode});
      const resources = resolveEmojiResources(prop?.langConfig, i18nMgr.getResourceLocale());
      const key = JSON.stringify(resources?.animationUrls ?? []);
      if (this.active.get(node)?.key === key) continue;
      this.active.get(node)?.image.destroy(); this.active.delete(node);
      node.textContent = i18nMgr.Get('UITexas_mainmenu_emoji', [], '表情');
      if (!resources) continue;
      const image = new RemoteEmojiImage(element('img', 'mx-remote-emoji-image'));
      this.active.set(node, {key, image}); node.replaceChildren(image.image);
      image.load(resources.animationUrls, () => {}, () => {
        if (!this.dead && this.active.get(node)?.image === image) node.textContent = i18nMgr.Get('UITexas_mainmenu_emoji', [], '表情');
      });
    }
  }
  clear():void { this.enabled = false; this.active.forEach(item => item.image.destroy()); this.active.clear(); }
  destroy():void { this.dead = true; this.clear(); this.unbind(); this.root.remove(); }
}
