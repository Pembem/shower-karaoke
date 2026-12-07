import { describe, expect, it } from 'vitest';
import { PlaybackClock } from '../src/playback/clock';

const snap = (progressMs: number, isPlaying = true, trackId = 'a', durationMs = 200_000) => ({
  trackId,
  progressMs,
  durationMs,
  isPlaying,
});

describe('PlaybackClock', () => {
  it('interpolates while playing', () => {
    const c = new PlaybackClock();
    c.anchor(snap(10_000), 1000);
    expect(c.position(1000)).toBe(10_000);
    expect(c.position(3500)).toBe(12_500);
  });

  it('holds still while paused', () => {
    const c = new PlaybackClock();
    c.anchor(snap(10_000, false), 1000);
    expect(c.position(9000)).toBe(10_000);
  });

  it('clamps to the track duration', () => {
    const c = new PlaybackClock();
    c.anchor(snap(199_000, true, 'a', 200_000), 0);
    expect(c.position(10_000)).toBe(200_000);
  });

  it('honours a playback rate (mock fast-forward)', () => {
    const c = new PlaybackClock({ rate: 4 });
    c.anchor(snap(0), 0);
    expect(c.position(1000)).toBe(4000);
  });

  it('snaps on a seek (large jump)', () => {
    const c = new PlaybackClock();
    c.anchor(snap(10_000), 0);
    const r = c.anchor(snap(60_000), 2000);
    expect(r.snapped).toBe(true);
    expect(c.position(2000)).toBe(60_000);
  });

  it('snaps on restart to 0', () => {
    const c = new PlaybackClock();
    c.anchor(snap(90_000), 0);
    c.anchor(snap(0), 2500);
    expect(c.position(2500)).toBe(0);
  });

  it('snaps and reports a track change', () => {
    const c = new PlaybackClock();
    c.anchor(snap(90_000, true, 'a'), 0);
    const r = c.anchor(snap(500, true, 'b'), 2500);
    expect(r).toEqual({ snapped: true, trackChanged: true });
    expect(c.position(2500)).toBe(500);
    expect(c.currentTrackId).toBe('b');
  });

  it('slews small corrections instead of jumping, and never runs backwards', () => {
    const c = new PlaybackClock({ slewMs: 2000 });
    c.anchor(snap(10_000), 0);
    // At t=2500 we predicted 12_500; poll says 12_200 (300ms behind).
    const r = c.anchor(snap(12_200), 2500);
    expect(r.snapped).toBe(false);
    expect(c.position(2500)).toBe(12_500); // no visible jump
    let prev = c.position(2500);
    for (let t = 2516; t <= 5000; t += 16) {
      const p = c.position(t);
      expect(p).toBeGreaterThanOrEqual(prev);
      prev = p;
    }
    // Fully converged after the slew window.
    expect(c.position(5000)).toBe(12_200 + 2500);
  });

  it('snaps when playback resumes', () => {
    const c = new PlaybackClock();
    c.anchor(snap(10_000, false), 0);
    const r = c.anchor(snap(10_400, true), 3000);
    expect(r.snapped).toBe(true);
    expect(c.position(3000)).toBe(10_400);
  });
});
