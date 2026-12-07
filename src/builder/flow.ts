import { CONFIG } from '../config';
import { loadPlaylistTracks, writeShowerSet } from '../spotify/playlists';
import { buildSet, type BuildResult, type Candidate } from './build';
import { checkCoverage } from './coverage';

/** Songs considered when building from a playlist (keeps LRCLIB lookups reasonable). */
export const MAX_SOURCE_SONGS = 100;

export async function candidatesFromPlaylist(
  playlistId: string,
  onProgress: (done: number, total: number) => void,
): Promise<Candidate[]> {
  const tracks = await loadPlaylistTracks(playlistId, MAX_SOURCE_SONGS);
  return checkCoverage(tracks, onProgress);
}

export function shuffleSet(candidates: Candidate[], avoidIds: ReadonlySet<string>): BuildResult {
  return buildSet(candidates, { targetMs: CONFIG.targetSetMs, avoidIds });
}

export const saveSet = (picks: Candidate[]) => writeShowerSet(picks.map((p) => p.id));
