import { CONFIG } from '../config';
import type { LyricLine } from '../lyrics/lrc';
import {
  lineFraction,
  lineIndexAt,
  lineTiming,
  sungWordCount,
  wordMap,
  type LineTiming,
  type WordMap,
} from '../lyrics/cursor';
import type { ShowerSet } from '../set';
import { SongHeader } from './header';
import { el, mmss, setText } from '../util/format';

export interface SingingFrame {
  trackKey: string;
  title: string;
  artist: string;
  posMs: number;
  durationMs: number;
  lines: readonly LyricLine[];
  set: ShowerSet | null;
  /** Index into set.entries, or -1 when the track isn't part of the set. */
  slotIndex: number;
}

/** Size tier for the current line, by length — no measuring, no layout reads. */
export function currentLineSize(text: string): 'xl' | 'l' | 'm' | 's' {
  const n = text.length;
  if (n <= 48) return 'xl';
  if (n <= 72) return 'l';
  if (n <= 100) return 'm';
  return 's';
}

const BREAK = '· · ·';

export class SingingScreen {
  readonly root: HTMLElement;
  private header = new SongHeader();
  private lyrics: HTMLElement;
  private prev: HTMLElement;
  private cur: HTMLElement;
  private sung: HTMLElement;
  private rest: HTMLElement;
  private next: HTMLElement;
  private elapsed: HTMLElement;
  private total: HTMLElement;
  private fill: HTMLElement;
  private strip: HTMLElement;
  private segs: HTMLElement[] = [];

  // Cached per-line work.
  private trackKey = '';
  private lineIdx = -2;
  private timing: LineTiming | null = null;
  private words: WordMap | null = null;
  private sungCount = -1;
  private stripKey = '';

  constructor() {
    this.prev = el('p', 'line prev');
    this.sung = el('span', 'sung');
    this.rest = el('span', 'rest');
    this.cur = el('p', 'line cur', [this.sung, this.rest]);
    this.next = el('p', 'line next');
    this.lyrics = el('div', 'lyrics', [this.prev, this.cur, this.next]);

    this.elapsed = el('span', 'time');
    this.total = el('span', 'time');
    this.fill = el('div', 'bar-fill');
    this.strip = el('div', 'set-strip');

    this.root = el('section', 'screen singing', [
      this.header.root,
      this.lyrics,
      el('footer', 'bottom', [
        el('div', 'progress', [this.elapsed, el('div', 'bar', [this.fill]), this.total]),
        this.strip,
      ]),
    ]);
  }

  render(f: SingingFrame): void {
    if (f.trackKey !== this.trackKey) {
      this.trackKey = f.trackKey;
      this.lineIdx = -2;
    }

    this.header.render(f);
    this.root.classList.toggle('no-set', !(f.set && f.slotIndex >= 0));
    this.renderLyrics(f);
    this.renderFooter(f);
  }

  private renderLyrics(f: SingingFrame): void {
    const pos = f.posMs + CONFIG.lyricLeadMs;
    const i = lineIndexAt(f.lines, pos);

    if (i !== this.lineIdx) {
      const firstChange = this.lineIdx === -2;
      this.lineIdx = i;
      const at = (k: number) => (k >= 0 && k < f.lines.length ? f.lines[k].text : '');
      const curText = at(i);
      // Previous: the last non-empty line before this one (skip break markers).
      let p = i - 1;
      while (p >= 0 && !f.lines[p].text) p--;
      // Next: the next non-empty line.
      let n = i + 1;
      while (n < f.lines.length && !f.lines[n].text) n++;

      setText(this.prev, p >= 0 ? f.lines[p].text : '');
      setText(this.next, at(n));

      if (curText) {
        this.timing = lineTiming(f.lines, i, f.durationMs, CONFIG);
        this.words = wordMap(curText);
        this.cur.dataset.size = currentLineSize(curText);
        this.cur.classList.remove('is-break');
      } else {
        this.timing = null;
        this.words = null;
        this.cur.dataset.size = 'xl';
        this.cur.classList.add('is-break');
        setText(this.sung, '');
        setText(this.rest, BREAK);
      }
      this.sungCount = -1;

      if (!firstChange && typeof this.lyrics.animate === 'function') {
        // Compositor-only: transform + opacity.
        this.lyrics.animate(
          [
            { transform: 'translate3d(0, 18px, 0)', opacity: 0.55 },
            { transform: 'translate3d(0, 0, 0)', opacity: 1 },
          ],
          { duration: 260, easing: 'cubic-bezier(.2,.7,.3,1)' },
        );
      }
    }

    if (this.timing && this.words) {
      const k = sungWordCount(this.words, lineFraction(this.timing, pos));
      if (k !== this.sungCount) {
        this.sungCount = k;
        const w = this.words.words;
        this.sung.textContent = k > 0 ? w.slice(0, k).join(' ') + (k < w.length ? ' ' : '') : '';
        this.rest.textContent = w.slice(k).join(' ');
      }
    }
  }

  private renderFooter(f: SingingFrame): void {
    setText(this.elapsed, mmss(f.posMs));
    setText(this.total, mmss(f.durationMs));
    const frac = f.durationMs > 0 ? Math.min(1, f.posMs / f.durationMs) : 0;
    this.fill.style.transform = `scaleX(${frac.toFixed(4)})`;

    const stripKey = f.set && f.slotIndex >= 0 ? `${f.slotIndex}/${f.set.entries.length}` : '';
    if (stripKey !== this.stripKey) {
      this.stripKey = stripKey;
      this.strip.replaceChildren();
      this.segs = [];
      if (f.set && f.slotIndex >= 0) {
        f.set.entries.forEach((e, idx) => {
          const state = idx < f.slotIndex ? 'done' : idx === f.slotIndex ? 'current' : 'todo';
          const seg = el('div', `seg ${state}`, [el('div', 'seg-bar'), el('div', 'seg-label', [e.slot.short])]);
          this.segs.push(seg);
          this.strip.append(seg);
        });
      }
    }
  }
}
