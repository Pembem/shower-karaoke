import { lookupLyrics, toLyrics, type CachedLyrics } from '../lyrics/lrclib';
import type { SetTrack } from '../spotify/playlists';
import { idbGet } from '../util/idb';
import type { Candidate, Coverage } from './build';

export type Tags = Record<string, 'byheart' | 'lyrics'>;

export const loadTags = async (): Promise<Tags> => (await idbGet<Tags>('kv', 'tags')) ?? {};

export function coverageOf(entry: CachedLyrics | null): Coverage {
  if (!entry) return 'unknown';
  if (entry.instrumental && !entry.synced && !entry.plain) return 'instrumental';
  const l = toLyrics(entry);
  return l.kind === 'synced' ? 'synced' : l.kind === 'plain' ? 'plain' : 'missing';
}

/**
 * LRCLIB coverage for each track (cached lookups, 3 at a time). Lyrics found
 * here are cached, so these songs are instant in the shower.
 */
export async function checkCoverage(
  tracks: SetTrack[],
  onProgress: (done: number, total: number) => void,
): Promise<Candidate[]> {
  const tags = await loadTags();
  const out: Candidate[] = new Array(tracks.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < tracks.length) {
      const i = next++;
      const t = tracks[i];
      const entry = await lookupLyrics({
        trackId: t.id,
        title: t.rawTitle ?? t.title,
        primaryArtist: t.primaryArtist ?? t.artist.split(',')[0],
        album: t.album ?? '',
        durationMs: t.durationMs,
      }).catch(() => null);
      out[i] = { id: t.id, title: t.title, artist: t.artist, durationMs: t.durationMs, coverage: coverageOf(entry), tag: tags[t.id] };
      onProgress(++done, tracks.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return out;
}
