import type { ItemKind, NowPlaying, PlaybackSource, QueueItem } from '../playback/types';
import { spotify } from './api';

/** The subset of GET /me/player/currently-playing we use. */
export interface CurrentlyPlayingJson {
  is_playing?: boolean;
  progress_ms?: number | null;
  currently_playing_type?: string;
  item?: {
    id?: string | null;
    name?: string;
    duration_ms?: number;
    is_local?: boolean;
    artists?: { name?: string }[];
    album?: { name?: string };
    show?: { name?: string };
  } | null;
}

/** Normalises Spotify's response; null = nothing to show. Pure, unit-tested. */
export function parseCurrentlyPlaying(j: CurrentlyPlayingJson | null, sampledAt?: number): NowPlaying | null {
  if (!j) return null;
  const type = j.currently_playing_type;
  const kind: ItemKind = type === 'track' || type === 'episode' || type === 'ad' ? type : 'unknown';
  const it = j.item;
  if (kind === 'ad' || !it) {
    // Ads (and the odd "unknown" with no item) carry no usable track data.
    return {
      kind: kind === 'track' ? 'unknown' : kind,
      trackId: null,
      title: '',
      artist: '',
      primaryArtist: '',
      album: '',
      durationMs: 0,
      progressMs: 0,
      isPlaying: !!j.is_playing,
      isLocal: false,
      sampledAt,
    };
  }
  const artists = (it.artists ?? []).map((a) => a.name ?? '').filter(Boolean);
  return {
    kind,
    trackId: it.is_local ? null : (it.id ?? null),
    title: it.name ?? '',
    artist: artists.join(', ') || it.show?.name || '',
    primaryArtist: artists[0] ?? it.show?.name ?? '',
    album: it.album?.name ?? '',
    durationMs: it.duration_ms ?? 0,
    progressMs: j.progress_ms ?? 0,
    isPlaying: !!j.is_playing,
    isLocal: !!it.is_local,
    sampledAt,
  };
}

/** The subset of GET /me/player/queue we use. */
export interface QueueJson {
  currently_playing?: { id?: string | null } | null;
  queue?: ({
    id?: string | null;
    name?: string;
    duration_ms?: number;
    is_local?: boolean;
    type?: string;
    artists?: { name?: string }[];
    show?: { name?: string };
  } | null)[];
}

/** Upcoming items, soonest first. Pure, unit-tested. */
export function parseQueue(j: QueueJson | null): QueueItem[] {
  return (j?.queue ?? [])
    .filter((it): it is NonNullable<typeof it> => !!it && !!it.name)
    .map((it) => ({
      trackId: it.is_local ? null : (it.id ?? null),
      title: it.name!,
      artist: (it.artists ?? []).map((a) => a.name ?? '').filter(Boolean).join(', ') || it.show?.name || '',
      durationMs: it.duration_ms ?? 0,
    }));
}

export class SpotifySource implements PlaybackSource {
  readonly name = 'spotify' as const;
  private last: NowPlaying | null = null;

  async poll(): Promise<NowPlaying | null> {
    const t0 = performance.now();
    const j = await spotify<CurrentlyPlayingJson>('/me/player/currently-playing?additional_types=episode');
    const np = parseCurrentlyPlaying(j, (t0 + performance.now()) / 2);
    this.last = np;
    return np;
  }

  async queue(): Promise<QueueItem[]> {
    return parseQueue(await spotify<QueueJson>('/me/player/queue'));
  }

  async restart(): Promise<void> {
    await spotify('/me/player/seek?position_ms=0', { method: 'PUT' });
  }

  async seekBy(deltaMs: number): Promise<void> {
    const np = this.last;
    if (!np || np.kind !== 'track') return;
    const elapsed = np.isPlaying && np.sampledAt ? performance.now() - np.sampledAt : 0;
    const target = Math.max(0, Math.min(np.durationMs - 1000, np.progressMs + elapsed + deltaMs));
    await spotify(`/me/player/seek?position_ms=${Math.round(target)}`, { method: 'PUT' });
  }

  async skip(): Promise<void> {
    await spotify('/me/player/next', { method: 'POST' });
  }
}
