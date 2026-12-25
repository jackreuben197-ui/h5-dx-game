import type { TableSnapshot } from '../../../../core/types.js';
import type { LayoutControls, TableLayout } from '../../../../ui/TableLayout.js';

// Keep only the last geometry inputs, never a player or a hand snapshot.
// LayoutOriginal/Profile reserve the entire board band from the flop onwards.
export class TableGeometry {
  private layout?: TableLayout;
  private mode?: TableLayout['bettingLayout'];
  private boardSize = 0;
  private buttonSize = 0;
  private seats = 0;
  private mine = 0;
  private game?: TableSnapshot['gameType'];
  private board = false;
  private dual = false;
  private readonly players: { seat: number; count: number; face: boolean; winner: boolean }[] = [];

  invalidate(): void { this.layout = undefined; }

  update(layout: TableLayout, state: TableSnapshot, boardSize: number, buttonSize: number): boolean {
    const board = !!state.community?.length, dual = !!state.secondCommunity?.length;
    let changed = this.layout !== layout || this.mode !== layout.bettingLayout ||
      this.boardSize !== boardSize || this.buttonSize !== buttonSize ||
      this.seats !== state.seatCount || this.mine !== state.mySeat || this.game !== state.gameType ||
      this.board !== board || this.dual !== dual;
    let i = 0;
    for (const player of state.players) {
      // Count and face visibility affect the strip width and anchor. Classic
      // moves the dealer below the winner's result, even with identical cards.
      const face = player.cards.some(isFaceUp);
      const winner = layout.id === 'classic' && !!player.settlement?.win;
      const last = this.players[i];
      if (last?.seat !== player.seat || last.count !== player.cards.length ||
          last.face !== face || last.winner !== winner) {
        this.players[i] = { seat: player.seat, count: player.cards.length, face, winner };
        changed = true;
      }
      i++;
    }
    if (i !== this.players.length) {
      this.players.length = i;
      changed = true;
    }
    this.layout = layout;
    this.mode = layout.bettingLayout;
    this.boardSize = boardSize;
    this.buttonSize = buttonSize;
    this.seats = state.seatCount;
    this.mine = state.mySeat;
    this.game = state.gameType;
    this.board = board;
    this.dual = dual;
    return changed;
  }
}

function isFaceUp(card: number): boolean { return card > 0; }

export function sameControlLayout(previous: LayoutControls | undefined, next: LayoutControls): boolean {
  if (!previous || previous.scale !== next.scale) return false;
  for (const key in previous.styles) if (previous.styles[key] !== next.styles[key]) return false;
  for (const key in next.styles) if (!(key in previous.styles)) return false;
  return true;
}
