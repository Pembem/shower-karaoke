/**
 * "Shower Wrapped": a look back over a year of logged showers. Computed only
 * from the log — with nothing logged it says so rather than showing anything.
 * Pure, unit-tested.
 */
import { streaks, type Session } from './session';

export interface WrappedSong {
  title: string;
  artist: string;
  count: number;
}

export interface Wrapped {
  year: number;
  showers: number;
  /** Songs sung to the end. */
  songs: number;
  distinctSongs: number;
  /** Total shower time. */
  durationMs: number;
  topSongs: WrappedSong[];
  topArtists: { artist: string; count: number }[];
  longestStreakDays: number;
  /** The song restarted most, summed over the year. */
  mostRetaken: { title: string; count: number } | null;
  /** Day of the week with most showers, e.g. "Sunday"; null if there's no clear winner. */
  favouriteDay: string | null;
  longestShower: { startedAt: number; durationMs: number; songs: number } | null;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function top<T>(m: Map<string, T & { count: number }>, n: number, tie: (x: T) => string): (T & { count: number })[] {
  return [...m.values()].sort((a, b) => b.count - a.count || tie(a).localeCompare(tie(b))).slice(0, n);
}

export function computeWrapped(sessions: readonly Session[], year: number): Wrapped {
  const mine = sessions.filter((s) => s.endedAt !== null && new Date(s.startedAt).getFullYear() === year);

  const songs = new Map<string, WrappedSong>();
  const artists = new Map<string, { artist: string; count: number }>();
  const retakes = new Map<string, { title: string; count: number }>();
  const days = new Array(7).fill(0);
  let sung = 0;
  let durationMs = 0;
  let longest: Wrapped['longestShower'] = null;

  for (const s of mine) {
    const dur = Math.max(0, (s.endedAt ?? s.startedAt) - s.startedAt);
    durationMs += dur;
    days[new Date(s.startedAt).getDay()]++;
    const done = s.tracks.filter((t) => t.outcome === 'completed');
    sung += done.length;
    if (!longest || dur > longest.durationMs) longest = { startedAt: s.startedAt, durationMs: dur, songs: done.length };
    for (const t of done) {
      const song = songs.get(t.trackId) ?? { title: t.title, artist: t.artist, count: 0 };
      song.count++;
      songs.set(t.trackId, song);
      // Credit the first-listed artist ("A, B" → A).
      const name = t.artist.split(',')[0].trim();
      if (name) {
        const a = artists.get(name.toLowerCase()) ?? { artist: name, count: 0 };
        a.count++;
        artists.set(name.toLowerCase(), a);
      }
    }
    for (const t of s.tracks) {
      if (!t.restarts) continue;
      const r = retakes.get(t.trackId) ?? { title: t.title, count: 0 };
      r.count += t.restarts;
      retakes.set(t.trackId, r);
    }
  }

  const maxDay = Math.max(...days);
  const favouriteDay = maxDay > 0 && days.filter((d) => d === maxDay).length === 1 ? DAYS[days.indexOf(maxDay)] : null;

  // Longest streak within the year: count days only from this year's showers.
  const { longest: longestStreakDays } = streaks(
    mine.map((s) => s.startedAt),
    mine.length ? mine[mine.length - 1].startedAt : 0,
  );

  return {
    year,
    showers: mine.length,
    songs: sung,
    distinctSongs: songs.size,
    durationMs,
    topSongs: top(songs, 5, (x) => x.title),
    topArtists: top(artists, 3, (x) => x.artist),
    longestStreakDays: mine.length ? longestStreakDays : 0,
    mostRetaken: top(retakes, 1, (x) => x.title)[0] ?? null,
    favouriteDay,
    longestShower: longest,
  };
}
