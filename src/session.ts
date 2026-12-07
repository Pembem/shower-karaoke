/**
 * Shower sessions and the numbers on the Tally screen.
 * Everything here is computed from logged sessions only — no sample data.
 */

export interface PlayedTrack {
  trackId: string;
  title: string;
  artist: string;
  /** 1-based slot number, or 0 if not part of the set. */
  slot: number;
  startedAt: number;
  endedAt: number | null;
  outcome: 'completed' | 'skipped' | 'playing';
  restarts: number;
}

export interface Session {
  id: string;
  startedAt: number;
  endedAt: number | null;
  /** True when the closer finished (the set was sung through). */
  completedSet: boolean;
  tracks: PlayedTrack[];
}

export interface TallyStats {
  songs: number;
  durationMs: number;
  /** Positive = over target. */
  deltaMs: number;
  retakes: number;
  /** Title of the most-restarted song this shower, if any. */
  retakeSong: string | null;
  streakDays: number;
  longestStreakDays: number;
  songsThisWeek: number;
  distinctThisWeek: number;
  topThisMonth: { title: string; count: number }[];
}

const DAY = 86_400_000;

/** Local calendar-day number, so streaks follow the clock on the wall. */
export function dayNumber(ts: number): number {
  const d = new Date(ts);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
}

/** Monday 00:00 local of the week containing ts. */
export function startOfWeek(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - dow);
  return d.getTime();
}

export function startOfMonth(ts: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

/** Current streak (consecutive days ending on `today`) and longest ever. */
export function streaks(sessionStarts: number[], today: number): { current: number; longest: number } {
  const days = [...new Set(sessionStarts.map(dayNumber))].sort((a, b) => a - b);
  let longest = 0;
  let run = 0;
  for (let i = 0; i < days.length; i++) {
    run = i > 0 && days[i] === days[i - 1] + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  let current = 0;
  const set = new Set(days);
  for (let d = dayNumber(today); set.has(d); d--) current++;
  return { current, longest };
}

/**
 * @param session the shower that just ended
 * @param history every logged session, including `session`
 */
export function computeTally(session: Session, history: readonly Session[], targetMs: number, now: number): TallyStats {
  const completed = session.tracks.filter((t) => t.outcome === 'completed');
  const durationMs = Math.max(0, (session.endedAt ?? now) - session.startedAt);

  let retakes = 0;
  let retakeSong: string | null = null;
  let most = 0;
  for (const t of session.tracks) {
    retakes += t.restarts;
    if (t.restarts > most) {
      most = t.restarts;
      retakeSong = t.title;
    }
  }

  const all = history.some((s) => s.id === session.id) ? history : [...history, session];
  const { current, longest } = streaks(
    all.map((s) => s.startedAt),
    now,
  );

  const weekStart = startOfWeek(now);
  const weekTracks = all
    .filter((s) => s.startedAt >= weekStart)
    .flatMap((s) => s.tracks.filter((t) => t.outcome === 'completed'));

  const monthStart = startOfMonth(now);
  const counts = new Map<string, { title: string; count: number }>();
  for (const s of all) {
    if (s.startedAt < monthStart) continue;
    for (const t of s.tracks) {
      if (t.outcome !== 'completed') continue;
      const c = counts.get(t.trackId) ?? { title: t.title, count: 0 };
      c.count++;
      counts.set(t.trackId, c);
    }
  }
  const topThisMonth = [...counts.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title)).slice(0, 3);

  return {
    songs: completed.length,
    durationMs,
    deltaMs: durationMs - targetMs,
    retakes,
    retakeSong,
    streakDays: current,
    longestStreakDays: longest,
    songsThisWeek: weekTracks.length,
    distinctThisWeek: new Set(weekTracks.map((t) => t.trackId)).size,
    topThisMonth,
  };
}

/** "52 seconds over" / "1:10 under" / "Right on time". */
export function describeDelta(deltaMs: number): string {
  const s = Math.round(Math.abs(deltaMs) / 1000);
  if (s < 10) return 'Right on target.';
  const amount = s < 60 ? `${s} seconds` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return `${amount} ${deltaMs > 0 ? 'over' : 'under'} target.`;
}
