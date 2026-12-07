import { describe, expect, it } from 'vitest';
import { Director } from '../src/director';
import type { NowPlaying } from '../src/playback/types';
import type { Session } from '../src/session';

const DUR = 60_000;
const np = (id: string, progressMs: number, isPlaying = true, kind: NowPlaying['kind'] = 'track'): NowPlaying => ({
  kind, trackId: id, title: id.toUpperCase(), artist: 'A', primaryArtist: 'A', album: '', durationMs: DUR, progressMs, isPlaying, isLocal: false,
});
const SET = ['s1', 's2', 's3', 's4', 's5'];
const slotOf = (n: NowPlaying | null) => (n ? SET.indexOf(n.trackId ?? '') : -1);

/** Drives a director with polls every `step` ms while a track plays. */
function harness() {
  const ended: Session[] = [];
  const d = new Director({}, [], (s) => ended.push(s));
  let now = 1_000_000;
  const see = (n: NowPlaying | null) => d.observe({ np: n, slotIndex: slotOf(n), setSize: 5, now });
  const decide = (n: NowPlaying | null, posMs: number, extra: Partial<Parameters<Director['decide']>[0]> = {}) =>
    d.decide({ np: n, posMs, now, byHeartSlot: false, lyrics: 'synced', ...extra });
  /** Play `id` from `from` to `to` ms, polling every 2.5s. */
  const play = (id: string, from = 0, to = DUR) => {
    for (let p = from; p <= to; p += 2500) {
      see(np(id, Math.min(p, DUR)));
      now += 2500;
    }
  };
  return { d, ended, see, decide, play, tick: (ms: number) => (now += ms), get now() { return now; } };
}

describe('Director screens', () => {
  it('is idle with nothing playing, or for ads', () => {
    const h = harness();
    h.see(null);
    expect(h.decide(null, 0)).toBe('idle');
    expect(h.decide(np('x', 0, true, 'ad'), 0)).toBe('idle');
  });

  it('shows Up next for the first 3s of a new set track, then sings', () => {
    const h = harness();
    const n = np('s2', 200);
    h.see(n);
    expect(h.decide(n, 200)).toBe('upnext');
    expect(h.decide(n, 2999)).toBe('upnext');
    expect(h.decide(n, 3000)).toBe('singing');
    expect(h.decide(n, 100)).toBe('singing'); // doesn't come back
  });

  it('no Up next for tracks outside the set, or when joining mid-song', () => {
    const h = harness();
    h.see(np('other', 0));
    expect(h.decide(np('other', 0), 0)).toBe('singing');
    h.see(np('s3', 40_000));
    expect(h.decide(np('s3', 40_000), 40_000)).toBe('singing');
  });

  it('goes By heart for the by-heart slot and for songs without synced lyrics', () => {
    const h = harness();
    const n = np('other', 10_000);
    h.see(n);
    expect(h.decide(n, 10_000, { byHeartSlot: true })).toBe('byheart');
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
  it('runs a full set into the tally, then idles', () => {
    const h = harness();
    for (const id of SET) h.play(id);
    h.see(null);
    expect(h.ended).toHaveLength(1);
    const s = h.ended[0];
    expect(s.completedSet).toBe(true);
    expect(s.tracks.map((t) => [t.slot, t.outcome])).toEqual([
      [1, 'completed'], [2, 'completed'], [3, 'completed'], [4, 'completed'], [5, 'completed'],
    ]);
    expect(h.decide(null, 0)).toBe('tally');
    expect(h.d.tally!.stats.songs).toBe(5);
    h.tick(120_001);
    expect(h.decide(null, 0)).toBe('idle');
  });

  it('marks skips and counts retakes (restart from anywhere, including the phone)', () => {
    const h = harness();
    h.play('s1', 0, 20_000); // skipped at ~20s
    h.play('s2', 0, 30_000);
    h.play('s2', 0, DUR); // restart → retake
    h.play('s3');
    h.play('s4');
    h.play('s5');
    h.see(null);
    const s = h.ended[0];
    expect(s.tracks[0].outcome).toBe('skipped');
    expect(s.tracks[1].restarts).toBe(1);
    expect(h.d.tally!.stats.retakes).toBe(1);
    expect(h.d.tally!.stats.retakeSong).toBe('S2');
  });

  it('ends when a skip off the closer happens, as long as the closer got near its end', () => {
    const h = harness();
    h.play('s5', 0, 55_000);
    h.see(np('other', 0));
    expect(h.ended[0]?.completedSet).toBe(true);
  });

  it('idles out a half-finished shower without a tally', () => {
    const h = harness();
    h.play('s1');
    h.play('s2', 0, 20_000);
    h.see(null);
    h.tick(119_000);
    h.see(null);
    expect(h.ended).toHaveLength(0);
    h.tick(2_000);
    h.see(null);
    expect(h.ended).toHaveLength(1);
    expect(h.ended[0].completedSet).toBe(false);
    expect(h.decide(null, 0)).toBe('idle');
  });

  it('shows a tally when idling out after reaching the closer', () => {
    const h = harness();
    h.play('s4');
    h.play('s5', 0, 20_000);
    h.see(np('s5', 22_000, false));
    h.tick(121_000);
    h.see(np('s5', 22_000, false));
    expect(h.ended[0].completedSet).toBe(false);
    expect(h.decide(np('s5', 22_000, false), 22_000)).toBe('tally');
  });

  it('only a set track starts a session', () => {
    const h = harness();
    h.play('other');
    h.see(null);
    h.tick(200_000);
    h.see(null);
    expect(h.ended).toHaveLength(0);
  });

  it('reports played slots for the set list', () => {
    const h = harness();
    h.play('s1');
    h.play('s2', 0, 10_000);
    h.see(np('s3', 0));
    expect([...h.d.playedSlots()].sort()).toEqual([0, 1]);
  });
});
