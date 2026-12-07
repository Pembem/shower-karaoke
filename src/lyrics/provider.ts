import type { NowPlaying } from '../playback/types';
import { parseLrc, parsePlain, type LyricLine } from './lrc';
import { mockSyncedLyrics } from '../mock/library';

export type Lyrics =
  | { kind: 'synced'; lines: LyricLine[] }
  | { kind: 'plain'; lines: string[] }
  /** retryable: lookup failed (offline / LRCLIB down) rather than "no lyrics exist". */
  | { kind: 'none'; retryable?: boolean };

export interface LyricsProvider {
  get(np: NowPlaying): Promise<Lyrics>;
}

/** Mock mode: the bundled invented LRC files. */
export class MockLyricsProvider implements LyricsProvider {
  async get(np: NowPlaying): Promise<Lyrics> {
    const src = np.trackId ? mockSyncedLyrics(np.trackId) : null;
    if (!src) return { kind: 'none' };
    const { lines } = parseLrc(src);
    if (lines.some((l) => l.text)) return { kind: 'synced', lines };
    const plain = parsePlain(src);
    return plain.length ? { kind: 'plain', lines: plain } : { kind: 'none' };
  }
}
