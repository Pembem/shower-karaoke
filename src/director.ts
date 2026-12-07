/**
 * Decides which screen to show and keeps the shower session log.
 *
 * A shower is simply "music playing": it starts when anything starts playing
 * and ends once nothing has played for a while. No playlists or sets involved.
 *
 * Fed by every poll (observe) and asked once per frame (decide). It has no
 * DOM or timers of its own: time is passed in, so it is fully unit-testable.
 */
import type { NowPlaying } from './playback/types';
import { computeTally, type PlayedTrack, type Session, type TallyStats } from './session';

export type ScreenId = 'idle' | 'upnext' | 'singing' | 'byheart' | 'tally';
export type LyricsState = 'loading' | 'synced' | 'plain' | 'none';

export interface DirectorConfig {
  /** The Up next card shows for the last this-many ms of a song. */
  endCardMs: number;
  /** Paused this long → Idle. */
  pausedToIdleMs: number;
  /** Nothing playing this long → the shower is over. */
  idleTimeoutMs: number;
  /** …but only this long when the last song ran to its end (the queue finished). */
  queueEndedMs: number;
  /** Tally stays up this long (or until music starts again). */
  tallyShowMs: number;
  /** A track that got within this of its end counts as completed. */
  completedWithinMs: number;
  /** A jump from beyond restartFromMs back to under restartToMs on the same track is a retake. */
  restartFromMs: number;
  restartToMs: number;
  /** Playback rate (mock fast-forward) for extrapolating positions between polls. */
  rate: number;
}

export const DIRECTOR_DEFAULTS: DirectorConfig = {
  endCardMs: 10_000,
  pausedToIdleMs: 60_000,
  idleTimeoutMs: 5 * 60_000,
  queueEndedMs: 20_000,
  tallyShowMs: 120_000,
  completedWithinMs: 8000,
  restartFromMs: 6000,
  restartToMs: 2500,
  rate: 1,
};

export interface Observation {
  np: NowPlaying | null;
  /** Wall-clock ms (Date.now()). */
  now: number;
}

export interface DecideInput {
  np: NowPlaying | null;
  posMs: number;
  now: number;
  lyrics: LyricsState;
  /** Something is queued after this song. */
  hasNext: boolean;
  /** Position by which the song's lyrics are done (0 = none to wait for). */
  lyricsDoneMs: number;
}

export const trackKey = (np: Pick<NowPlaying, 'trackId' | 'title' | 'artist'>): string =>
  np.trackId ?? `${np.title}|${np.artist}`;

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
  private inactiveSince: number | null = null;

  constructor(
    cfg: Partial<DirectorConfig> = {},
    history: Session[] = [],
    /** Called whenever the session changes (track added, outcome, end) — for persisting. */
    private readonly onSessionChange: (s: Session) => void = () => {},
  ) {
    this.cfg = { ...DIRECTOR_DEFAULTS, ...cfg };
    this.history = history;
  }

  /**
   * After a reload: a session that was still open picks up where it left off
   * if it was active recently; otherwise it's closed as of its last activity.
   */
  restore(open: Session, now: number): void {
    if (now - open.updatedAt < this.cfg.idleTimeoutMs && !this.session) {
      this.session = open;
      const cur = this.currentTrack();
      this.key = cur && cur.outcome === 'playing' ? cur.trackId : null;
      return;
    }
    for (const t of open.tracks) {
      if (t.outcome === 'playing') {
        t.outcome = 'skipped'; // we never saw it finish
        t.endedAt = open.updatedAt;
      }
    }
    open.endedAt = open.updatedAt;
    this.history.push(open);
    this.onSessionChange(open);
  }

  observe({ np, now }: Observation): void {
    const isTrack = !!np && np.kind === 'track';
    const active = isTrack && np!.isPlaying;
    const prevPos = this.lastPlaying ? this.lastPos + (now - this.lastAt) * this.cfg.rate : this.lastPos;
    const k = isTrack ? trackKey(np!) : null;
    let changed = false;

    if (active && this.tally) this.tally = null; // music again: the tally has had its moment

    if (active && !this.session) {
      this.session = { id: String(now), startedAt: now, endedAt: null, updatedAt: now, tracks: [] };
      this.key = null; // log the current song as the first of this shower
      changed = true;
    }

    if (k && k !== this.key) {
      if (this.key !== null) changed = this.closeCurrentTrack(prevPos, now) || changed;
      this.key = k;
      if (this.session) {
        this.session.tracks.push({
          trackId: k,
          title: np!.title,
          artist: np!.artist,
          startedAt: now,
          endedAt: null,
          outcome: 'playing',
          restarts: 0,
        });
        changed = true;
      }
    } else if (k && k === this.key) {
      if (prevPos > this.cfg.restartFromMs && np!.progressMs < this.cfg.restartToMs) {
        const cur = this.currentTrack();
        if (cur) {
          cur.restarts++;
          changed = true;
        }
      }
    }

    if (active) this.inactiveSince = null;
    else this.inactiveSince ??= now;

    if (this.session) {
      if (active) this.session.updatedAt = now;
      const idleFor = this.inactiveSince === null ? 0 : now - this.inactiveSince;
      const ranOut = this.lastDur > 0 && prevPos >= this.lastDur - this.cfg.completedWithinMs;
      if (idleFor >= this.cfg.idleTimeoutMs || (ranOut && idleFor >= this.cfg.queueEndedMs)) {
        this.finishSession(this.inactiveSince!, now);
        changed = false; // finishSession reports it
      }
    }

    if (np && isTrack) {
      this.lastPos = np.progressMs;
      this.lastDur = np.durationMs;
    }
    this.lastAt = now;
    this.lastPlaying = active;
    if (changed && this.session) this.onSessionChange(this.session);
  }

  decide(o: DecideInput): ScreenId {
    const { np, posMs, now } = o;
    if (this.tally) {
      if (now < this.tally.until) return 'tally';
      this.tally = null;
    }
    if (!np || np.kind !== 'track') return 'idle';
    if (!np.isPlaying && this.inactiveSince !== null && now - this.inactiveSince >= this.cfg.pausedToIdleMs) {
      return 'idle';
    }
    const left = np.durationMs - posMs;
    if (np.isPlaying && o.hasNext && np.durationMs > this.cfg.endCardMs * 3 && left <= this.cfg.endCardMs && posMs >= o.lyricsDoneMs) {
      return 'upnext';
    }
    if (o.lyrics === 'plain' || o.lyrics === 'none') return 'byheart';
    return 'singing';
  }

  private currentTrack(): PlayedTrack | null {
    const ts = this.session?.tracks;
    return ts && ts.length ? ts[ts.length - 1] : null;
  }

  /** Returns true if a track was closed. */
  private closeCurrentTrack(prevPos: number, now: number): boolean {
    const cur = this.currentTrack();
    if (!cur || cur.outcome !== 'playing') return false;
    cur.endedAt = now;
    cur.outcome = prevPos >= this.lastDur - this.cfg.completedWithinMs ? 'completed' : 'skipped';
    return true;
  }

  private finishSession(endedAt: number, now: number): void {
    const s = this.session;
    if (!s) return;
    const cur = this.currentTrack();
    if (cur && cur.outcome === 'playing') {
      cur.endedAt = endedAt;
      cur.outcome = this.lastPos >= this.lastDur - this.cfg.completedWithinMs ? 'completed' : 'skipped';
    }
    s.endedAt = endedAt;
    s.updatedAt = endedAt;
    this.session = null;
    this.key = null;
    this.history.push(s);
    this.onSessionChange(s);

    // A tally for anything worth tallying: at least one song sung to the end.
    if (s.tracks.some((t) => t.outcome === 'completed')) {
      this.tally = { session: s, stats: computeTally(s, this.history, now), until: now + this.cfg.tallyShowMs };
    }
  }
}
