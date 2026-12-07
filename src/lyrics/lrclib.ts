import type { NowPlaying } from '../playback/types';
import { idbGet, idbSet } from '../util/idb';
import { parseLrc, parsePlain } from './lrc';
import { cleanTitle, pickBest, type LrclibRecord } from './match';
import type { Lyrics, LyricsProvider } from './provider';

const BASE = 'https://lrclib.net/api';
export const LRCLIB_CLIENT = 'ShowerKaraoke/0.1 (https://github.com/Pembem/shower-karaoke)';
/** Re-check songs LRCLIB didn't have after this long (people add lyrics over time). */
const NOT_FOUND_TTL = 7 * 86_400_000;

/** What we keep in IndexedDB per track: raw text, parsed on read. */
export interface CachedLyrics {
  synced: string | null;
  plain: string | null;
  instrumental: boolean;
  found: boolean;
  fetchedAt: number;
  lrclibId?: number;
}

export function lyricsCacheKey(np: Pick<NowPlaying, 'trackId' | 'title' | 'primaryArtist'>): string {
  return np.trackId ?? `local:${np.title}|${np.primaryArtist}`.toLowerCase();
}

export function toLyrics(c: CachedLyrics): Lyrics {
  if (c.synced) {
    const { lines } = parseLrc(c.synced);
    if (lines.some((l) => l.text)) return { kind: 'synced', lines };
  }
  if (c.plain) {
    const lines = parsePlain(c.plain);
    if (lines.length) return { kind: 'plain', lines };
  }
  return { kind: 'none' };
}

class TransientError extends Error {}

async function lrclib<T>(path: string, timeoutMs = 10_000): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}${path}`, { headers: { 'Lrclib-Client': LRCLIB_CLIENT }, signal: ctrl.signal });
    if (res.status === 404) return null;
    if (!res.ok) throw new TransientError(`LRCLIB ${res.status}`);
    return (await res.json()) as T;
  } catch (e) {
    throw e instanceof TransientError ? e : new TransientError(String(e));
  } finally {
    clearTimeout(timer);
  }
}

/** Fetch from LRCLIB: exact /get, then /get with a cleaned title, then /search by duration. */
export async function fetchLrclib(np: Pick<NowPlaying, 'title' | 'primaryArtist' | 'album' | 'durationMs'>): Promise<LrclibRecord | null> {
  const durationSec = Math.round(np.durationMs / 1000);
  const titles = [...new Set([np.title, cleanTitle(np.title)])];

  for (const title of titles) {
    const q = new URLSearchParams({
      track_name: title,
      artist_name: np.primaryArtist,
      album_name: np.album,
      duration: String(durationSec),
    });
    const r = await lrclib<LrclibRecord>(`/get?${q}`);
    if (r && (r.syncedLyrics || r.plainLyrics || r.instrumental)) return r;
  }

  const q = new URLSearchParams({ track_name: cleanTitle(np.title), artist_name: np.primaryArtist });
  const results = (await lrclib<LrclibRecord[]>(`/search?${q}`)) ?? [];
  return pickBest(results, { title: np.title, artist: np.primaryArtist, durationSec });
}

export type LookupTrack = Pick<NowPlaying, 'trackId' | 'title' | 'primaryArtist' | 'album' | 'durationMs'>;

/**
 * Cached LRCLIB result for a track, fetching on a miss. Null only when
 * LRCLIB couldn't be reached and nothing is cached.
 */
export async function lookupLyrics(t: LookupTrack): Promise<CachedLyrics | null> {
  const key = lyricsCacheKey(t);
  const cached = await idbGet<CachedLyrics>('lyrics', key);
  if (cached && (cached.found || Date.now() - cached.fetchedAt < NOT_FOUND_TTL)) return cached;

  let rec: LrclibRecord | null;
  try {
    rec = await fetchLrclib(t);
  } catch {
    // LRCLIB down / offline: a stale entry beats nothing.
    return cached ?? null;
  }
  const entry: CachedLyrics = {
    synced: rec?.syncedLyrics ?? null,
    plain: rec?.plainLyrics ?? null,
    instrumental: !!rec?.instrumental,
    found: !!rec,
    fetchedAt: Date.now(),
    lrclibId: rec?.id,
  };
  void idbSet('lyrics', key, entry);
  return entry;
}

export class LrclibProvider implements LyricsProvider {
  async get(np: NowPlaying): Promise<Lyrics> {
    if (np.kind !== 'track' || !np.title) return { kind: 'none' };
    const entry = await lookupLyrics(np);
    return entry ? toLyrics(entry) : { kind: 'none', retryable: true };
  }
}
