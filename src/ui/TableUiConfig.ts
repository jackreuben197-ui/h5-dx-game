import type { TableLayout } from './TableLayout.js';
import type { TableAppearance, TableLayoutId } from '../data/TexasGamePersonalSettings.js';
export interface StaticDeskArtwork {
  readonly portrait: string;
  readonly wide: string;
  readonly thumbnail: string;
}

export interface StaticDeskCatalog {
  readonly ids: readonly number[];
  readonly solidAfterDeskId?: number;
  readonly limitedDeskIds?: readonly number[];
  readonly solidFeltUrl?: string;
  feltSurface?(appearance: Readonly<TableAppearance>): string;
  applyPotTint?(style: CSSStyleDeclaration, feltColor: string): void;
  readonly forcedFeltByLayout?: Readonly<Partial<Record<TableLayoutId, string>>>;
  nameKey?(id: number): string | undefined;
  image(id: number): string | undefined;
  updateRimLight?(table: HTMLElement, desk: number, image: string | undefined, actor: HTMLElement | null, mine: boolean): void;
  thumbnail(id: number): string | undefined;
}

export function limitedDeskChoice(appearance: Readonly<TableAppearance>, saved: number, catalog?: StaticDeskCatalog): number {
  // Existing preferences have only the general selection. Import a compatible picture on first use.
  const id = appearance.limitedDeskId ?? (appearance.style === 'legacy' ? saved : 0);
  return catalog?.limitedDeskIds?.includes(id) ? id : 0;
}

export function effectiveDeskId(appearance: Readonly<TableAppearance>, saved: number, catalog?: StaticDeskCatalog): number {
  if (catalog?.forcedFeltByLayout?.[appearance.layout]) return limitedDeskChoice(appearance, saved, catalog);
  return appearance.style === 'solid' ? 0 : selectedDeskId(saved, catalog);
}

export function selectedSolidFelt(appearance: Readonly<TableAppearance>, catalog?: StaticDeskCatalog, saved = 0): string | undefined {
  if (effectiveDeskId(appearance, saved, catalog)) return undefined;
  return catalog?.forcedFeltByLayout?.[appearance.layout] ?? catalog?.solidFeltUrl;
}

export const legacyDeskIds = Array.from({ length: 14 }, (_, index) => index + 1);

export function selectedDeskId(saved: number, catalog?: StaticDeskCatalog): number {
  const ids = catalog?.ids ?? legacyDeskIds;
  return ids.includes(saved) ? saved : ids[0] ?? 1;
}

/** Product UI implementations consume the shared MX layout preference. */
export interface TableUiConfig {
  /** Opt in to a distinct warning for the slider's actual all-in step. */
  sliderAllInLabel?: string;
  prepareDeckPreviews?(): void;
  /** Skins with image-independent faces can retain the base deck without blocking entry. */
  retainFaceImages?(urls: readonly string[]): void;
  faceImageStats?(): { count: number; bytes: number } | undefined;
  createLayout(preference: TableLayoutId): TableLayout;
  positionTopBet?(table: HTMLElement, pot: HTMLElement): void;
  /** True while the seat is moving and its board clearance needs another frame. */
  positionDealer?(table: HTMLElement, count: number, bottomSeat: number, dual: boolean, gameType: number): boolean;
  animatePotCollection?: boolean;
  chatOverlaySetting?: boolean;
  avatarWinnerBadge?: boolean;
  chipArt?(amount: number, bigBlind: number, kind: 'bet' | 'pool'): string;
  synchronizedRoundMotion?: boolean;
  tableSounds?: Readonly<Partial<Record<'deal' | 'boardDeal' | 'fold' | 'allin' | 'chips' | 'call' | 'raise' | 'sliderTick' | 'smallBlind' | 'bigBlind' | 'myWin' | 'otherWin' | 'collectPot', string>>>;
  profileProps?: ReadonlyArray<readonly [number, string]>;
  profilePropIcons?: Readonly<Partial<Record<string, string>>>;
  loadingArt?: { portrait: string; wide: string; track: string; fill: string;
    motion?: { planet: string; halo: string; wordmarkGlow: string; flare: string };
    partner?: { starfield: string; pilot: string; wordmark: string } };
  guideArt?: {
    squidResult: string;
    squidJoin?: string;
    squidStand?: string;
    squidPages: readonly [string, string, string];
    previous: string;
    next: string;
    mushroom: string;
    critical: string;
  };
  /** A supplied catalog replaces the numbered legacy desks and their animations. */
  staticDesks?: StaticDeskCatalog;
  effects?: import('./TableEffectArt.js').TableEffectArt;
}
