import { chipLabel } from '../../ChipLabel.js';
import { componentBox } from '../../ComponentBox.js';
import config from './config.json';
import type { SeatState } from '../../../../../data/SeatData.js';
import { ChipFormatter } from '../../../../../logic/ChipFormatter.js';
import type { TableUiConfig } from '../../../../../ui/TableUiConfig.js';
import { element, place } from '../../dom.js';
import { SpriteAtlas } from '../../SpriteAtlas.js';
/** Chip artwork is cropped to its visible bounds and offset outside the rounded frame. */
export class SeatBetView {
  readonly root = componentBox(element('div', 'mx-seat-bet'),config);
  private chip = element('span', 'mx-seat-bet-chip');
  private chipImage = element('span', 'mx-seat-bet-chip-image');
  private label = element('span', 'mx-seat-bet-value');
  private lastAmount = -1;
  private lastBlind = -1;
  constructor(private chipArt?: TableUiConfig['chipArt']) {
    this.root.hidden = true; SpriteAtlas.paint(this.root, config.paths.info); SpriteAtlas.paint(this.chipImage, config.paths.chip);
    const crop=config.layout.chipCrop;
    Object.assign(this.chipImage.style,{left:`${-crop.x/crop.width*100}%`,top:`${-crop.y/crop.height*100}%`,width:`${crop.sourceWidth/crop.width*100}%`,height:`${crop.sourceHeight/crop.height*100}%`});
    if (!chipArt) this.chip.append(this.chipImage);
    this.root.append(this.chip, this.label);
  }
  setChipArt(art: TableUiConfig['chipArt']): void {
    if (this.chipArt === art) return;
    this.chipArt = art;
    this.lastAmount = -1;
    this.chip.replaceChildren(...(art ? [] : [this.chipImage]));
  }
  render(state: SeatState): void {
    const player = state.player;
    const smallBlind = state.smallBlind ?? 0;
    if (this.chipArt && player?.roundBet && (player.roundBet !== this.lastAmount || smallBlind !== this.lastBlind)) {
      this.chip.innerHTML = this.chipArt(player.roundBet, smallBlind * 2, 'bet');
      this.lastAmount = player.roundBet;
      this.lastBlind = smallBlind;
    }
    this.root.classList.toggle('mx-seat-bet-mine',state.mine);
    // Set the new amount before revealing a reused bet node.
    const amount = player?.roundBet ? ChipFormatter.tableAmount(player.roundBet, state.smallBlind, state.showBB) : '';
    chipLabel(this.label, amount);
    this.root.hidden = !player?.roundBet || !!player.folded || !!state.handEnded;
  }
  place(x: number, y: number, iconX: number, anchor:'left'|'right'|'center'='center'): void {
    place(this.root, x, y);
    this.root.dataset.chipSide = iconX > 100 ? 'right' : 'left';
    this.root.dataset.anchor=anchor;
  }
}
