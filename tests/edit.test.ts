import { describe, expect, it } from 'vitest';
import { cycleName, markAt, normalise, nudge, remove, rename, type DraftSection } from '../src/lyrics/edit';

const d = (...xs: [string, number][]): DraftSection[] => xs.map(([name, startMs]) => ({ name, startMs }));
const names = (x: DraftSection[]) => x.map((s) => `${s.name}@${s.startMs / 1000}`);

describe('section editing', () => {
  it('numbers verses in time order', () => {
    expect(names(normalise(d(['Chorus', 40_000], ['Verse 3', 10_000], ['Verse', 60_000], ['Intro', 0])))).toEqual([
      'Intro@0', 'Verse 1@10', 'Chorus@40', 'Verse 2@60',
    ]);
  });

  it('cycles names, wrapping round', () => {
    expect(cycleName('Verse 2')).toBe('Pre-chorus');
    expect(cycleName('Outro')).toBe('Intro');
    expect(cycleName('Solo')).toBe('Intro');
  });

  it('renaming renumbers the verses after it', () => {
    const x = rename(d(['Verse 1', 0], ['Verse 2', 20_000], ['Verse 3', 40_000]), 1);
    expect(names(x)).toEqual(['Verse 1@0', 'Pre-chorus@20', 'Verse 2@40']);
  });

  it('marking after a verse starts a chorus, otherwise a verse', () => {
    let x = markAt(d(['Intro', 0], ['Verse 1', 8000]), 31_234);
    expect(names(x)).toEqual(['Intro@0', 'Verse 1@8', 'Chorus@31.2']);
    x = markAt(x, 55_000);
    expect(names(x)).toEqual(['Intro@0', 'Verse 1@8', 'Chorus@31.2', 'Verse 2@55']);
  });

  it('marking right on top of an existing start does nothing', () => {
    expect(names(markAt(d(['Verse 1', 10_000]), 10_400))).toEqual(['Verse 1@10']);
  });

  it('removing hands time to the previous section; removing the first keeps the song covered', () => {
    expect(names(remove(d(['Intro', 0], ['Verse 1', 8000], ['Verse 2', 30_000]), 1))).toEqual(['Intro@0', 'Verse 1@30']);
    expect(names(remove(d(['Intro', 0], ['Verse 1', 8000]), 0))).toEqual(['Verse 1@0']);
  });

  it('nudging stops a second short of the neighbours', () => {
    const x = d(['Intro', 0], ['Verse 1', 8000], ['Chorus', 20_000]);
    expect(nudge(x, 1, -10_000, 60_000)[1].startMs).toBe(1000);
    expect(nudge(x, 1, 50_000, 60_000)[1].startMs).toBe(19_000);
    expect(nudge(x, 2, 90_000, 60_000)[2].startMs).toBe(59_000);
    expect(nudge(x, 1, 1000, 60_000)[1].startMs).toBe(9000);
  });
});
