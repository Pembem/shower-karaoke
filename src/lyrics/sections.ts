/**
 * Song-structure guessing for the By heart screen. LRCLIB has no section
 * labels, so we infer them from synced lyrics:
 *
 *  1. Split lines into blocks at stanza breaks: a blank stamped line, or a
 *     silence noticeably longer than the song's typical line spacing.
 *  2. Lines whose text occurs more than once in the song "repeat"; a block
 *     is further split where it switches between repeating and
 *     non-repeating runs (≥2 lines). Repeating runs are Chorus.
 *  3. The first non-repeating block after the second chorus is the Bridge.
 *  4. Every other block is Verse 1, Verse 2, …
 *  5. A leading gap is the Intro; a long trailing gap the Outro; a long
 *     silence between blocks becomes a Break.
 *
 * Pure and isolated so it can be unit-tested and overridden per track.
 */
import type { LyricLine } from './lrc';

export type SectionKind = 'intro' | 'verse' | 'chorus' | 'bridge' | 'break' | 'outro';

export interface Section {
  kind: SectionKind;
  /** Display name: "Verse 2", "Chorus", "Bridge", "Intro", "Break", "Outro". */
  name: string;
  start: number;
  end: number;
}

export interface SectionOptions {
  /** Silence beyond the typical line spacing that splits a block. */
  gapMs: number;
  /** A leading gap at least this long becomes an Intro. */
  introMinMs: number;
  /** Silence between blocks (or at the end) at least this long becomes a Break / Outro. */
  breakMinMs: number;
  /** Fraction of a block's lines that must reappear elsewhere for it to be a chorus. */
  chorusShare: number;
}

export const SECTION_DEFAULTS: SectionOptions = {
  gapMs: 4000,
  introMinMs: 3000,
  breakMinMs: 12000,
  chorusShare: 0.5,
};

interface Block {
  lines: LyricLine[];
  start: number;
  /** Estimated time the last line finishes being sung. */
  sungEnd: number;
  kind?: 'verse' | 'chorus' | 'bridge';
}

export function normaliseLine(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function detectSections(
  lines: readonly LyricLine[],
  durationMs: number,
  options: Partial<SectionOptions> = {},
): Section[] {
  const o = { ...SECTION_DEFAULTS, ...options };
  const sung = lines.filter((l) => l.text);
  if (sung.length < 2) return [];

  const intervals: number[] = [];
  for (let i = 1; i < sung.length; i++) intervals.push(sung[i].t - sung[i - 1].t);
  const typical = Math.max(1000, median(intervals));
  // How long a line is assumed to last when we can't see where it ends.
  const lineLen = Math.min(typical, 6000);

  // 1. Blocks split on stanza breaks.
  const rawBlocks: Block[] = [];
  let cur: LyricLine[] = [];
  let sawBreak = false;
  let prev: LyricLine | null = null;
  for (const l of lines) {
    if (!l.text) {
      sawBreak = true;
      continue;
    }
    const silence = prev ? l.t - prev.t - typical : 0;
    if (cur.length && (sawBreak || silence > o.gapMs)) {
      rawBlocks.push(toBlock(cur, lineLen));
      cur = [];
    }
    cur.push(l);
    prev = l;
    sawBreak = false;
  }
  if (cur.length) rawBlocks.push(toBlock(cur, lineLen));

  // 2. Choruses. A line "repeats" if its text occurs more than once in the
  //    song. Real LRC files rarely mark stanzas, so within each block we also
  //    split where it switches between repeating and non-repeating lines
  //    (runs shorter than two lines are absorbed by their neighbour).
  const counts = new Map<string, number>();
  for (const b of rawBlocks) for (const l of b.lines) {
    const k = normaliseLine(l.text);
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const repeats = (l: LyricLine) => (counts.get(normaliseLine(l.text)) ?? 0) > 1;

  const blocks: Block[] = [];
  for (const b of rawBlocks) {
    const runs: { rep: boolean; lines: LyricLine[] }[] = [];
    for (const l of b.lines) {
      const rep = repeats(l);
      const last = runs[runs.length - 1];
      if (last && last.rep === rep) last.lines.push(l);
      else runs.push({ rep, lines: [l] });
    }
    // Absorb runs shorter than 2 lines into the previous run (or the next one if first).
    for (let i = 0; i < runs.length; ) {
      if (runs.length > 1 && runs[i].lines.length < 2) {
        if (i > 0) runs[i - 1].lines.push(...runs[i].lines);
        else runs[i + 1].lines.unshift(...runs[i].lines);
        runs.splice(i, 1);
        // Re-merge neighbours that now share a kind.
        if (i > 0 && i < runs.length && runs[i - 1].rep === runs[i].rep) {
          runs[i - 1].lines.push(...runs[i].lines);
          runs.splice(i, 1);
        }
        i = Math.max(0, i - 1);
      } else i++;
    }
    for (const r of runs) {
      const blk = toBlock(r.lines, lineLen);
      blk.kind = r.rep && r.lines.filter(repeats).length >= Math.ceil(r.lines.length * o.chorusShare) ? 'chorus' : 'verse';
      blocks.push(blk);
    }
  }

  // 3. Bridge.
  let choruses = 0;
  for (const b of blocks) {
    if (b.kind === 'chorus') choruses++;
    else if (choruses >= 2) {
      b.kind = 'bridge';
      break;
    }
  }

  // 4–5. Lay out sections on the timeline.
  const out: Section[] = [];
  const firstStart = blocks[0].start;
  if (firstStart >= o.introMinMs) out.push({ kind: 'intro', name: 'Intro', start: 0, end: firstStart });

  let verse = 0;
  blocks.forEach((b, bi) => {
    const nextStart = bi + 1 < blocks.length ? blocks[bi + 1].start : durationMs;
    const start = bi === 0 && firstStart < o.introMinMs ? 0 : b.start;
    const kind = b.kind!;
    const name = kind === 'verse' ? `Verse ${++verse}` : kind === 'chorus' ? 'Chorus' : 'Bridge';
    const silence = nextStart - b.sungEnd;
    const isLast = bi === blocks.length - 1;
    if (silence >= o.breakMinMs) {
      out.push({ kind, name, start, end: b.sungEnd });
      out.push(
        isLast
          ? { kind: 'outro', name: 'Outro', start: b.sungEnd, end: nextStart }
          : { kind: 'break', name: 'Break', start: b.sungEnd, end: nextStart },
      );
    } else {
      out.push({ kind, name, start, end: nextStart });
    }
  });

  return out;
}

function toBlock(lines: LyricLine[], lineLen: number): Block {
  return { lines, start: lines[0].t, sungEnd: lines[lines.length - 1].t + lineLen };
}

/** Index of the section containing posMs, or -1. */
export function sectionIndexAt(sections: readonly Section[], posMs: number): number {
  for (let i = sections.length - 1; i >= 0; i--) if (posMs >= sections[i].start) return i;
  return -1;
}

/**
 * Manual override (stored per track, edited in the set builder): just names
 * and start times; ends are derived.
 */
export interface SectionOverride {
  sections: { name: string; startMs: number }[];
}

export function sectionsFromOverride(o: SectionOverride, durationMs: number): Section[] {
  const sorted = [...o.sections].filter((s) => s.name.trim()).sort((a, b) => a.startMs - b.startMs);
  return sorted.map((s, i) => ({
    kind: kindFromName(s.name),
    name: s.name.trim(),
    start: Math.max(0, s.startMs),
    end: i + 1 < sorted.length ? sorted[i + 1].startMs : durationMs,
  }));
}

function kindFromName(name: string): SectionKind {
  const n = name.toLowerCase();
  if (n.startsWith('chorus') || n.startsWith('refrain') || n.startsWith('hook')) return 'chorus';
  if (n.startsWith('bridge') || n.startsWith('middle')) return 'bridge';
  if (n.startsWith('intro')) return 'intro';
  if (n.startsWith('outro') || n.startsWith('end')) return 'outro';
  if (n.startsWith('break') || n.startsWith('solo') || n.startsWith('instrumental')) return 'break';
  return 'verse';
}
