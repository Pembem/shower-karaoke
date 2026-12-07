import { describe, expect, it } from 'vitest';
import { buildSetFromOrderedTracks, slotIndexForTrack, timeLeftInSetMs, totalSetMs } from '../src/set';

const tracks = [1, 2, 3, 4, 5, 6].map((n) => ({ id: `t${n}`, title: `T${n}`, artist: 'A', durationMs: n * 60_000 }));

describe('set slot mapping', () => {
  const set = buildSetFromOrderedTracks(tracks);

  it('maps playlist order to slots 1..5 and ignores extras', () => {
    expect(set.entries.map((e) => e.slot.n)).toEqual([1, 2, 3, 4, 5]);
    expect(set.entries.map((e) => e.trackId)).toEqual(['t1', 't2', 't3', 't4', 't5']);
    expect(set.entries[2].slot.byHeart).toBe(true);
  });

  it('finds a playing track by id, -1 when outside the set', () => {
    expect(slotIndexForTrack(set, { trackId: 't4' })).toBe(3);
    expect(slotIndexForTrack(set, { trackId: 't6' })).toBe(-1);
    expect(slotIndexForTrack(set, { trackId: null })).toBe(-1);
    expect(slotIndexForTrack(set, null)).toBe(-1);
    expect(slotIndexForTrack(null, { trackId: 't1' })).toBe(-1);
  });

  it('falls back to title + first artist + duration for relinked copies', () => {
    const s = buildSetFromOrderedTracks([
      { id: 'orig', title: 'She’s Not There', artist: 'The Zombies', durationMs: 145_000 },
    ]);
    const relinked = { trackId: 'other-id', title: "She's Not There - Mono Remastered", artist: 'The Zombies, Someone', durationMs: 146_500 };
    expect(slotIndexForTrack(s, relinked)).toBe(0);
    expect(slotIndexForTrack(s, { ...relinked, durationMs: 160_000 })).toBe(-1); // different recording
    expect(slotIndexForTrack(s, { ...relinked, artist: 'Santana' })).toBe(-1); // a cover
  });

  it('computes time left in the set', () => {
    // slot 4 (4min) at 1min in → 3min + slot 5 (5min) = 8min
    expect(timeLeftInSetMs(set, 3, 60_000)).toBe(8 * 60_000);
    expect(timeLeftInSetMs(set, -1, 0)).toBe(0);
    expect(totalSetMs(set)).toBe(15 * 60_000);
  });
});
