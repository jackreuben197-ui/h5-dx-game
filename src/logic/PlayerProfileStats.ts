import type { PlayerProfile } from '../core/PlayerProfile.js';

type Stats = NonNullable<PlayerProfile['stats']>;
export type PlayerProfileStatsResponse = Omit<Stats, 'room_data' | 'mtt_room_data'> & {
    room_data?: Stats['room_data'] | NonNullable<Stats['room_data']>[];
    mtt_room_data?: Stats['mtt_room_data'] | NonNullable<Stats['mtt_room_data']>[];
};

/** combine/25 returns arrays on H5; older clients also receive single objects. */
export function playerProfileStats(value?: PlayerProfileStatsResponse): PlayerProfile['stats'] {
    if (!value) return undefined;
    const first = <T>(row: T | T[] | undefined): T | undefined => Array.isArray(row) ? row[0] : row;
    return {...value, room_data: first(value.room_data), mtt_room_data: first(value.mtt_room_data)};
}

/** API rates are percentages except the table's per-mille pool_rate. */
export function playerProfileMetrics(stats?: PlayerProfile['stats'], durationLabels = {minutes: '{0} min', hours: '{0} h'}) {
    const room = stats?.room_data;
    const valid = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value);
    const count = (value: number | null | undefined) => valid(value) ? String(value) : '—';
    const percent = (value: number | null | undefined, divisor = 1) => valid(value) ? `${Number((value / divisor).toFixed(1))}%` : '—';
    const duration = room?.user_play_duration_total;
    const seconds = valid(duration) ? Math.max(0, duration) : undefined;
    // Positive sub-minute play counts as one minute; full minutes/hours round down.
    const totalDuration = seconds === undefined ? '—' : seconds >= 3600
        ? durationLabels.hours.replace('{0}', String(Math.floor(seconds / 3600)))
        : durationLabels.minutes.replace('{0}', String(seconds > 0 ? Math.max(1, Math.floor(seconds / 60)) : 0));
    return {
        totalGames: count(room?.total_game_cnt),
        totalHands: count(room?.total_hand),
        totalDuration,
        longVpip: percent(room?.long_vpip_rate),
        shortVpip: percent(room?.short_vpip_rate),
        preflopRaise: percent(room?.preflop_raise_rate),
        aggressionFactor: valid(room?.aggression_factor) ? room.aggression_factor.toFixed(1) : '—',
        wins: percent(room?.wins),
        tableVpip: stats?.room_total_hand === 0 ? '—' : percent(stats?.pool_rate, 10),
        fold: percent(room?.fold_rate),
        showdown: percent(room?.showdown_rate),
        showdownWin: percent(room?.showdown_win_rate),
    };
}
