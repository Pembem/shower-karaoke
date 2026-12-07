/**
 * Everything tunable lives here. The accent is the only colour that changes;
 * Setup persists overrides (accent, text size) on top of these defaults.
 */

export const TOKENS = {
  bg: '#0E0F11',
  card: '#17181B',
  divider: '#2A2C31',
  text: '#F4F4F2',
  secondary: '#9A9FA8',
  muted: '#6E737C',
  accent: '#F5B53D',
} as const;

export const CONFIG = {
  accent: TOKENS.accent,

  /** Design canvas size. The stage scales this to the real viewport (1024×768 on the iPad). */
  designWidth: 1080,
  designHeight: 810,

  /** Spotify's reported progress trails what you hear over Bluetooth by a bit. Positive = show lyrics earlier. */
  lyricLeadMs: 250,

  /** Polling cadence for GET /me/player/currently-playing. */
  pollPlayingMs: 2500,
  pollPausedMs: 6000,
  pollIdleMs: 15000,

  /**
   * A synced line with no following line (or a huge gap) is capped at this for
   * word-progress purposes, so the highlight doesn't crawl through a 20s instrumental.
   */
  maxLineMs: 7000,
  /** Rough singing pace used to cap a line's highlight duration: ms per character. */
  msPerChar: 85,

  /** The Up next card takes over for the last this-many ms of a song (once its lyrics are done). */
  endCardMs: 10_000,
  /** How many queued songs the Up next card lists. */
  upNextCount: 3,
} as const;
