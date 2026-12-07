import type { NowPlaying, PlaybackSource, QueueItem } from './types';
import { MOCK_QUEUE, type MockTrack } from '../mock/library';

/**
 * A fake Spotify: plays the mock tracks back-to-back on a virtual clock.
 * `speed` > 1 fast-forwards for demos. Polls return a tiny bit of jitter and
 * lag, like the real API, so the interpolating clock gets exercised.
 */
export class MockSource implements PlaybackSource {
  readonly name = 'mock' as const;
  private tracks: readonly MockTrack[];
  private index: number;
  /** Track position at `since` (performance.now()), in track ms. */
  private posMs: number;
  private since: number;
  private playing = true;
  private stopped = false;
  private speed: number;

  constructor(
    opts: { startIndex?: number; startAtMs?: number; speed?: number; queue?: readonly MockTrack[] } = {},
    private readonly now: () => number = () => performance.now(),
  ) {
    this.tracks = opts.queue ?? MOCK_QUEUE;
    this.index = Math.min(Math.max(0, opts.startIndex ?? 0), this.tracks.length - 1);
    this.posMs = opts.startAtMs ?? 0;
    this.since = this.now();
    this.speed = opts.speed ?? 1;
  }

  /** Advance virtual time, rolling over into the next track(s). */
  private advance(): void {
    const t = this.now();
    if (this.playing && !this.stopped) {
      this.posMs += (t - this.since) * this.speed;
      while (!this.stopped && this.posMs >= this.tracks[this.index].durationMs) {
        this.posMs -= this.tracks[this.index].durationMs;
        if (this.index + 1 >= this.tracks.length) {
          this.stopped = true;
          this.posMs = 0;
        } else {
          this.index++;
        }
      }
    }
    this.since = t;
  }

  async poll(): Promise<NowPlaying | null> {
    this.advance();
    if (this.stopped) return null;
    const tr = this.tracks[this.index];
    // Spotify's reported progress is typically a little stale.
    const lag = 80 + Math.random() * 160;
    return {
      kind: 'track',
      trackId: tr.id,
      title: tr.title,
      artist: tr.artist,
      primaryArtist: tr.artist,
      album: tr.album,
      durationMs: tr.durationMs,
      progressMs: Math.max(0, Math.round(this.posMs - (this.playing ? lag : 0))),
      isPlaying: this.playing,
      isLocal: false,
    };
  }

  async queue(): Promise<QueueItem[]> {
    this.advance();
    if (this.stopped) return [];
    return this.tracks.slice(this.index + 1).map((t) => ({
      trackId: t.id,
      title: t.title,
      artist: t.artist,
      durationMs: t.durationMs,
    }));
  }

  /** The app's clock must interpolate at the same rate. */
  get playbackRate(): number {
    return this.speed;
  }

  async restart(): Promise<void> {
    this.advance();
    this.posMs = 0;
  }

  async seekBy(deltaMs: number): Promise<void> {
    this.advance();
    this.posMs = Math.max(0, this.posMs + deltaMs);
  }

  async skip(): Promise<void> {
    this.advance();
    if (this.index + 1 >= this.tracks.length) this.stopped = true;
    else this.index++;
    this.posMs = 0;
  }

  // Desktop-only demo controls (keyboard in mock mode).
  togglePause(): void {
    this.advance();
    this.playing = !this.playing;
  }
  async previous(): Promise<void> {
    this.advance();
    this.index = Math.max(0, this.index - 1);
    this.posMs = 0;
    this.stopped = false;
  }
  reset(index = 0): void {
    this.index = index;
    this.posMs = 0;
    this.stopped = false;
    this.playing = true;
    this.since = this.now();
  }
}
