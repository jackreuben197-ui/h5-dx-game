import type { TableSnapshot } from '../core/types.js';
export interface SeatPlacement {
  styles?: Record<string,string>;
  x: number;
  y: number;
  /** Operation anchor retained when the avatar moves relative to its hand. */
  controlsY?: number;
  scale: number;
  edge: string;
  cardsX: number;
  cardsY: number;
  cardScale: number;
  handSpread?: number;
  /** Left edge of the centered spectator hand, relative to the avatar center. */
  spectatorHandLeft?: number;
  /** With a custom spread, the back-card group ends at (cardsX, cardsY). */
  backHandSpread?: number;
  betX: number;
  lowerSideBet?: boolean;
  betY: number;
  betIconX: number;
  /** Side rows grow toward the felt, keeping their avatar-facing edge fixed. */
  betAnchor?: 'left' | 'right' | 'center';
  dealerX: number;
  dealerY: number;
  /** Table half, independent of whether this seat belongs to the top/bottom edge. */
  microphoneSide?: 'left' | 'right';
}
export interface LayoutPoint { x: number; y: number; scale?: number; }
export interface LayoutContentOptions { seated?: boolean; dual: boolean; boardSize: number; jackpotHeight: number; textSize?: number; }
export interface LayoutContent {
  board: LayoutPoint; secondBoard: LayoutPoint; total: LayoutPoint; pool: LayoutPoint; info: LayoutPoint;
  styles: Record<string, string>;
}
export interface LayoutControls { scale?: number; styles: Record<string, string>; }
/** UI geometry only. Implementations have no DOM, requests, subscriptions or game mutations.
 * Stage coordinates use unit scaling; control coordinates/styles use CSS pixels.
 */
export interface TableLayout {
  readonly id: string;
  bettingLayout?: import('../data/TexasGamePersonalSettings.js').BettingLayoutId;
  readonly compactRoomInfo: boolean;
  /** Render action bubbles above table controls while keeping their seat coordinates. */
  readonly elevatedActionBubbles?: boolean;
  /** Render bets above the board without raising the rest of each seat. */
  readonly elevatedBets?: boolean;
  readonly unit: number;
  readonly width: number;
  readonly height: number;
  readonly suggest: number;
  readonly menuScale: number;
  readonly landscape: boolean;
  readonly origin: { x: number; y: number };
  resize(width: number, height: number, landscape: boolean, viewportBottom?: number): void;
  positions(state: TableSnapshot, publicCardScale?: number): Map<number, SeatPlacement>;
  content(options: LayoutContentOptions): LayoutContent;
  controls(state: TableSnapshot, buttonSize: number): LayoutControls;
}
