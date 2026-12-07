import { describe, expect, it } from 'vitest';
import { Director, type DecideInput } from '../src/director';
import type { NowPlaying } from '../src/playback/types';
import type { Session } from '../src/session';

const DUR = 60_000;
const np = (id: string, progressMs: number, isPlaying = true, kind: NowPlaying['kind'] = 'track'): NowPlaying => ({
  kind, trackId: id, title: id.toUpperCase(), artist: 'A', primaryArtist: 'A', album: '', durationMs: DUR, progressMs, isPlaying, isLocal: false,
});

/** Drives a director with polls every 2.5s while a track plays. */
function harness(history: Session[] = []) {
  const changes: Session[] = [];
  const d = new Director({}, history, (s) => changes.push(structuredClone(s)));
  let now = 1_000_000;
  const see = (n: NowPlaying | null) => d.observe({ np: n, now });
  const decide = (n: NowPlaying | null, posMs: number, extra: Partial<DecideInput> = {}) =>
    d.decide({ np: n, posMs, now, lyrics: 'synced', hasNext: true, lyricsDoneMs: 0, ...extra });
  /** Play `id` from `from` to `to` ms, polling every 2.5s. */
  const play = (id: string, from = 0, to = DUR) => {
    for (let p = from; p <= to; p += 2500) {
      see(np(id, Math.min(p, DUR)));
      now += 2500;
    }
  };
  return { d, changes, see, decide, play, tick: (ms: number) => (now += ms), get now() { return now; } };
}

describe('Director screens', () => {
  it('is idle with nothing playing, or for ads', () => {
    const h = harness();
    h.see(null);
    expect(h.decide(null, 0)).toBe('idle');
    expect(h.decide(np('x', 0, true, 'ad'), 0)).toBe('idle');
  });

  it('sings any song, from the first second', () => {
    const h = harness();
    const n = np('anything', 0);
    h.see(n);
    expect(h.decide(n, 0)).toBe('singing');
  });

  it('shows the Up next card for the last 10s, once the lyrics are done and something is queued', () => {
    const h = harness();
    const n = np('a', 49_000);
    h.see(n);
    expect(h.decide(n, 49_999)).toBe('singing');
    expect(h.decide(n, 50_000)).toBe('upnext');
    expect(h.decide(n, 52_000, { lyricsDoneMs: 55_000 })).toBe('singing'); // last line still being sung
    expect(h.decide(n, 52_000, { hasNext: false })).toBe('singing');
  });

  it('no Up next card while paused, or for very short tracks', () => {
    const h = harness();
    const paused = np('a', 55_000, false);
    h.see(paused);
    expect(h.decide(paused, 55_000)).toBe('singing');
    const short = { ...np('b', 20_000), durationMs: 25_000 };
    h.see(short);
    expect(h.decide(short, 20_000)).toBe('singing');
  });

  it('goes By heart for songs without synced lyrics', () => {
    const h = harness();
    const n = np('other', 10_000);
    h.see(n);
    expect(h.decide(n, 10_000, { lyrics: 'plain' })).toBe('byheart');
    expect(h.decide(n, 10_000, { lyrics: 'none' })).toBe('byheart');
    expect(h.decide(n, 10_000, { lyrics: 'loading' })).toBe('singing');
  });

  it('stays on the song briefly when paused, then idles', () => {
    const h = harness();
    h.see(np('other', 10_000));
    h.tick(2500);
    const paused = np('other', 12_000, false);
    h.see(paused);
    expect(h.decide(paused, 12_000)).toBe('singing');
    h.tick(61_000);
    expect(h.decide(paused, 12_000)).toBe('idle');
  });
});

describe('Director sessions', () => {
  it('starts a shower when anything plays, and logs every song', () => {
    const h = harness();
    h.play('x');
    h.play('y', 0, 20_000);
    h.see(np('z', 0));
    const s = h.d.session!;
    expect(s.tracks.map((t) => [t.trackId, t.outcome])).toEqual([
      ['x', 'completed'],
      ['y', 'skipped'],
      ['z', 'playing'],
    ]);
  });

  it('does not start a shower for a paused song', () => {
    const h = harness();
    h.see(np('x', 30_000, false));
    expect(h.d.session).toBeNull();
    h.see(np('x', 30_000, true));
    expect(h.d.session?.tracks.map((t) => t.trackId)).toEqual(['x']);
  });

  it('counts a jump back to the start as a retake', () => {
    const h = harness();
    h.play('x', 0, 20_000);
    h.see(np('x', 500));
    expect(h.d.session!.tracks[0].restarts).toBe(1);
  });

  it('ends 20s after the queue runs out, with a tally', () => {
    const h = harness();
    h.play('x');
    h.play('y');
    h.see(null);
    h.tick(10_000);
    h.see(null);
    expect(h.d.session).not.toBeNull();
    h.tick(15_000);
    h.see(null);
    expect(h.d.session).toBeNull();
    expect(h.d.history).toHaveLength(1);
    expect(h.d.history[0].tracks.every((t) => t.outcome === 'completed')).toBe(true);
    expect(h.decide(null, 0)).toBe('tally');
    expect(h.d.tally!.stats.songs).toBe(2);
  });

  it('a pause mid-song only ends the shower after 5 minutes', () => {
    const h = harness();
    h.play('x', 0, 20_000);
    h.see(np('x', 20_000, false));
    h.tick(4 * 60_000);
    h.see(np('x', 20_000, false));
    expect(h.d.session).not.toBeNull();
    h.tick(61_000);
    h.see(np('x', 20_000, false));
    expect(h.d.session).toBeNull();
    expect(h.d.history[0].tracks[0].outcome).toBe('skipped');
    expect(h.d.tally).toBeNull(); // nothing sung to the end: no tally
  });

  it('music starting again dismisses the tally and starts a new shower', () => {
    const h = harness();
    h.play('x');
    h.see(null);
    h.tick(30_000);
    h.see(null);
    expect(h.decide(null, 0)).toBe('tally');
    h.see(np('y', 0));
    expect(h.d.tally).toBeNull();
    expect(h.d.session?.tracks.map((t) => t.trackId)).toEqual(['y']);
  });

  it('reports changes for persisting', () => {
    const h = harness();
    h.play('x', 0, 5000);
    h.see(np('y', 0));
    expect(h.changes.length).toBeGreaterThanOrEqual(2);
    expect(h.changes[h.changes.length - 1].tracks.map((t) => t.outcome)).toEqual(['skipped', 'playing']);
  });

  it('restores a recent open session after a reload, closes a stale one', () => {
    const open = (updatedAt: number): Session => ({
      id: 'old', startedAt: updatedAt - 60_000, endedAt: null, updatedAt,
      tracks: [{ trackId: 'x', title: 'X', artist: 'A', startedAt: updatedAt - 60_000, endedAt: null, outcome: 'playing', restarts: 0 }],
    });
    const h = harness();
    h.d.restore(open(h.now - 30_000), h.now);
    expect(h.d.session?.id).toBe('old');
    h.see(np('x', 40_000)); // same song still going: not logged twice
    expect(h.d.session!.tracks).toHaveLength(1);

    const h2 = harness();
    h2.d.restore(open(h2.now - 3_600_000), h2.now);
    expect(h2.d.session).toBeNull();
    expect(h2.d.history[0].endedAt).not.toBeNull();
    expect(h2.d.history[0].tracks[0].outcome).toBe('skipped');
  });
});
