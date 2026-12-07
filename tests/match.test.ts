import { describe, expect, it } from 'vitest';
import { cleanTitle, pickBest, type LrclibRecord } from '../src/lyrics/match';

describe('cleanTitle', () => {
  it.each([
    ['Song - Remastered 2011', 'Song'],
    ['Song - 2011 Remaster', 'Song'],
    ['Song - Live at Wembley', 'Song'],
    ['Song - Radio Edit', 'Song'],
    ['Song (feat. Someone)', 'Song'],
    ['Song [ft. A & B]', 'Song'],
    ['Song (with Friend)', 'Song'],
    ['Song (Remastered)', 'Song'],
    ['Song - From "A Film"', 'Song'],
    ['Plain Song', 'Plain Song'],
    ['Up - Down', 'Up - Down'],
  ])('%s → %s', (input, out) => {
    expect(cleanTitle(input)).toBe(out);
  });
});

const rec = (p: Partial<LrclibRecord>): LrclibRecord => ({
  id: 1, trackName: 'Song', artistName: 'Artist', duration: 200, instrumental: false, plainLyrics: 'x', syncedLyrics: null, ...p,
});

describe('pickBest', () => {
  const want = { title: 'Song - Remastered', artist: 'Artist', durationSec: 200 };

  it('rejects anything outside ±2s', () => {
    expect(pickBest([rec({ duration: 203, syncedLyrics: '[00:01.00]x' })], want)).toBeNull();
    expect(pickBest([rec({ duration: 202 })], want)?.duration).toBe(202);
  });

  it('prefers synced over plain, even slightly further in duration', () => {
    const best = pickBest([rec({ id: 1, duration: 200 }), rec({ id: 2, duration: 201.5, syncedLyrics: '[00:01.00]x' })], want);
    expect(best?.id).toBe(2);
  });

  it('prefers matching title and artist', () => {
    const best = pickBest(
      [
        rec({ id: 1, trackName: 'Song (Karaoke Version)', artistName: 'Tribute Band', syncedLyrics: 's' }),
        rec({ id: 2, trackName: 'Song', artistName: 'Artist', syncedLyrics: 's' }),
      ],
      want,
    );
    expect(best?.id).toBe(2);
  });

  it('ignores empty records but keeps instrumentals', () => {
    expect(pickBest([rec({ plainLyrics: null })], want)).toBeNull();
    expect(pickBest([rec({ plainLyrics: null, instrumental: true })], want)?.instrumental).toBe(true);
  });

  it('handles accents', () => {
    const best = pickBest([rec({ id: 3, trackName: 'Café', artistName: 'Beyoncé', syncedLyrics: 's' })], {
      title: 'Cafe', artist: 'Beyonce', durationSec: 200,
    });
    expect(best?.id).toBe(3);
  });
});
