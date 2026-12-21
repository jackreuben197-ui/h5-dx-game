import type { BettingLayoutId } from '../../../../data/TexasGamePersonalSettings.js';
import { element } from '../dom.js';
import { resourceURL } from '../ResourcePath.js';

export interface BettingPreviewAssets {
  heartCornerSm: string;
  heartMainSm: string;
  clubCornerSm: string;
  clubMainSm: string;
  foldOriginal: string;
  heartCornerLg: string;
  heartMainLg: string;
  clubCornerLg: string;
  clubMainLg: string;
  avatar: string;
  foldRound: string;
  foldMixed: string;
}

function img(path: string, className: string): HTMLImageElement {
  const node = element('img', className);
  node.alt = '';
  node.setAttribute('aria-hidden', 'true');
  node.src = resourceURL(path);
  return node;
}

function miniCard(
  suit: 'heart' | 'club',
  cornerPath: string,
  mainPath: string,
): HTMLElement {
  const card = element('span', `mx-bp-card mx-bp-card-${suit}`);
  card.append(
    element('span', 'mx-bp-rank', 'A'),
    img(cornerPath, 'mx-bp-suit-corner'),
    img(mainPath, 'mx-bp-suit-main'),
  );
  return card;
}

/** Miniature schematic preview of each betting layout (Figma 4:689, 98×64 stage inside 118×92 card). */
export class BettingLayoutPreview {
  readonly root = element('span', 'mx-betting-layout-preview');

  constructor(mode: BettingLayoutId, assets: BettingPreviewAssets) {
    this.root.dataset.bettingLayout = mode;
    this.root.setAttribute('aria-hidden', 'true');

    for (let i = 0; i < 5; i++) {
      const dot = element('span', 'mx-bp-dot');
      dot.dataset.slot = String(i);
      this.root.append(dot);
    }

    const cards = element('span', 'mx-bp-cards');
    const small = mode === 'original';
    cards.append(
      miniCard(
        'heart',
        small ? assets.heartCornerSm : assets.heartCornerLg,
        small ? assets.heartMainSm : assets.heartMainLg,
      ),
      miniCard(
        'club',
        small ? assets.clubCornerSm : assets.clubCornerLg,
        small ? assets.clubMainSm : assets.clubMainLg,
      ),
    );
    this.root.append(cards);

    if (!small) {
      const avatar = element('span', 'mx-bp-avatar');
      avatar.append(img(assets.avatar, 'mx-bp-avatar-img'));
      this.root.append(avatar, element('span', 'mx-bp-stack'));
    }

    const fold = element('span', 'mx-bp-fold');
    const foldPath = mode === 'original' ? assets.foldOriginal : mode === 'round' ? assets.foldRound : assets.foldMixed;
    fold.append(img(foldPath, 'mx-bp-fold-img'));
    this.root.append(
      fold,
      element('span', 'mx-bp-raise'),
      element('span', 'mx-bp-call'),
    );
  }
}
