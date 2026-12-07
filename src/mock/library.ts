/**
 * Mock catalogue: five invented songs with invented lyrics (src/mock/lrc).
 * No real song lyrics are ever stored in this repo.
 */
import tracks from './lrc/tracks.json';
import morning from './lrc/morning-static.lrc?raw';
import coldWater from './lrc/cold-water-anthem.lrc?raw';
import kitchen from './lrc/kitchen-floor-disco.lrc?raw';
import slowGlass from './lrc/slow-glass.lrc?raw';
import lastOne from './lrc/last-one-out.lrc?raw';

export interface MockTrack {
  id: string;
  file: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
}

export const MOCK_TRACKS: readonly MockTrack[] = tracks;

/**
 * Plays after the set, like Spotify autoplay: not in the set and has no lyrics,
 * so it exercises the out-of-set and no-lyrics fallbacks.
 */
export const MOCK_EXTRA: MockTrack = {
  id: 'mock-no-lyrics',
  file: '',
  title: 'Humming Along',
  artist: 'No Words Quartet',
  album: 'Shower Demos',
  durationMs: 90_000,
};

export const MOCK_QUEUE: readonly MockTrack[] = [...MOCK_TRACKS, MOCK_EXTRA];

const LRC: Record<string, string> = {
  'morning-static': morning,
  'cold-water-anthem': coldWater,
  'kitchen-floor-disco': kitchen,
  'slow-glass': slowGlass,
  'last-one-out': lastOne,
};

export function mockSyncedLyrics(trackId: string): string | null {
  const t = MOCK_TRACKS.find((x) => x.id === trackId);
  return t ? LRC[t.file] ?? null : null;
}
