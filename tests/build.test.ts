import { describe, expect, it } from 'vitest';
import { BY_HEART_SLOT, buildSet, seededRng, type Candidate } from '../src/builder/build';
import { groupPlaylists, recentPlaylistIds } from '../src/spotify/playlists';

const MIN = 60_000;
const c = (id: string, mins: number, coverage: Candidate['coverage'] = 'synced', tag?: Candidate['tag']): Candidate => ({
  id, title: id, artist: 'A', durationMs: mins * MIN, coverage, tag,
});

describe('buildSet rules', () => {
  const pool = [c('a', 3), c('b', 3), c('c', 2.5), c('d', 3.5), c('e', 2.8), c('f', 3.2), c('h', 2.5, 'plain', 'byheart')];

  it('puts only synced songs in lyric slots and a by-heart song in slot 3', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const r = buildSet(pool, { targetMs: 14 * MIN, rng: seededRng(seed) });
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      r.set.picks.forEach((p, i) => {
        if (i === BY_HEART_SLOT) expect(p.tag).toBe('byheart');
        else expect(p.coverage).toBe('synced');
      });
      expect(new Set(r.set.picks.map((p) => p.id)).size).toBe(5);
      expect(r.set.guessedByHeart).toBe(false);
    }
  });

  it('gets close to the target length', () => {
    const r = buildSet(pool, { targetMs: 14 * MIN, rng: seededRng(7) });
    expect(r.ok && Math.abs(r.set.totalMs - 14 * MIN)).toBeLessThanOrEqual(30_000);
  });

  it('shuffles: different seeds give different sets', () => {
    const big = Array.from({ length: 20 }, (_, i) => c(`s${i}`, 2.5 + (i % 5) * 0.2));
    const sets = new Set(
      [1, 2, 3, 4, 5].map((s) => {
        const r = buildSet(big, { targetMs: 14 * MIN, rng: seededRng(s) });
        return r.ok ? r.set.picks.map((p) => p.id).join() : '';
      }),
    );
    expect(sets.size).toBeGreaterThan(1);
  });

  it('avoids songs from recent showers', () => {
    const big = Array.from({ length: 12 }, (_, i) => c(`s${i}`, 2.8));
    const avoid = new Set(['s0', 's1', 's2', 's3', 's4']);
    for (let seed = 1; seed <= 20; seed++) {
      const r = buildSet(big, { targetMs: 14 * MIN, avoidIds: avoid, rng: seededRng(seed) });
      expect(r.ok && r.set.picks.some((p) => avoid.has(p.id))).toBe(false);
      expect(r.ok && r.set.reusedRecent).toBe(false);
    }
  });

  it('reuses recent songs (and says so) when there are not enough fresh ones', () => {
    const small = [c('a', 3), c('b', 3), c('c', 3), c('d', 3), c('e', 3)];
    const r = buildSet(small, { targetMs: 14 * MIN, avoidIds: new Set(['a']), rng: seededRng(1) });
    expect(r.ok && r.set.reusedRecent).toBe(true);
  });

  it('guesses an untagged by-heart song (preferring synced) when none are tagged', () => {
    const r = buildSet([c('a', 3), c('b', 3), c('c', 3), c('d', 3), c('e', 3), c('x', 3, 'missing')], {
      targetMs: 15 * MIN,
      rng: seededRng(3),
    });
    expect(r.ok && r.set.guessedByHeart).toBe(true);
    expect(r.ok && r.set.picks[BY_HEART_SLOT].coverage).toBe('synced');
  });

  it('never puts a by-heart-tagged song in a lyric slot', () => {
    const r = buildSet([c('a', 3), c('b', 3), c('c', 3), c('d', 3, 'synced', 'byheart'), c('e', 3, 'synced', 'byheart')], {
      targetMs: 15 * MIN,
      rng: seededRng(1),
    });
    expect(r.ok).toBe(false); // only 3 lyric-eligible songs
  });

  it('explains when there are too few synced songs', () => {
    const r = buildSet([c('a', 3), c('b', 3, 'plain'), c('c', 3, 'missing'), c('d', 3), c('e', 3, 'plain')], { targetMs: 14 * MIN });
    expect(r).toEqual({ ok: false, reason: 'Only 2 songs here have synced lyrics; a set needs 4 plus a by-heart song.' });
  });

  it('ignores duplicate songs in the source playlist', () => {
    const r = buildSet([c('a', 3), c('a', 3), c('b', 3), c('c', 3), c('d', 3)], { targetMs: 14 * MIN });
    expect(r.ok).toBe(false);
  });
});

describe('playlist chooser grouping', () => {
  it('extracts recent playlist ids, newest first, once each', () => {
    expect(
      recentPlaylistIds([
        { context: { type: 'playlist', uri: 'spotify:playlist:p2' } },
        { context: { type: 'album', uri: 'spotify:album:x' } },
        { context: null },
        { context: { type: 'playlist', uri: 'spotify:playlist:p1' } },
        { context: { type: 'playlist', uri: 'spotify:playlist:p2' } },
      ]),
    ).toEqual(['p2', 'p1']);
  });

  it('groups into recent / others / unreadable and counts unnameable mixes', () => {
    const all = [
      { id: 'p1', name: 'Zed', readable: true, count: 10 },
      { id: 'p2', name: 'Alpha', readable: true, count: 5 },
      { id: 'p3', name: 'Beta', readable: true, count: 7 },
      { id: 'dm', name: 'Daily Mix 1', readable: false, count: 50 },
    ];
    const g = groupPlaylists(all, ['p1', 'mix-not-in-library', 'dm']);
    expect(g.recent.map((p) => p.id)).toEqual(['p1']);
    expect(g.others.map((p) => p.name)).toEqual(['Alpha', 'Beta']);
    expect(g.unreadable.map((p) => p.id)).toEqual(['dm']);
    expect(g.hiddenRecentCount).toBe(1);
  });
});
