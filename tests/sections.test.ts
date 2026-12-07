import { describe, expect, it } from 'vitest';
import { parseLrc, type LyricLine } from '../src/lyrics/lrc';
import kitchen from '../src/mock/lrc/kitchen-floor-disco.lrc?raw';
import { detectSections, normaliseLine, sectionIndexAt, sectionsFromOverride } from '../src/lyrics/sections';

/** Build lines from stanzas: each stanza's lines `step` apart, stanzas separated by `gap` of silence. */
function song(stanzas: string[][], opts: { start?: number; step?: number; gap?: number; blank?: boolean } = {}) {
  const { start = 10_000, step = 3000, gap = 8000, blank = false } = opts;
  const lines: LyricLine[] = [];
  let t = start;
  stanzas.forEach((s, i) => {
    for (const text of s) {
      lines.push({ t, text });
      t += step;
    }
    if (i < stanzas.length - 1) {
      if (blank) lines.push({ t, text: '' });
      t += gap - step;
    }
  });
  return { lines, end: t };
}

const V1 = ['a1', 'a2', 'a3', 'a4'];
const V2 = ['b1', 'b2', 'b3', 'b4'];
const V3 = ['c1', 'c2', 'c3', 'c4'];
const CH = ['Turn it up', 'Let it ring', 'Turn it up', 'Sing'];
const BR = ['hold on', 'not yet'];

const names = (lines: LyricLine[], dur: number) => detectSections(lines, dur).map((s) => s.name);

describe('detectSections', () => {
  it('labels verse / chorus / bridge with an intro, from silence gaps alone', () => {
    const { lines, end } = song([V1, CH, V2, CH, BR, CH]);
    expect(names(lines, end + 5000)).toEqual(['Intro', 'Verse 1', 'Chorus', 'Verse 2', 'Chorus', 'Bridge', 'Chorus']);
  });

  it('splits on blank stamped lines even without a long silence', () => {
    const { lines, end } = song([V1, CH, V2, CH], { gap: 3000, blank: true });
    expect(names(lines, end + 5000)).toEqual(['Intro', 'Verse 1', 'Chorus', 'Verse 2', 'Chorus']);
  });

  it('only calls the first non-repeating block after the second chorus a bridge', () => {
    const { lines, end } = song([V1, CH, V2, CH, BR, V3, CH]);
    expect(names(lines, end + 5000)).toEqual([
      'Intro', 'Verse 1', 'Chorus', 'Verse 2', 'Chorus', 'Bridge', 'Verse 3', 'Chorus',
    ]);
  });

  it('a block before the second chorus is never the bridge', () => {
    const { lines, end } = song([V1, CH, V2, V3, CH]);
    expect(names(lines, end + 5000)).not.toContain('Bridge');
  });

  it('splits verse from chorus inside one block when real LRC has no gaps between them', () => {
    // Verse and chorus sung back to back, no blank line or pause: one gap-block.
    const { lines, end } = song([[...V1, ...CH], [...V2, ...CH]]);
    expect(names(lines, end + 5000)).toEqual(['Intro', 'Verse 1', 'Chorus', 'Verse 2', 'Chorus']);
  });

  it('is all verses when nothing repeats', () => {
    const { lines, end } = song([V1, V2, V3]);
    expect(names(lines, end + 5000)).toEqual(['Intro', 'Verse 1', 'Verse 2', 'Verse 3']);
  });

  it('matches repeats despite case and punctuation', () => {
    const { lines, end } = song([V1, ['Turn it UP!', 'let it ring…', 'x'], V2, ['turn it up', 'Let it ring', 'y']]);
    expect(names(lines, end + 5000)).toEqual(['Intro', 'Verse 1', 'Chorus', 'Verse 2', 'Chorus']);
    expect(normaliseLine("Every tile’s a STADIUM, tonight!")).toBe('every tiles a stadium tonight');
  });

  it('a single shared line does not make a verse a chorus', () => {
    const { lines, end } = song([['a', 'b', 'c', 'shared'], ['d', 'e', 'f', 'shared']]);
    expect(names(lines, end + 5000)).toEqual(['Intro', 'Verse 1', 'Verse 2']);
  });

  it('no intro when singing starts straight away; first section starts at 0', () => {
    const { lines, end } = song([V1, CH], { start: 1000 });
    const s = detectSections(lines, end + 2000);
    expect(s[0]).toMatchObject({ name: 'Verse 1', start: 0 });
  });

  it('adds Break for long silences and Outro for a long ending', () => {
    const { lines, end } = song([V1, CH, V2], { gap: 20_000 });
    const s = detectSections(lines, end + 30_000);
    // CH appears once here, so it is not a chorus.
    expect(s.map((x) => x.name)).toEqual(['Intro', 'Verse 1', 'Break', 'Verse 2', 'Break', 'Verse 3', 'Outro']);
    // Contiguous timeline covering the whole song.
    for (let i = 1; i < s.length; i++) expect(s[i].start).toBe(s[i - 1].end);
    expect(s[s.length - 1].end).toBe(end + 30_000);
  });

  it('returns nothing for too few lines', () => {
    expect(detectSections([], 100_000)).toEqual([]);
    expect(detectSections([{ t: 0, text: 'solo' }], 100_000)).toEqual([]);
  });

  it('reads the bundled mock songs sensibly', () => {
    const s = detectSections(parseLrc(kitchen).lines, 150_000).map((x) => x.name);
    expect(s).toEqual(['Intro', 'Verse 1', 'Chorus', 'Verse 2', 'Chorus', 'Bridge', 'Chorus', 'Outro']);
  });
});

describe('sectionIndexAt', () => {
  const s = sectionsFromOverride({ sections: [{ name: 'Intro', startMs: 0 }, { name: 'Verse 1', startMs: 5000 }] }, 60_000);
  it('finds the containing section', () => {
    expect(sectionIndexAt(s, 0)).toBe(0);
    expect(sectionIndexAt(s, 4999)).toBe(0);
    expect(sectionIndexAt(s, 5000)).toBe(1);
  });
});

describe('sectionsFromOverride', () => {
  it('sorts, derives ends and kinds, drops blank names', () => {
    const s = sectionsFromOverride(
      { sections: [{ name: 'Chorus', startMs: 30_000 }, { name: ' ', startMs: 1 }, { name: 'Verse 1', startMs: 0 }] },
      90_000,
    );
    expect(s).toEqual([
      { kind: 'verse', name: 'Verse 1', start: 0, end: 30_000 },
      { kind: 'chorus', name: 'Chorus', start: 30_000, end: 90_000 },
    ]);
  });
});
