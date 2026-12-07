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

export interface PlaybackSource {
  readonly name: 'mock' | 'spotify';
  /** null = nothing playing / no active device. Throws on network/auth trouble. */
  poll(): Promise<NowPlaying | null>;
  restart(): Promise<void>;
  seekBy(deltaMs: number): Promise<void>;
  skip(): Promise<void>;
}
