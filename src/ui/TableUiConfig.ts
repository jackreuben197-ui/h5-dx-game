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
  readonly solidFeltUrl?: string;
  feltSurface?(appearance: Readonly<TableAppearance>): string;
  applyPotTint?(style: CSSStyleDeclaration, feltColor: string): void;
  readonly forcedFeltByLayout?: Readonly<Partial<Record<TableLayoutId, string>>>;
  nameKey?(id: number): string | undefined;
  image(id: number): string | undefined;
  updateRimLight?(table: HTMLElement, desk: number, image: string | undefined, actor: HTMLElement | null, mine: boolean): void;
  thumbnail(id: number): string | undefined;
}

export function selectedSolidFelt(appearance: Readonly<TableAppearance>, catalog?: StaticDeskCatalog): string | undefined {
  return catalog?.forcedFeltByLayout?.[appearance.layout] ?? (appearance.style === 'solid' ? catalog?.solidFeltUrl : undefined);
}

export const legacyDeskIds = Array.from({ length: 14 }, (_, index) => index + 1);

export function selectedDeskId(saved: number, catalog?: StaticDeskCatalog): number {
  const ids = catalog?.ids ?? legacyDeskIds;
  return ids.includes(saved) ? saved : ids[0] ?? 1;
}

/** Product UI implementations consume the shared MX layout preference. */
export interface TableUiConfig {
  createLayout(preference: TableLayoutId): TableLayout;
  positionTopBet?(table: HTMLElement, pot: HTMLElement): void;
  /** True while the seat is moving and its board clearance needs another frame. */
  positionDealer?(table: HTMLElement, count: number, bottomSeat: number, dual: boolean, gameType: number): boolean;
  animatePotCollection?: boolean;
  chatOverlaySetting?: boolean;
  remoteMediaSettings?: boolean;
  avatarWinnerBadge?: boolean;
  chipArt?(amount: number, bigBlind: number, kind: 'bet' | 'pool'): string;
  synchronizedRoundMotion?: boolean;
  tableSounds?: Readonly<Partial<Record<'deal' | 'boardDeal' | 'fold' | 'allin' | 'chips' | 'call' | 'raise' | 'smallBlind' | 'bigBlind' | 'myWin' | 'otherWin' | 'collectPot', string>>>;
  profileProps?: ReadonlyArray<readonly [number, string]>;
  profilePropIcons?: Readonly<Partial<Record<string, string>>>;
  loadingArt?: { portrait: string; wide: string; track: string; fill: string };
  guideArt?: {
    squidResult: string;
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
