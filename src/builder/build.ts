/**
 * Picks a 5-slot set from candidate songs. Pure (randomness injected) and
 * unit-tested.
 *
 * Rules:
 *  - Lyric slots (1 Warm-up, 2 The big one, 4 Ballad, 5 Closer) only take
 *    songs with synced lyrics.
 *  - Slot 3 (By heart) only takes songs tagged by-heart. Until tagging exists
 *    (set builder page), an untagged song is used and flagged as a guess.
 *  - Songs used in recent showers are avoided, unless there aren't enough others.
 *  - Total length aims at the target (default 14 min); among sets close
 *    enough, the pick is random, so "shuffle" gives a different set.
 */

export type Coverage = 'synced' | 'plain' | 'missing' | 'instrumental' | 'unknown';

export interface Candidate {
  id: string;
  title: string;
  artist: string;
  durationMs: number;
  coverage: Coverage;
  /** User tag; undefined = untagged. */
  tag?: 'byheart' | 'lyrics';
}

export interface BuildOptions {
  targetMs: number;
  /** Track ids used in the last N showers. */
  avoidIds?: ReadonlySet<string>;
  /** A set within this of the target is "close enough". */
  toleranceMs?: number;
  tries?: number;
  rng?: () => number;
}

export interface BuiltSet {
  /** Slot order: warm-up, the big one, by heart, ballad, closer. */
  picks: Candidate[];
  totalMs: number;
  /** Slot 3 was filled with an untagged song. */
  guessedByHeart: boolean;
  /** Not enough fresh songs: some from recent showers were reused. */
  reusedRecent: boolean;
}

export type BuildResult = { ok: true; set: BuiltSet } | { ok: false; reason: string };

export const BY_HEART_SLOT = 2; // 0-based index of slot 3

export function buildSet(candidates: readonly Candidate[], o: BuildOptions): BuildResult {
  const rng = o.rng ?? Math.random;
  const tolerance = o.toleranceMs ?? 30_000;
  const tries = o.tries ?? 4000;
  const avoid = o.avoidIds ?? new Set<string>();

  // Deduplicate by id (playlists can contain a song twice).
  const unique = [...new Map(candidates.map((c) => [c.id, c])).values()];

  const lyricAll = unique.filter((c) => c.coverage === 'synced' && c.tag !== 'byheart');
  const taggedHeart = unique.filter((c) => c.tag === 'byheart');
  const guessed = taggedHeart.length === 0;
  // Untagged guess: prefer songs with synced lyrics (By heart can then show the song's structure).
  const heartAll = guessed
    ? [...unique.filter((c) => !c.tag && c.coverage === 'synced'), ...unique.filter((c) => !c.tag && c.coverage !== 'synced')]
    : taggedHeart;

  if (lyricAll.length < 4) {
    return {
      ok: false,
      reason: `Only ${lyricAll.length} song${lyricAll.length === 1 ? '' : 's'} here ${lyricAll.length === 1 ? 'has' : 'have'} synced lyrics; a set needs 4 plus a by-heart song.`,
    };
  }
  if (heartAll.length === 0 || unique.length < 5) {
    return { ok: false, reason: 'Not enough different songs for 5 slots.' };
  }

  const fresh = (xs: Candidate[]) => xs.filter((c) => !avoid.has(c.id));
  let lyric = fresh(lyricAll);
  let heart = fresh(heartAll);
  let reusedRecent = false;
  // Must be able to pick 4 lyric songs + 1 by-heart song that's not one of them.
  const feasible = (l: Candidate[], h: Candidate[]) => l.length >= 4 && h.some((x) => l.filter((y) => y.id !== x.id).length >= 4);
  if (!feasible(lyric, heart)) {
    lyric = lyricAll;
    heart = heartAll;
    reusedRecent = true;
  }
  if (!feasible(lyric, heart)) return { ok: false, reason: 'Not enough different songs for 5 slots.' };

  const pick = <T>(xs: T[]) => xs[Math.floor(rng() * xs.length)];
  // A guessed by-heart song should have synced lyrics when possible.
  const heartPool = guessed && heart.some((c) => c.coverage === 'synced') ? heart.filter((c) => c.coverage === 'synced') : heart;

  let best: Candidate[] | null = null;
  let bestDiff = Infinity;
  for (let i = 0; i < tries; i++) {
    const h = pick(heartPool);
    const pool = lyric.filter((c) => c.id !== h.id);
    if (pool.length < 4) continue;
    // Partial Fisher–Yates: 4 distinct random lyric songs.
    const p = pool.slice();
    for (let k = 0; k < 4; k++) {
      const j = k + Math.floor(rng() * (p.length - k));
      [p[k], p[j]] = [p[j], p[k]];
    }
    const four = p.slice(0, 4);
    const total = h.durationMs + four.reduce((a, c) => a + c.durationMs, 0);
    const diff = Math.abs(total - o.targetMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = [four[0], four[1], h, four[2], four[3]];
      if (diff <= tolerance) break;
    }
  }
  if (!best) return { ok: false, reason: 'Not enough different songs for 5 slots.' };
  return {
    ok: true,
    set: { picks: best, totalMs: best.reduce((a, c) => a + c.durationMs, 0), guessedByHeart: guessed, reusedRecent },
  };
}

/** Deterministic RNG for tests. */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
