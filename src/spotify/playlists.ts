import { buildSetFromOrderedTracks, type ShowerSet } from '../set';
import { cleanTitle } from '../lyrics/match';
import { spotify, spotifyAll } from './api';

export const SHOWER_SET_NAME = 'Shower Set';

export interface PlaylistSummary {
  id: string;
  name: string;
  /** Owned or collaborative: the only playlists whose songs Spotify lets this app read. */
  readable: boolean;
  count: number;
}

interface PlaylistJson {
  id: string;
  name: string;
  collaborative?: boolean;
  owner?: { id?: string };
  // Renamed from `tracks` in Feb 2026; accept both.
  items?: { total?: number };
  tracks?: { total?: number };
}

export interface PlaylistChoices {
  /** Readable playlists you've played from lately, most recent first. */
  recent: PlaylistSummary[];
  /** Every other readable playlist, A–Z. */
  others: PlaylistSummary[];
  /** In your library but Spotify won't share the songs (Daily Mixes, other people's). */
  unreadable: PlaylistSummary[];
  /** Recently played playlists we can't even name (Spotify-made mixes not in your library). */
  hiddenRecentCount: number;
  /** False when the login predates the recently-played permission. */
  recentAvailable: boolean;
}

/** Playlist ids from GET /me/player/recently-played, newest first, deduplicated. Pure. */
export function recentPlaylistIds(items: { context?: { type?: string; uri?: string } | null }[]): string[] {
  const out: string[] = [];
  for (const it of items) {
    const c = it.context;
    if (c?.type !== 'playlist' || !c.uri) continue;
    const id = c.uri.split(':').pop()!;
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

/** Splits the library into recent / others / unreadable. Pure. */
export function groupPlaylists(all: PlaylistSummary[], recentIds: string[]): Omit<PlaylistChoices, 'recentAvailable'> {
  const byId = new Map(all.map((p) => [p.id, p]));
  const recent = recentIds.map((id) => byId.get(id)).filter((p): p is PlaylistSummary => !!p && p.readable);
  const recentSet = new Set(recent.map((p) => p.id));
  const others = all.filter((p) => p.readable && !recentSet.has(p.id)).sort((a, b) => a.name.localeCompare(b.name));
  const unreadable = all.filter((p) => !p.readable);
  const hiddenRecentCount = recentIds.filter((id) => !byId.has(id)).length;
  return { recent, others, unreadable, hiddenRecentCount };
}

export async function listPlaylistChoices(): Promise<PlaylistChoices> {
  const me = await spotify<{ id: string }>('/me');
  const all = (await spotifyAll<PlaylistJson>('/me/playlists?limit=50', 300)).filter(Boolean).map((p) => ({
    id: p.id,
    name: p.name,
    readable: p.owner?.id === me?.id || !!p.collaborative,
    count: p.items?.total ?? p.tracks?.total ?? 0,
  }));
  let ids: string[] = [];
  let recentAvailable = true;
  try {
    const rp = await spotify<{ items: { context?: { type?: string; uri?: string } | null }[] }>(
      '/me/player/recently-played?limit=50',
    );
    ids = recentPlaylistIds(rp?.items ?? []);
  } catch {
    // Older login without user-read-recently-played (403), or a hiccup: just no Recent section.
    recentAvailable = false;
  }
  return { ...groupPlaylists(all, ids), recentAvailable };
}

interface PlaylistItemJson {
  // Feb 2026: `track` → `item`.
  item?: TrackJson | null;
  track?: TrackJson | null;
}
interface TrackJson {
  id?: string | null;
  uri?: string;
  name?: string;
  duration_ms?: number;
  is_local?: boolean;
  type?: string;
  artists?: { name?: string }[];
  album?: { name?: string };
}

export interface SetTrack {
  id: string;
  title: string;
  artist: string;
  durationMs: number;
  /** For LRCLIB lookups. Optional so older cached sets still load. */
  rawTitle?: string;
  primaryArtist?: string;
  album?: string;
}

/** Playlist order. Local files and episodes are skipped (no stable id). */
export async function loadPlaylistTracks(playlistId: string, max = 50): Promise<SetTrack[]> {
  const items = await spotifyAll<PlaylistItemJson>(`/playlists/${encodeURIComponent(playlistId)}/items?limit=50`, max);
  return items
    .map((i) => i?.item ?? i?.track)
    .filter((t): t is TrackJson => !!t && !!t.id && !t.is_local && (t.type ?? 'track') === 'track')
    .map((t) => {
      const artists = (t.artists ?? []).map((a) => a.name ?? '').filter(Boolean);
      return {
        id: t.id!,
        title: cleanTitle(t.name ?? ''),
        rawTitle: t.name ?? '',
        artist: artists.join(', '),
        primaryArtist: artists[0] ?? '',
        album: t.album?.name ?? '',
        durationMs: t.duration_ms ?? 0,
      };
    });
}

export async function loadSet(playlistId: string): Promise<ShowerSet> {
  return buildSetFromOrderedTracks(await loadPlaylistTracks(playlistId));
}

/**
 * Writes the set (slot order) to your private "Shower Set" playlist, creating
 * it if needed, replacing whatever it held. Returns its id.
 */
export async function writeShowerSet(trackIds: string[]): Promise<{ id: string; name: string }> {
  const me = await spotify<{ id: string }>('/me');
  const mine = (await spotifyAll<PlaylistJson>('/me/playlists?limit=50', 300)).filter(
    (p) => p && p.owner?.id === me?.id && p.name === SHOWER_SET_NAME,
  );
  let id = mine[0]?.id;
  if (!id) {
    const created = await spotify<{ id: string }>('/me/playlists', {
      method: 'POST',
      body: JSON.stringify({
        name: SHOWER_SET_NAME,
        public: false,
        description: 'Written by Shower Karaoke. Order = slots: warm-up, the big one, by heart, ballad, closer.',
      }),
    });
    id = created!.id;
  }
  await spotify(`/playlists/${id}/items`, {
    method: 'PUT',
    body: JSON.stringify({ uris: trackIds.map((t) => `spotify:track:${t}`) }),
  });
  return { id, name: SHOWER_SET_NAME };
}
