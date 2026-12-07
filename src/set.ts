/**
 * The shower set: 5 slots, each holding one track. On the iPad the set is
 * derived from the "Shower Set" playlist order (position n → slot n); the
 * mapping to the currently playing track is by track id.
 */
import { SLOTS, type SlotDef } from './config';
import { cleanTitle } from './lyrics/match';

export interface SetEntry {
  slot: SlotDef;
  trackId: string;
  title: string;
  artist: string;
  durationMs: number;
}

export interface ShowerSet {
  entries: SetEntry[];
}

export function buildSetFromOrderedTracks(
  tracks: readonly { id: string; title: string; artist: string; durationMs: number }[],
): ShowerSet {
  return {
    entries: tracks.slice(0, SLOTS.length).map((t, i) => ({
      slot: SLOTS[i],
      trackId: t.id,
      title: t.title,
      artist: t.artist,
      durationMs: t.durationMs,
    })),
  };
}

const norm = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export interface TrackRef {
  trackId: string | null;
  title?: string;
  /** Display artist(s), "A, B". */
  artist?: string;
  durationMs?: number;
}

/**
 * Index into set.entries for a playing track, or -1 if it's not in the set.
 * Matches by track id first. Spotify sometimes plays a relinked copy of a
 * playlist track under a different id (and no longer says so since Feb 2026),
 * so fall back to same cleaned title + first artist + length within 3s.
 */
export function slotIndexForTrack(set: ShowerSet | null, t: TrackRef | null): number {
  if (!set || !t) return -1;
  if (t.trackId) {
    const byId = set.entries.findIndex((e) => e.trackId === t.trackId);
    if (byId >= 0) return byId;
  }
  if (!t.title || !t.artist || !t.durationMs) return -1;
  const title = norm(cleanTitle(t.title));
  const artist = norm(t.artist.split(',')[0]);
  return set.entries.findIndex(
    (e) =>
      norm(cleanTitle(e.title)) === title &&
      norm(e.artist.split(',')[0]) === artist &&
      Math.abs(e.durationMs - t.durationMs!) <= 3000,
  );
}

/** Remaining set time: rest of the current track plus every later slot. */
export function timeLeftInSetMs(set: ShowerSet, index: number, positionMs: number): number {
  if (index < 0 || index >= set.entries.length) return 0;
  let left = Math.max(0, set.entries[index].durationMs - positionMs);
  for (let i = index + 1; i < set.entries.length; i++) left += set.entries[i].durationMs;
  return left;
}

export function totalSetMs(set: ShowerSet): number {
  return set.entries.reduce((a, e) => a + e.durationMs, 0);
}
