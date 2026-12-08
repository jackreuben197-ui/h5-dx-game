import type { StaticDeskArtwork } from '../../ui/TableUiConfig.js';
import { applyPotTint, feltSurface } from './feltPalette.js';
import { updateRimLight } from './rimLight.js';

const ids = [
  30, 31, 28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 17, 18, 29,
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
] as const;
export type FishbaseDeskId = (typeof ids)[number];
const nameKeys: Record<FishbaseDeskId, string> = {
  1: 'UIDeskStyle_GreenPattern',
  2: 'UIDeskStyle_GlassGreen',
  3: 'UIDeskStyle_DarkGreen',
  4: 'UIDeskStyle_Bamboo',
  5: 'UIDeskStyle_BluePattern',
  6: 'UIDeskStyle_StarryBlue',
  7: 'UIDeskStyle_DeepBlue',
  8: 'UIDeskStyle_Europe',
  9: 'UIDeskStyle_Black',
  10: 'UIDeskStyle_Night',
  11: 'UIDeskStyle_Graphite',
  12: 'UIDeskStyle_NightGlow',
  13: 'UIDeskStyle_LightGreen',
  14: 'UIDeskStyle_IceBlue',
  15: 'UIDeskStyle_SkyBlue',
  16: 'UIDeskStyle_Purple',
  17: 'Fishbase_Desk_GoldRimClaret',
  18: 'Fishbase_Desk_VelvetClaret',
  19: 'Fishbase_Desk_PineGreen',
  20: 'Fishbase_Desk_GraphiteMist',
  21: 'Fishbase_Desk_MistyBlue',
  22: 'Fishbase_Desk_JadeRipple',
  23: 'Fishbase_Desk_BronzeDunes',
  24: 'Fishbase_Desk_StarVelvet',
  25: 'Fishbase_Desk_WinterLake',
  26: 'Fishbase_Desk_GildedOnyx',
  27: 'Fishbase_Desk_MidnightBlue',
  28: 'Fishbase_Desk_CoralDeep',
  29: 'Fishbase_Desk_CrimsonVelvet',
  30: 'Fishbase_Desk_JadeOnyx',
  31: 'Fishbase_Desk_MeadowGreen',
};
export type FishbaseDeskOverrides = Readonly<Partial<Record<FishbaseDeskId, StaticDeskArtwork>>>;

function asset(id: FishbaseDeskId, variant: 'portrait' | 'wide' | 'thumb'): string {
  // Midnight black uses the graphite weave with a darker surface tint.
  if (id === 9) id = 20;
  return new URL(`./desks/${id}-${variant}.webp`, import.meta.url).href;
}

// Display order can change; artwork and saved preferences use stable IDs.
export const fishbaseDesks = ids.map(id => ({
  id,
  portrait: asset(id, 'portrait'),
  wide: asset(id, 'wide'),
  thumbnail: asset(id, 'thumb'),
}));

export function resolveFishbaseDesks(container: HTMLElement, overrides: FishbaseDeskOverrides) {
  const ovalFelt = new URL('./table/competitive-oval.webp', import.meta.url).href;
  const entries = new Map<number, StaticDeskArtwork>(
    fishbaseDesks.map(desk => [desk.id, overrides[desk.id] ?? desk]),
  );
  return {
    ids,
    solidAfterDeskId: 31,
    limitedDeskIds: [22, 21, 20, 19, 5, 7, 9, 11],
    solidFeltUrl: ovalFelt,
    feltSurface,
    applyPotTint,
    updateRimLight(table: HTMLElement, id: number, image: string | undefined, actor: HTMLElement | null, mine: boolean) {
      updateRimLight(table, id, image === entries.get(id)?.wide, overrides[id as FishbaseDeskId] ? null : actor, mine);
    },
    forcedFeltByLayout: {
      oval: ovalFelt,
      balanced: new URL('./table/balanced-ring.webp', import.meta.url).href,
    },
    nameKey: (id: number) => entries.has(id) ? nameKeys[id as FishbaseDeskId] : undefined,
    image(id: number) {
      const desk = entries.get(id);
      const wide = container.clientHeight > 0 && container.clientWidth / container.clientHeight > 0.75;
      return wide ? desk?.wide : desk?.portrait;
    },
    thumbnail: (id: number) => entries.get(id)?.thumbnail,
  };
}
