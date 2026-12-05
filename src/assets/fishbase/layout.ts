import type { TableLayoutId } from '../../data/TexasGamePersonalSettings.js';
import { defaultTableUi } from '../style1/table/layouts/DefaultTableUi.js';
import { LayoutBalanced } from '../style1/table/layouts/LayoutBalanced.js';
import { LayoutOval } from '../style1/table/layouts/LayoutOval.js';
import { tableLayouts } from '../style1/table/layouts/TableLayoutProfile.js';

// Design coordinates (440 × 782), clockwise from the local bottom seat.
const eightSeats = [[220,596],[30,438],[30,324],[30,214],[220,166],[410,214],[410,324],[410,438]] as const;

export function createFishbaseLayout(id: TableLayoutId, chipStyle: 'classic' | 'professional' = 'professional') {
  if (id !== 'balanced' && id !== 'oval') return defaultTableUi.createLayout(id);
  const base = tableLayouts[id];
  const profile = {
    ...base,
    anchors: {...base.anchors, 8: eightSeats},
    avatar: id === 'balanced' ? 67 : 53,
    opponentAvatar: id === 'balanced' ? 66 : 65,
    insetSideBets: id === 'balanced' && chipStyle === 'professional',
    emptyAvatar: base.opponentAvatar,
  };
  return id === 'balanced' ? new LayoutBalanced(profile) : new LayoutOval(profile);
}
