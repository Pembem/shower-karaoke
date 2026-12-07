import { sectionIndexAt, type Section } from '../lyrics/sections';
import { el, mmss } from '../util/format';

/** Below this share of the song a block hides its label (it would only show "…"). */
const LABEL_MIN_SHARE = 0.06;

/**
 * The song's structure as a row of blocks sized by duration — Intro · Verse ·
 * Chorus · … — with the current one lit and filling as it plays.
 */
export class SectionStrip {
  readonly root = el('div', 'sec-strip');
  private blocks: HTMLElement[] = [];
  private fills: HTMLElement[] = [];
  private ref: readonly Section[] | null = null;
  private idx = -2;

  render(sections: readonly Section[], posMs: number, durationMs: number): void {
    if (sections !== this.ref) {
      this.ref = sections;
      this.idx = -2;
      const total = Math.max(1, durationMs, ...sections.map((s) => s.end));
      this.root.style.gridTemplateColumns = sections
        .map((s) => `minmax(0, ${Math.max(1, Math.round(((s.end - s.start) / total) * 1000))}fr)`)
        .join(' ');
      this.fills = sections.map(() => el('div', 'sec-fill'));
      this.blocks = sections.map((s, i) => {
        const narrow = (s.end - s.start) / total < LABEL_MIN_SHARE;
        return el('div', `sec-block ${s.kind}${narrow ? ' narrow' : ''}`, [
          el('div', 'sec-bar', [this.fills[i]]),
          el('div', 'sec-label', [s.name]),
        ]);
      });
      this.root.replaceChildren(...this.blocks);
      this.root.classList.toggle('empty', sections.length === 0);
    }
    if (!sections.length) return;

    const i = sectionIndexAt(sections, posMs);
    if (i !== this.idx) {
      this.idx = i;
      this.blocks.forEach((b, k) => b.classList.toggle('done', k < i));
      this.blocks.forEach((b, k) => b.classList.toggle('current', k === i));
      this.fills.forEach((f, k) => (f.style.transform = k < i ? 'scaleX(1)' : 'scaleX(0)'));
    }
    if (i >= 0) {
      const s = sections[i];
      const frac = Math.min(1, Math.max(0, (posMs - s.start) / Math.max(1, s.end - s.start)));
      this.fills[i].style.transform = `scaleX(${frac.toFixed(4)})`;
    }
  }
}

/** "Chorus in 0:12" / "Song ends in 0:31" for the section after the current one. */
export function nextSectionText(sections: readonly Section[], posMs: number, durationMs: number): string {
  if (!sections.length) return '';
  const i = sectionIndexAt(sections, posMs);
  const next = sections[i + 1];
  return next ? `${next.name} in ${mmss(next.start - posMs)}` : `Ends in ${mmss(durationMs - posMs)}`;
}
