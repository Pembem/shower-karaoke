/**
 * Everything tunable lives here. The accent is the only colour that changes;
 * Setup (milestone 2+) will persist overrides on top of these defaults.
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

  /** Target set length used by the tally (configurable in the set builder later). */
  targetSetMs: 14 * 60 * 1000,

  /** Restart / skip live in the bottom corners (milestone 4). Shown as a hint on Up next. */
  controlsHint: 'Restart and skip: bottom corners',
} as const;

export interface SlotDef {
  /** 1-based slot number shown as "01". */
  n: number;
  /** Short name used in the set strip and set list. */
  short: string;
  /** Header label on the singing screen (after "0n · "). */
  header: string;
  /** Label used on the Up next screen ("Up next · 04 · Conditioner in"). */
  upNext: string;
  /** One-line cue above the title on Up next. */
  cue: string;
  /** Whether this slot is shown as by-heart (no lyric text). */
  byHeart: boolean;
}

export const SLOTS: readonly SlotDef[] = [
  { n: 1, short: 'Warm-up', header: 'Warm-up — water’s heating', upNext: 'Water’s heating', cue: 'Warm-up. Ease into it.', byHeart: false },
  { n: 2, short: 'The big one', header: 'Rinse — the big one', upNext: 'Hands free', cue: 'The big one. Go loud.', byHeart: false },
  { n: 3, short: 'By heart', header: 'Shampoo — eyes shut, you know this one', upNext: 'Shampoo in', cue: 'Eyes shut. No lyrics needed.', byHeart: true },
  { n: 4, short: 'Ballad', header: 'Conditioner in — ballad', upNext: 'Conditioner in', cue: 'Ballad time. Lyrics on.', byHeart: false },
  { n: 5, short: 'Closer', header: 'Final rinse — the closer', upNext: 'Final rinse', cue: 'Last one. Then towel.', byHeart: false },
];

export const pad2 = (n: number): string => String(n).padStart(2, '0');
