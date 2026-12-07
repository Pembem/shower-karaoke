/**
 * Hand-fixing a song's sections (Setup → "Sections"). A draft is just names
 * and start times, kept sorted; verses are renumbered on every change, so you
 * only ever pick "Verse" and the numbers take care of themselves.
 * Pure, unit-tested.
 */
import type { Section } from './sections';

export interface DraftSection {
  name: string;
  startMs: number;
}

export const SECTION_NAMES = ['Intro', 'Verse', 'Pre-chorus', 'Chorus', 'Bridge', 'Break', 'Outro'] as const;

/** "Verse 2" → "Verse". */
export function baseName(name: string): string {
  return name.replace(/\s+\d+$/, '').trim();
}

/** The next name in SECTION_NAMES (unknown names start the cycle over). */
export function cycleName(name: string): string {
  const i = SECTION_NAMES.indexOf(baseName(name) as (typeof SECTION_NAMES)[number]);
  return SECTION_NAMES[(i + 1) % SECTION_NAMES.length];
}

/** Sorts and renames verses Verse 1, Verse 2, … (a lone verse stays "Verse 1" too, as detection does). */
export function normalise(draft: readonly DraftSection[]): DraftSection[] {
  const sorted = [...draft].sort((a, b) => a.startMs - b.startMs);
  let verse = 0;
  return sorted.map((s) => {
    const base = baseName(s.name);
    return base === 'Verse' ? { name: `Verse ${++verse}`, startMs: s.startMs } : { name: base, startMs: s.startMs };
  });
}

export function draftFrom(sections: readonly Section[]): DraftSection[] {
  return normalise(sections.map((s) => ({ name: s.name, startMs: Math.round(s.start) })));
}

/**
 * Starts a new section at `posMs` (rounded to a tenth of a second). It takes
 * the name the song is switching to most often: after a verse, a chorus; else a verse.
 */
export function markAt(draft: readonly DraftSection[], posMs: number): DraftSection[] {
  const t = Math.max(0, Math.round(posMs / 100) * 100);
  if (draft.some((s) => Math.abs(s.startMs - t) < 1000)) return normalise(draft);
  const before = [...draft].filter((s) => s.startMs <= t).pop();
  const name = before && baseName(before.name) === 'Verse' ? 'Chorus' : 'Verse';
  return normalise([...draft, { name, startMs: t }]);
}

export function rename(draft: readonly DraftSection[], i: number): DraftSection[] {
  return normalise(draft.map((s, k) => (k === i ? { ...s, name: cycleName(s.name) } : s)));
}

/** Removing a section hands its time to the one before it. */
export function remove(draft: readonly DraftSection[], i: number): DraftSection[] {
  const out = draft.filter((_, k) => k !== i);
  // Keep the song covered from the start.
  if (i === 0 && out.length) out[0] = { ...out[0], startMs: 0 };
  return normalise(out);
}

/** Moves a section's start, never past its neighbours (keeps ≥1s between). */
export function nudge(draft: readonly DraftSection[], i: number, deltaMs: number, durationMs: number): DraftSection[] {
  const prev = i > 0 ? draft[i - 1].startMs + 1000 : 0;
  const next = i + 1 < draft.length ? draft[i + 1].startMs - 1000 : Math.max(0, durationMs - 1000);
  return normalise(
    draft.map((s, k) => (k === i ? { ...s, startMs: Math.min(next, Math.max(prev, s.startMs + deltaMs)) } : s)),
  );
}
