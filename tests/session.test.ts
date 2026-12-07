import { describe, expect, it } from 'vitest';
import { computeTally, startOfWeek, streaks, type Session } from '../src/session';

const at = (y: number, m: number, d: number, h = 8) => new Date(y, m - 1, d, h).getTime();

function session(start: number, songs: [string, 'completed' | 'skipped', number?][], minutes = 14): Session {
  return {
    id: String(start),
    startedAt: start,
    endedAt: start + minutes * 60_000,
    updatedAt: start + minutes * 60_000,
    tracks: songs.map(([id, outcome, restarts = 0]) => ({
      trackId: id, title: id.toUpperCase(), artist: 'A', startedAt: start, endedAt: start, outcome, restarts,
    })),
  };
}

describe('streaks', () => {
  it('counts consecutive days ending today, and the longest run', () => {
    const days = [at(2026, 12, 1), at(2026, 12, 2), at(2026, 12, 3), at(2026, 12, 5), at(2026, 12, 6), at(2026, 12, 6, 20), at(2026, 12, 7)];
    expect(streaks(days, at(2026, 12, 7, 9))).toEqual({ current: 3, longest: 3 });
  });
  it('is 0 when there was no shower today', () => {
    expect(streaks([at(2026, 12, 5)], at(2026, 12, 7)).current).toBe(0);
  });
  it('crosses month boundaries', () => {
    expect(streaks([at(2026, 11, 30), at(2026, 12, 1)], at(2026, 12, 1)).current).toBe(2);
  });
});

describe('startOfWeek', () => {
  it('is Monday 00:00 local', () => {
    // 2026-12-07 is a Monday; the 13th is a Sunday.
    expect(startOfWeek(at(2026, 12, 13, 22))).toBe(new Date(2026, 11, 7).getTime());
    expect(startOfWeek(at(2026, 12, 7, 0))).toBe(new Date(2026, 11, 7).getTime());
  });
});

describe('computeTally', () => {
  it('summarises the shower against history', () => {
    const today = at(2026, 12, 9);
    const prevMonth = session(at(2026, 11, 28), [['a', 'completed'], ['a', 'completed']]);
    const mon = session(at(2026, 12, 7), [['a', 'completed'], ['b', 'completed'], ['c', 'skipped']]);
    const tue = session(at(2026, 12, 8), [['b', 'completed'], ['d', 'completed']]);
    const now = session(today, [['a', 'completed'], ['b', 'completed', 2], ['e', 'completed', 1]], 14 + 52 / 60);
    const t = computeTally(now, [prevMonth, mon, tue, now], now.endedAt!);
    expect(t.songs).toBe(3);
    expect(t.skipped).toBe(0);
    expect(Math.round(t.durationMs / 1000)).toBe(14 * 60 + 52);
    expect(t.retakes).toBe(3);
    expect(t.retakeSong).toBe('B');
    expect(t.streakDays).toBe(3);
    expect(t.songsThisWeek).toBe(7); // skipped 'c' excluded
    expect(t.distinctThisWeek).toBe(4);
    expect(t.topThisMonth).toEqual([
      { title: 'B', count: 3 },
      { title: 'A', count: 2 },
      { title: 'D', count: 1 },
    ]);
  });

  it('works for the very first shower', () => {
    const s = session(at(2026, 12, 7), [['a', 'completed']], 3);
    const t = computeTally(s, [], s.endedAt!);
    expect(t).toMatchObject({ songs: 1, streakDays: 1, longestStreakDays: 1, songsThisWeek: 1, retakes: 0, retakeSong: null });
  });
});
