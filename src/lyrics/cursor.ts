import type { LyricLine } from './lrc';

/**
 * Index of the line active at `posMs`: the last line with t <= pos.
 * -1 before the first line. Binary search — called every frame.
 */
export function lineIndexAt(lines: readonly LyricLine[], posMs: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t <= posMs) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

export interface LineTiming {
  start: number;
  /** When the highlight should reach the end of the line. */
  end: number;
}

/**
 * How long line i is "sung" for. Bounded by the next line's start, a hard cap,
 * and a per-character pace — so a short line before a long instrumental
 * doesn't crawl. `trackEndMs` bounds the last line.
 */
export function lineTiming(
  lines: readonly LyricLine[],
  i: number,
  trackEndMs: number,
  opts: { maxLineMs: number; msPerChar: number },
): LineTiming {
  const start = lines[i].t;
  const nextStart = i + 1 < lines.length ? lines[i + 1].t : trackEndMs;
  const gap = Math.max(0, nextStart - start);
  // Leave a small breath before the next line so the line completes visibly.
  const natural = gap > 600 ? gap - 250 : gap;
  // Only when the gap is far longer than the words could take (a line followed
  // by an instrumental) do we fall back to a plausible singing pace.
  const paceLimit = Math.max(3000, lines[i].text.length * opts.msPerChar * 2.2);
  return { start, end: start + Math.max(1, Math.min(natural, opts.maxLineMs, paceLimit)) };
}

/** 0..1 progress through a line's sung window. */
export function lineFraction(timing: LineTiming, posMs: number): number {
  if (posMs <= timing.start) return 0;
  if (posMs >= timing.end) return 1;
  return (posMs - timing.start) / (timing.end - timing.start);
}

/**
 * Split a line into words with cumulative weights so we can estimate
 * word-level progress without word stamps. Weight = letters + a constant per
 * word (short words still take a beat to sing).
 */
export interface WordMap {
  words: string[];
  /** cumEnd[k] = fraction of the line at which word k is finished. */
  cumEnd: number[];
}

export function wordMap(text: string): WordMap {
  const words = text.split(/\s+/).filter(Boolean);
  const weights = words.map((w) => w.replace(/[^\p{L}\p{N}]/gu, '').length + 2);
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let acc = 0;
  const cumEnd = weights.map((w) => (acc += w) / total);
  return { words, cumEnd };
}

/**
 * Number of words to paint as already-sung at `fraction`. A word lights up
 * when the cursor is halfway through it, which reads as "on the beat".
 */
export function sungWordCount(map: WordMap, fraction: number): number {
  if (fraction <= 0) return 0;
  if (fraction >= 1) return map.words.length;
  let prevEnd = 0;
  for (let k = 0; k < map.cumEnd.length; k++) {
    const mid = (prevEnd + map.cumEnd[k]) / 2;
    if (fraction < mid) return k;
    prevEnd = map.cumEnd[k];
  }
  return map.words.length;
}
