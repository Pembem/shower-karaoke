import { describe, expect, it } from 'vitest';
import type { PlayedTrack, Session } from '../src/session';
import { computeWrapped } from '../src/wrapped';

const at = (y: number, m: number, d: number, h = 8) => new Date(y, m - 1, d, h).getTime();
const tr = (id: string, artist: string, outcome: PlayedTrack['outcome'] = 'completed', restarts = 0): PlayedTrack => ({
  trackId: id, title: id.toUpperCase(), artist, startedAt: 0, endedAt: 0, outcome, restarts,
});
const shower = (start: number, minutes: number, tracks: PlayedTrack[]): Session => ({
  id: String(start), startedAt: start, endedAt: start + minutes * 60_000, updatedAt: start + minutes * 60_000, tracks,
});

describe('computeWrapped', () => {
  // 2026-12-06 is a Sunday.
  const log = [
    shower(at(2025, 12, 31), 10, [tr('old', 'Z')]), // last year: ignored
    shower(at(2026, 12, 4), 12, [tr('a', 'Alpha, Guest'), tr('b', 'Beta', 'skipped', 2)]),
    shower(at(2026, 12, 5), 9, [tr('a', 'Alpha'), tr('c', 'Gamma', 'completed', 1)]),
    shower(at(2026, 12, 6), 20, [tr('a', 'alpha'), tr('b', 'Beta'), tr('c', 'Gamma')]),
    shower(at(2026, 12, 6, 21), 3, [tr('d', 'Delta')]),
    { ...shower(at(2026, 12, 7), 5, [tr('e', 'E', 'playing')]), endedAt: null }, // still open: ignored
  ];

  it('sums the year', () => {
    const w = computeWrapped(log, 2026);
    expect(w).toMatchObject({ year: 2026, showers: 4, songs: 7, distinctSongs: 4, durationMs: 44 * 60_000, longestStreakDays: 3 });
  });

  it('ranks songs and artists (artists by first credit, case-insensitive)', () => {
    const w = computeWrapped(log, 2026);
    expect(w.topSongs[0]).toEqual({ title: 'A', artist: 'Alpha, Guest', count: 3 });
    expect(w.topSongs.map((s) => s.title)).toEqual(['A', 'C', 'B', 'D']);
    expect(w.topArtists).toEqual([
      { artist: 'Alpha', count: 3 },
      { artist: 'Gamma', count: 2 },
      { artist: 'Beta', count: 1 },
    ]);
  });

  it('finds the most retaken song, favourite day and longest shower', () => {
    const w = computeWrapped(log, 2026);
    expect(w.mostRetaken).toEqual({ title: 'B', count: 2 });
    expect(w.favouriteDay).toBe('Sunday');
    expect(w.longestShower).toEqual({ startedAt: at(2026, 12, 6), durationMs: 20 * 60_000, songs: 3 });
  });

  it('no favourite day on a tie', () => {
    const w = computeWrapped([shower(at(2026, 12, 4), 5, []), shower(at(2026, 12, 5), 5, [])], 2026);
    expect(w.favouriteDay).toBeNull();
  });

  it('is empty, not invented, with nothing logged', () => {
    expect(computeWrapped([], 2026)).toMatchObject({
      showers: 0, songs: 0, topSongs: [], topArtists: [], mostRetaken: null, favouriteDay: null, longestShower: null, longestStreakDays: 0,
    });
  });
});
