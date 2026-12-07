/**
 * Smooth playback position between polls.
 *
 * Each poll "anchors" the clock: at local time `at` (performance.now()), the
 * track was at `progressMs`. Between polls, position = anchor + elapsed while
 * playing. Small disagreements on re-anchor are slewed out over a short window
 * instead of jumping, so the highlight never stutters backwards by a few
 * hundred ms on every poll. Big disagreements (seek, restart, skip) snap.
 */

export interface ClockSnapshot {
  trackId: string | null;
  progressMs: number;
  durationMs: number;
  isPlaying: boolean;
}

export interface ClockOptions {
  /** Differences above this snap immediately (a seek or restart). */
  snapThresholdMs: number;
  /** Small differences are corrected over this many ms. Keep > snapThresholdMs so the shown position never runs backwards. */
  slewMs: number;
  /** Playback rate (1 for real Spotify; >1 for fast-forwarded mock demos). */
  rate: number;
}

const DEFAULTS: ClockOptions = { snapThresholdMs: 1500, slewMs: 2000, rate: 1 };

export class PlaybackClock {
  private trackId: string | null = null;
  private baseMs = 0;
  private baseAt = 0;
  private playing = false;
  private durationMs = 0;
  /** Correction still being eased in: remaining offset, and when it started. */
  private slewOffset = 0;
  private slewStart = 0;
  private readonly opts: ClockOptions;

  constructor(opts: Partial<ClockOptions> = {}) {
    this.opts = { ...DEFAULTS, ...opts };
  }

  /** Raw extrapolated position, ignoring slew. */
  private raw(now: number): number {
    const p = this.playing ? this.baseMs + (now - this.baseAt) * this.opts.rate : this.baseMs;
    return clamp(p, 0, this.durationMs || Number.POSITIVE_INFINITY);
  }

  /** Re-anchor from a poll. `at` is the local time the snapshot is valid for. */
  anchor(s: ClockSnapshot, at: number): { snapped: boolean; trackChanged: boolean } {
    const trackChanged = s.trackId !== this.trackId;
    const before = this.position(at);
    const diff = s.progressMs - before;
    const resumed = s.isPlaying && !this.playing;

    this.trackId = s.trackId;
    this.durationMs = s.durationMs;
    this.baseMs = s.progressMs;
    this.baseAt = at;
    this.playing = s.isPlaying;

    const snapped =
      trackChanged || resumed || !s.isPlaying || Math.abs(diff) > this.opts.snapThresholdMs;
    if (snapped) {
      this.slewOffset = 0;
    } else {
      // Keep showing roughly where we were, then ease to the truth.
      this.slewOffset = -diff;
      this.slewStart = at;
    }
    return { snapped, trackChanged };
  }

  position(now: number): number {
    let p = this.raw(now);
    if (this.slewOffset !== 0) {
      const k = (now - this.slewStart) / this.opts.slewMs;
      if (k >= 1) this.slewOffset = 0;
      else p += this.slewOffset * (1 - k);
    }
    return clamp(p, 0, this.durationMs || Number.POSITIVE_INFINITY);
  }

  get isPlaying(): boolean {
    return this.playing;
  }
  get currentTrackId(): string | null {
    return this.trackId;
  }
  get duration(): number {
    return this.durationMs;
  }
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}
