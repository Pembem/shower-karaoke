import { describe, expect, it } from 'vitest';
import { lineFraction, lineIndexAt, lineTiming, sungWordCount, wordMap } from '../src/lyrics/cursor';

const lines = [
  { t: 1000, text: 'one two three' },
  { t: 4000, text: '' },
  { t: 10000, text: 'four' },
];
const opts = { maxLineMs: 7000, msPerChar: 85 };

describe('lineIndexAt', () => {
  it('is -1 before the first line', () => {
    expect(lineIndexAt(lines, 0)).toBe(-1);
    expect(lineIndexAt(lines, 999)).toBe(-1);
  });
  it('finds the last line that has started', () => {
    expect(lineIndexAt(lines, 1000)).toBe(0);
    expect(lineIndexAt(lines, 3999)).toBe(0);
    expect(lineIndexAt(lines, 4000)).toBe(1);
    expect(lineIndexAt(lines, 99999)).toBe(2);
  });
  it('handles empty input', () => {
    expect(lineIndexAt([], 5)).toBe(-1);
  });
});

describe('lineTiming', () => {
  it('ends a little before the next line', () => {
    const t = lineTiming(lines, 0, 20000, { maxLineMs: 7000, msPerChar: 1000 });
    expect(t).toEqual({ start: 1000, end: 3750 });
  });
  it('caps by singing pace so a short line before a long gap does not crawl', () => {
    const t = lineTiming(lines, 2, 60000, opts); // "four" before a 50s outro → 3s floor
    expect(t.end - t.start).toBe(3000);
  });
  it('uses the full gap for a normally paced line', () => {
    const ballad = [{ t: 0, text: 'That forgets what it has seen' }, { t: 5200, text: 'next' }];
    expect(lineTiming(ballad, 0, 60000, opts).end).toBe(4950);
  });
  it('caps at maxLineMs', () => {
    const long = [{ t: 0, text: 'x'.repeat(500) }];
    expect(lineTiming(long, 0, 60000, opts).end).toBe(7000);
  });
});

describe('lineFraction', () => {
  it('clamps to 0..1 and is linear inside', () => {
    const tm = { start: 1000, end: 3000 };
    expect(lineFraction(tm, 500)).toBe(0);
    expect(lineFraction(tm, 2000)).toBe(0.5);
    expect(lineFraction(tm, 5000)).toBe(1);
  });
});

describe('word progress', () => {
  it('weights words by letters, ignoring punctuation', () => {
    const m = wordMap('a, bb!');
    // weights: a=1+2, bb=2+2 → 3/7, 7/7
    expect(m.cumEnd[0]).toBeCloseTo(3 / 7);
    expect(m.cumEnd[1]).toBe(1);
  });
  it('lights a word once the cursor passes its midpoint', () => {
    const m = wordMap('aa bb'); // each 4/8 → ends 0.5, 1.0 → mids 0.25, 0.75
    expect(sungWordCount(m, 0)).toBe(0);
    expect(sungWordCount(m, 0.24)).toBe(0);
    expect(sungWordCount(m, 0.26)).toBe(1);
    expect(sungWordCount(m, 0.8)).toBe(2);
    expect(sungWordCount(m, 1)).toBe(2);
  });
  it('is monotonic in fraction', () => {
    const m = wordMap('So turn it up and let the walls sing back');
    let prev = 0;
    for (let f = 0; f <= 1; f += 0.01) {
      const k = sungWordCount(m, f);
      expect(k).toBeGreaterThanOrEqual(prev);
      prev = k;
    }
    expect(prev).toBe(10);
  });
});
