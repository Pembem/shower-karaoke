/**
 * Kiosk settings, changed from the hidden Setup screen. Stored in
 * localStorage on this device.
 */
import { TOKENS } from './config';

export interface Settings {
  /** Use the fake player + invented songs instead of Spotify. */
  testMode: boolean;
  playlistId: string | null;
  playlistName: string | null;
  accent: string;
  /** Lyric text scale: 0.9 / 1 / 1.12. */
  textScale: number;
}

export const ACCENTS = ['#F5B53D', '#5CC8D6', '#FF7A59', '#B7E36A'] as const;
export const TEXT_SCALES = [
  { label: 'Smaller', value: 0.9 },
  { label: 'Normal', value: 1 },
  { label: 'Bigger', value: 1.12 },
] as const;

const KEY = 'sk.settings';
const DEFAULTS: Settings = { testMode: false, playlistId: null, playlistName: null, accent: TOKENS.accent, textScale: 1 };

export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const next = { ...loadSettings(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  return next;
}

export function applyLook(s: Settings): void {
  const root = document.documentElement.style;
  root.setProperty('--accent', s.accent);
  root.setProperty('--ts', String(s.textScale));
}
