import { style1 } from '../style1/index.js';
import { createFishbaseLayout } from './layout.js';
import type { UiSkin } from '../../ui/UiSkin.js';
import { TexasGamePersonalSettings } from '../../data/TexasGamePersonalSettings.js';
import { NEX_CARD_BACKS } from '../../config/AppearanceConfig.js';
import { resolveFishbaseDesks, type FishbaseDeskOverrides } from './desks.js';
import { fishEffects } from './effects.js';
import { fishbaseChipArt } from './chips.js';
import { positionTopBet } from './topBet.js';
import { positionDealer } from './dealer.js';
import { fishbaseFeltPalette } from './feltPalette.js';
import { FaceDecks } from './FaceDecks.js';
import './table.css';
import './table-icons.css';
import './betting.css';
import './raise-slider.css';
import './seats.css';
import './dialog-controls.css';
import './diamond-purchase.css';
import './effects.css';
import './loading.css';
import './table-art.css';
import './history.css';

const chipThrow = new URL('./audio/chips-handle-6.m4a', import.meta.url).href;

/** A derived skin inherits every numbered desk except its explicit replacements. */
export function createFishbaseSkin(name: string, overrides: FishbaseDeskOverrides = {}): UiSkin {
  return {
    getBrand: style1.getBrand,
    createClient(container, options) {
      const catalog = resolveFishbaseDesks(container, overrides);
      const preferences = options.preferences ?? new TexasGamePersonalSettings();
      preferences.setFeltPalette(fishbaseFeltPalette);
      preferences.allowOriginalDisplaySizes = true;
      preferences.originalCardBackPreview = new URL('./cards/back.png', import.meta.url).href;
      preferences.setFeaturedCardBacks(NEX_CARD_BACKS);
      preferences.setDefaultDesk(catalog.ids[0]);
      let faces: FaceDecks | undefined;
      // The shared preload can finish before the first room is entered.
      let baseUrls: readonly string[] = [];
      const client = style1.createClient(container, {
        ...options,
        onState(state) {
          if (state.phase === 'loading' && !faces) {
            faces = new FaceDecks(client.element, preferences);
            faces.retain(baseUrls);
          }
          if (state.phase === 'hidden' || state.phase === 'error' || state.phase === 'destroyed') {
            faces?.destroy();
            faces = undefined;
          }
          options.onState?.(state);
        },
        minimumLoadingMs: options.minimumLoadingMs ?? 2000,
        preferences,
        ui: {
          faceImageStats: () => faces?.stats(),
          retainFaceImages: urls => {
            baseUrls = urls;
            faces?.retain(urls);
          },
          prepareDeckPreviews: () => { faces?.ensure(0); faces?.ensure(1); },
          createLayout: id => createFishbaseLayout(id, preferences.appearance.chipStyle),
          effects: fishEffects,
          profilePropIcons: {
            money_Button: new URL('../style1/resources/raw/ui/playerProp4.png', import.meta.url).href,
            touch_Button: new URL('../style1/resources/raw/ui/playerProp2.png', import.meta.url).href,
          },
          animatePotCollection: true,
          synchronizedRoundMotion: true,
          sliderAllInLabel: 'ALL IN',
          chipArt: fishbaseChipArt,
          chatOverlaySetting: true,
          avatarWinnerBadge: true,
          positionTopBet,
          positionDealer,
          tableSounds: {
            sliderTick: new URL('./audio/raise-tick.wav', import.meta.url).href,
            deal: new URL('./audio/card-slide-4.m4a', import.meta.url).href,
            boardDeal: new URL('./audio/card-slide-4.m4a', import.meta.url).href,
            collectPot: new URL('./audio/chips-pot-gather.m4a', import.meta.url).href,
            fold: new URL('./audio/action-fold-swish.m4a', import.meta.url).href,
            allin: new URL('./audio/action-allin-online-chip.m4a', import.meta.url).href,
            chips: chipThrow,
            call: chipThrow,
            raise: chipThrow,
            smallBlind: chipThrow,
            bigBlind: chipThrow,
            otherWin: new URL('./audio/sfx_desk_other_win.mp3', import.meta.url).href,
          },
          guideArt: {
            squidJoin: new URL('./seats/table_bg_jkp_pool.png', import.meta.url).href,
            squidStand: new URL('./effects/table/table_bg_stand_up.png', import.meta.url).href,
            squidResult: new URL('./dialogs/guides/squid_over.png', import.meta.url).href,
            squidPages: [
              new URL('./dialogs/guides/squid_dialog_page_1.png', import.meta.url).href,
              new URL('./dialogs/guides/squid_dialog_page_2.png', import.meta.url).href,
              new URL('./dialogs/guides/squid_dialog_page_3.png', import.meta.url).href,
            ],
            previous: new URL('./dialogs/guides/icon_lelft_arrow.png', import.meta.url).href,
            next: new URL('./dialogs/guides/icon_right_arrow.png', import.meta.url).href,
            mushroom: new URL('./dialogs/guides/mushroom.png', import.meta.url).href,
            critical: new URL('./dialogs/guides/criticalhit.png', import.meta.url).href,
          },
          loadingArt: {
            portrait: new URL('./loading/starfield.jpg', import.meta.url).href,
            wide: new URL('./loading/starfield_pc.jpg', import.meta.url).href,
            track: new URL('./loading/barbg.png', import.meta.url).href,
            fill: new URL('./loading/progressbar.png', import.meta.url).href,
            motion: {
              planet: new URL('./loading/planet.png', import.meta.url).href,
              halo: new URL('./loading/orbit_halo.png', import.meta.url).href,
              wordmarkGlow: new URL('./loading/wordmark_glow.png', import.meta.url).href,
              flare: new URL('./loading/bar_flare.png', import.meta.url).href,
            },
            partner: {
              starfield: new URL('./loading/partner/starfield.webp', import.meta.url).href,
              pilot: new URL('./loading/partner/pilot.webp', import.meta.url).href,
              wordmark: new URL('./loading/partner/nex-poker.png', import.meta.url).href,
            },
          },
          staticDesks: catalog,
          ...options.ui,
        },
      });
      client.element.dataset.skinFamily = 'fishbase';
      client.element.toggleAttribute('data-midnight-graphite', !overrides[9]);
      client.element.dataset.skin = name;
      return client;
    },
  };
}

export const fishbase = createFishbaseSkin('fishbase');
