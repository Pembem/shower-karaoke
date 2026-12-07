/** LRCLIB lookup helpers — pure, unit-tested. */

export interface LrclibRecord {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  /** Seconds. */
  duration: number;
  instrumental: boolean;
  plainLyrics: string | null;
  syncedLyrics: string | null;
}

/**
 * Spotify titles carry decorations LRCLIB entries usually don't:
 * "Song - Remastered 2011", "Song (feat. X)", "Song - Live at Y", "Song - Radio Edit".
 */
export function cleanTitle(title: string): string {
  let t = title;
  t = t.replace(/\s*[([](?:feat\.?|ft\.?|featuring|with)\s[^)\]]*[)\]]/gi, '');
  t = t.replace(
    /\s+-\s+(?:\d{4}\s+)?(?:remaster(?:ed)?|live|radio edit|single version|album version|mono|stereo|edit|version|from\s|acoustic|demo|bonus|deluxe|re-?recorded|\d{4}\s+(?:mix|version|remaster)).*$/i,
    '',
  );
  t = t.replace(/\s*[([](?:remaster(?:ed)?|\d{4} remaster(?:ed)?|radio edit|mono|stereo)[^)\]]*[)\]]/gi, '');
  return t.trim() || title.trim();
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Best LRCLIB search result for a track: duration within ±toleranceSec is
 * mandatory; then prefer synced lyrics, matching title/artist, closest duration.
 */
export function pickBest(
  results: readonly LrclibRecord[],
  want: { title: string; artist: string; durationSec: number },
  toleranceSec = 2,
): LrclibRecord | null {
  const wt = norm(cleanTitle(want.title));
  const wa = norm(want.artist);
  let best: LrclibRecord | null = null;
  let bestScore = -Infinity;
  for (const r of results) {
    const dd = Math.abs(r.duration - want.durationSec);
    if (dd > toleranceSec) continue;
    const hasText = !!(r.syncedLyrics || r.plainLyrics);
    if (!hasText && !r.instrumental) continue;
    let score = 0;
    if (r.syncedLyrics) score += 100;
    else if (r.plainLyrics) score += 40;
    const rt = norm(cleanTitle(r.trackName));
    if (rt === wt) score += 30;
    else if (rt.includes(wt) || wt.includes(rt)) score += 10;
    const ra = norm(r.artistName);
    if (ra === wa) score += 20;
    else if (ra.includes(wa) || wa.includes(ra)) score += 8;
    score -= dd * 5;
    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }
  return best;
}
