/** What's playing, normalised from Spotify (or the mock). */
export type ItemKind = 'track' | 'episode' | 'ad' | 'unknown';

export interface NowPlaying {
  kind: ItemKind;
  /** Spotify track id (null for local files, ads, episodes). */
  trackId: string | null;
  title: string;
  /** All artists, for display ("A, B"). */
  artist: string;
  /** First credited artist, for lyrics lookups. */
  primaryArtist: string;
  album: string;
  durationMs: number;
  progressMs: number;
  isPlaying: boolean;
  isLocal: boolean;
  /** performance.now() at which progressMs was true (midpoint of the request). */
  sampledAt?: number;
}

/** A song waiting in the player's queue. */
export interface QueueItem {
  trackId: string | null;
  title: string;
  artist: string;
  durationMs: number;
}

export interface PlaybackSource {
  readonly name: 'mock' | 'spotify';
  /** null = nothing playing / no active device. Throws on network/auth trouble. */
  poll(): Promise<NowPlaying | null>;
  /** What plays after the current item, soonest first. Throws on network/auth trouble. */
  queue(): Promise<QueueItem[]>;
  restart(): Promise<void>;
  seekBy(deltaMs: number): Promise<void>;
  skip(): Promise<void>;
}
