import config from './config.json';
import { renderedTableAppearance, tableAppearanceFor } from '../../appearance/TableAppearanceContext.js';
import { cardBacks } from '../../appearance/TableSkin.js';
import settings from '../../../../../data/TexasGamePersonalSettings.js';
import { i18nLabel } from '../../../../../i18n/i18nLabel.js';
import { i18nMgr } from '../../../../../i18n/i18nMgr.js';
import type { CardEmphasis } from '../../../../../core/Settlement.js';
import { SpriteAtlas } from '../../SpriteAtlas.js';
import { element } from '../../dom.js';
const ranks = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
const suits = ['♠','♥','♣','♦'];
export class CardView {
  readonly root = element('span', 'mx-card');
  constructor(value: number, smallBack = false, tableContext?: HTMLElement) { this.root.style.setProperty('--card-width',`${config.w}px`); this.root.style.setProperty('--card-height',`${config.h}px`); this.root.style.aspectRatio=`${config.w}/${config.h}`; CardView.paint(this.root, value, smallBack, undefined, tableContext); }
  static readonly config=config;
  private static faceId(value: number): number {
    const rank = value % 15;
    return Math.floor(value / 15) * 13 + (rank === 14 ? 0 : rank - 1);
  }
  static facePath(value: number, type: number): string | undefined {
    const id = CardView.faceId(value);
    const faces: Record<string, string> = type === 2 ? config.paths.facesAlt : config.paths.faces;
    return faces[String(id)];
  }
  static emphasize(root: HTMLElement, value: number, emphasis: CardEmphasis | undefined, lift: number): void {
    const selected = emphasis?.popup?.includes(value) ?? false;
    root.classList.toggle('mx-card-dimmed', emphasis?.popup !== undefined && !selected);
    root.classList.toggle('mx-card-popped', selected);
    root.style.setProperty('--card-lift', `${-lift}px`);
    let glow = root.querySelector<HTMLElement>('.mx-card-highlight');
    if (!glow) { glow=element('span','mx-card-highlight');SpriteAtlas.paint(glow,config.paths.highlight);root.append(glow); }
    glow.hidden = !emphasis?.highlight?.includes(value);
  }
  static paint(root: HTMLElement, value: number, smallBack = false, type?: number, tableContext = root): void {
    if(type!==undefined)root.dataset.cardPreview=String(type);
    const preferences=tableAppearanceFor(tableContext)??settings;
    type=Number(root.dataset.cardPreview)||preferences.tableCardType;
    root.dataset.smallBack = String(smallBack);
    root.dataset.cardValue = String(value);
    // A flight node may be reused for a back. Never retain a previous reveal.
    if (root.hasAttribute('data-face-label')) {
      delete root.dataset.faceLabel;
      delete root.dataset.faceSuit;
      root.style.removeProperty('--card-base-face');
      root.style.removeProperty('--card-face-position');
    }
    if (value === 0) {
      const back=renderedTableAppearance(tableContext,preferences).cardBack;
      root.dataset.cardBack = back;
      if(back==='original')SpriteAtlas.paint(root, smallBack ? config.paths.smallBack : config.paths.back);
      else {root.style.backgroundImage=`url("${cardBacks[back]}")`;root.style.backgroundSize='100% 100%';root.style.backgroundPosition='center';}
      i18nLabel.bind(root, () => i18nMgr.Get("MX_CardBack", [], "牌背"), 'aria-label');
      return;
    }
    const rank = value % 15;
    const id = CardView.faceId(value);
    const path = CardView.facePath(value, type);
    if (!path) return;
    if (id >= 0 && id < 52) {
      root.style.setProperty('--card-face-position', `${(id % 13) * 100 / 12}% ${Math.floor(id / 13) * 100 / 3}%`);
    }
    SpriteAtlas.paint(root, path);
    if (id >= 0 && id < 52 && rank >= 2 && Number.isInteger(value)) {
      const suit = Math.floor(id / 13);
      root.dataset.faceLabel = `${ranks[id % 13]}\n${suits[suit]}`;
      root.dataset.faceSuit = String(suit);
      const style = root.style;
      style.setProperty('--card-base-face', `${style.backgroundImage} ${style.backgroundPosition} / ${style.backgroundSize} no-repeat`);
    }
    i18nLabel.bind(root, () => value === 0 ? i18nMgr.Get("MX_CardBack", [], "牌背") : `${[i18nMgr.Get("UIIcon_Text", [], "黑桃"), i18nMgr.Get("MX_Hearts", [], "红桃"), i18nMgr.Get("UIIcon_Text3", [], "梅花"), i18nMgr.Get("MX_Diamonds", [], "方块")][Math.floor(value / 15)]}${rank}`, 'aria-label');
  }
}
