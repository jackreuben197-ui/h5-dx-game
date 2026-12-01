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
export function playerProfileMetrics(stats?: PlayerProfile['stats']) {
    const room = stats?.room_data;
    const valid = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value);
    const count = (value: number | null | undefined) => valid(value) ? String(value) : '—';
    const percent = (value: number | null | undefined, divisor = 1) => valid(value) ? `${Number((value / divisor).toFixed(1))}%` : '—';
    const duration = room?.user_play_duration_total;
    const seconds = valid(duration) ? Math.max(0, Math.floor(duration)) : undefined;
    // Keep the table's HH:mm:ss format; total hours do not wrap at 24.
    const totalDuration = seconds === undefined ? '—' : [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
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
