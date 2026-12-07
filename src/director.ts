/**
 * Decides which screen to show and keeps the shower session log.
 *
 * Fed by every poll (observe) and asked once per frame (decide). It has no
 * DOM or timers of its own: time is passed in, so it is fully unit-testable.
 */
import type { NowPlaying } from './playback/types';
import { computeTally, type PlayedTrack, type Session, type TallyStats } from './session';

export type ScreenId = 'idle' | 'upnext' | 'singing' | 'byheart' | 'tally';
export type LyricsState = 'loading' | 'synced' | 'plain' | 'none';

export interface DirectorConfig {
  /** Up next shows for the first this-many ms of a new set track. */
  upNextMs: number;
  /** Paused this long → Idle. */
  pausedToIdleMs: number;
  /** Nothing playing this long → the session ends. */
  idleTimeoutMs: number;
  /** Tally stays up this long. */
  tallyShowMs: number;
  /** A track that got within this of its end counts as completed. */
  completedWithinMs: number;
  /** A jump from beyond restartFromMs back to under restartToMs on the same track is a retake. */
  restartFromMs: number;
  restartToMs: number;
  targetSetMs: number;
  /** Playback rate (mock fast-forward) for extrapolating positions between polls. */
  rate: number;
}

export const DIRECTOR_DEFAULTS: DirectorConfig = {
  upNextMs: 3000,
  pausedToIdleMs: 60_000,
  idleTimeoutMs: 120_000,
  tallyShowMs: 120_000,
  completedWithinMs: 8000,
  restartFromMs: 6000,
  restartToMs: 2500,
  targetSetMs: 14 * 60_000,
  rate: 1,
};

export interface Observation {
  np: NowPlaying | null;
  /** Index into the set (0-based), -1 if not a set track. */
  slotIndex: number;
  /** Number of slots in the set (the closer is the last). */
  setSize: number;
  /** Wall-clock ms (Date.now()). */
  now: number;
}

export const trackKey = (np: NowPlaying): string => np.trackId ?? `${np.title}|${np.artist}`;

export class Director {
  readonly cfg: DirectorConfig;
  session: Session | null = null;
  history: Session[];
  tally: { session: Session; stats: TallyStats; until: number } | null = null;

  private key: string | null = null;
  private lastPos = 0;
  private lastDur = 0;
  private lastAt = 0;
  private lastPlaying = false;
  private setSize = 5;
  private upNextKey: string | null = null;
  private inactiveSince: number | null = null;

  constructor(
    cfg: Partial<DirectorConfig> = {},
    history: Session[] = [],
    private readonly onSessionEnd: (s: Session) => void = () => {},
  ) {
    this.cfg = { ...DIRECTOR_DEFAULTS, ...cfg };
    this.history = history;
  }

  observe({ np, slotIndex, setSize, now }: Observation): void {
    this.setSize = setSize;
    const isTrack = !!np && np.kind === 'track';
    const active = isTrack && np!.isPlaying;
    const prevPos = this.lastPlaying ? this.lastPos + (now - this.lastAt) * this.cfg.rate : this.lastPos;
    const k = isTrack ? trackKey(np!) : null;

    if (k && k !== this.key) {
      this.closeCurrentTrack(prevPos, now);
      this.key = k;
      this.upNextKey = slotIndex >= 0 && np!.progressMs < this.cfg.upNextMs ? k : null;
      // A set track starting after idle begins a new shower. Not while the
      // tally is up, so a playlist on repeat doesn't wipe it straight away.
      const tallyUp = this.tally !== null && now < this.tally.until;
      if (slotIndex >= 0 && !this.session && !tallyUp) {
        this.session = { id: String(now), startedAt: now, endedAt: null, completedSet: false, tracks: [] };
      }
      if (this.session) {
        this.session.tracks.push({
          trackId: k,
          title: np!.title,
          artist: np!.artist,
          slot: slotIndex >= 0 ? slotIndex + 1 : 0,
          startedAt: now,
          endedAt: null,
          outcome: 'playing',
          restarts: 0,
        });
      }
    } else if (k && k === this.key) {
      if (prevPos > this.cfg.restartFromMs && np!.progressMs < this.cfg.restartToMs) {
        const cur = this.currentTrack();
        if (cur) cur.restarts++;
        this.upNextKey = null;
      }
    }

    if (active) this.inactiveSince = null;
    else this.inactiveSince ??= now;

    if (!active && this.session) {
      const cur = this.currentTrack();
      const nearEnd = prevPos >= this.lastDur - this.cfg.completedWithinMs;
      if (cur && cur.outcome === 'playing' && cur.slot === this.setSize && nearEnd && this.lastDur > 0) {
        // The closer ran out: the set is done.
        this.finishSession(Math.min(now, this.lastAt + Math.max(0, this.lastDur - this.lastPos)), now);
      } else if (now - (this.inactiveSince ?? now) >= this.cfg.idleTimeoutMs) {
        this.finishSession(this.inactiveSince ?? now, now);
      }
    }

    if (np && isTrack) {
      this.lastPos = np.progressMs;
      this.lastDur = np.durationMs;
    }
    this.lastAt = now;
    this.lastPlaying = active;
  }

  decide(opts: {
    np: NowPlaying | null;
    posMs: number;
    now: number;
    byHeartSlot: boolean;
    lyrics: LyricsState;
  }): ScreenId {
    const { np, posMs, now } = opts;
    if (this.tally) {
      if (now < this.tally.until) return 'tally';
      this.tally = null;
    }
    if (!np || np.kind !== 'track') return 'idle';
    if (!np.isPlaying && this.inactiveSince !== null && now - this.inactiveSince >= this.cfg.pausedToIdleMs) {
      return 'idle';
    }
    if (this.upNextKey !== null && this.upNextKey === trackKey(np)) {
      if (posMs < this.cfg.upNextMs) return 'upnext';
      this.upNextKey = null;
    }
    if (opts.byHeartSlot || opts.lyrics === 'plain' || opts.lyrics === 'none') return 'byheart';
    return 'singing';
  }

  /** Slot indices (0-based) already finished or skipped in this shower. */
  playedSlots(): Set<number> {
    const s = new Set<number>();
    for (const t of this.session?.tracks ?? []) if (t.slot > 0 && t.outcome !== 'playing') s.add(t.slot - 1);
    return s;
  }

  private currentTrack(): PlayedTrack | null {
    const ts = this.session?.tracks;
    return ts && ts.length ? ts[ts.length - 1] : null;
  }

  private closeCurrentTrack(prevPos: number, now: number): void {
    const cur = this.currentTrack();
    if (!cur || cur.outcome !== 'playing') return;
    cur.endedAt = now;
    cur.outcome = prevPos >= this.lastDur - this.cfg.completedWithinMs ? 'completed' : 'skipped';
    if (cur.slot === this.setSize && cur.outcome === 'completed') this.finishSession(now, now);
  }

  private finishSession(endedAt: number, now: number): void {
    const s = this.session;
    if (!s) return;
    const cur = this.currentTrack();
    if (cur && cur.outcome === 'playing') {
      const prevPos = this.lastPlaying ? this.lastPos + (now - this.lastAt) * this.cfg.rate : this.lastPos;
      cur.endedAt = endedAt;
      cur.outcome = prevPos >= this.lastDur - this.cfg.completedWithinMs ? 'completed' : 'skipped';
    }
    s.endedAt = endedAt;
    const closer = s.tracks.find((t) => t.slot === this.setSize);
    s.completedSet = !!closer && closer.outcome === 'completed';
    this.session = null;
    this.history.push(s);
    this.onSessionEnd(s);

    // Tally when the set finished, or when we idled out after reaching the closer.
    if (s.completedSet || closer) {
      this.tally = {
        session: s,
        stats: computeTally(s, this.history, this.cfg.targetSetMs, now),
        until: now + this.cfg.tallyShowMs,
      };
    }
  }
}
