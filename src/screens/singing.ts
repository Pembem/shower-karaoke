import { CONFIG } from '../config';
import type { LyricLine } from '../lyrics/lrc';
import {
  backingMask,
  countdownDots,
  LEAD_IN,
  leadInAt,
  lineFraction,
  lineIndexAt,
  lineTiming,
  sungWordCount,
  wordMap,
  type LineTiming,
  type WordMap,
} from '../lyrics/cursor';
import type { Section } from '../lyrics/sections';
import type { QueueItem } from '../playback/types';
import { SongHeader } from './header';
import { SectionStrip } from './sectionstrip';
import { el, mmss, setText } from '../util/format';

export interface SingingFrame {
  trackKey: string;
  title: string;
  artist: string;
  posMs: number;
  durationMs: number;
  lines: readonly LyricLine[];
  sections: readonly Section[];
  /** The song after this one, if anything is queued. */
  next: QueueItem | null;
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

/** A lyric line as word spans; bracketed backing vocals get their own class. */
function wordSpans(text: string): HTMLSpanElement[] {
  const words = text.split(/\s+/).filter(Boolean);
  const bv = backingMask(words);
  return words.map((w, k) => el('span', bv[k] ? 'w bv' : 'w', [w]));
}

/** Fills a (non-current) line, keeping backing vocals styled. */
function setLine(node: HTMLElement, text: string): void {
  if (node.dataset.text === text) return;
  node.dataset.text = text;
  const spans = wordSpans(text);
  node.replaceChildren(...spans.flatMap((sp, k) => (k ? [' ', sp] : [sp])));
}

type LyricMode =
  /** A line is being sung. */
  | { kind: 'line'; i: number }
  /** Long intro / instrumental, the next line still far off: a card with time left. */
  | { kind: 'card'; next: number; intro: boolean }
  /** The next line is coming after a gap: shown early, with 3-2-1 dots. */
  | { kind: 'upcoming'; next: number }
  /** A short break marker, or nothing to show. */
  | { kind: 'break'; i: number };

export class SingingScreen {
  readonly root: HTMLElement;
  private header = new SongHeader();
  private lyrics: HTMLElement;
  private prev: HTMLElement;
  private cur: HTMLElement;
  private next: HTMLElement;
  private wordEls: HTMLSpanElement[] = [];
  private dots: HTMLElement[] = [];
  private cardTime: HTMLElement = el('span', 'card-time');
  private elapsed: HTMLElement;
  private total: HTMLElement;
  private fill: HTMLElement;
  private sections = new SectionStrip();
  private nextSong = new NextSongLine();

  // Cached per-line work.
  private trackKey = '';
  private modeKey = '';
  private timing: LineTiming | null = null;
  private words: WordMap | null = null;
  private sungCount = -1;

  constructor() {
    this.prev = el('p', 'line prev');
    this.cur = el('p', 'line cur');
    this.next = el('p', 'line next');
    this.lyrics = el('div', 'lyrics', [this.prev, this.cur, this.next]);

    this.elapsed = el('span', 'time');
    this.total = el('span', 'time');
    this.fill = el('div', 'bar-fill');

    this.root = el('section', 'screen singing', [
      el('div', 'head', [this.header.root, this.sections.root]),
      this.lyrics,
      el('footer', 'bottom', [
        el('div', 'progress', [this.elapsed, el('div', 'bar', [this.fill]), this.total]),
        this.nextSong.root,
      ]),
    ]);
  }

  render(f: SingingFrame): void {
    if (f.trackKey !== this.trackKey) {
      this.trackKey = f.trackKey;
      this.modeKey = '';
    }

    // Sections come from lyric times, so they run on the lyrics' clock (with its lead).
    const lyricPos = f.posMs + CONFIG.lyricLeadMs;
    this.header.render({ ...f, posMs: lyricPos });
    this.sections.render(f.sections, lyricPos, f.durationMs);
    this.renderLyrics(f);
    this.renderFooter(f);
  }

  private lyricMode(lines: readonly LyricLine[], pos: number, durationMs: number): LyricMode {
    const lead = leadInAt(lines, pos, durationMs, CONFIG);
    if (lead) {
      if (lead.msUntil > LEAD_IN.previewMs) {
        const sungBefore = lines.slice(0, lead.next).some((l) => l.text && l.t <= pos);
        return { kind: 'card', next: lead.next, intro: !sungBefore };
      }
      return { kind: 'upcoming', next: lead.next };
    }
    const i = lineIndexAt(lines, pos);
    return i >= 0 && lines[i].text ? { kind: 'line', i } : { kind: 'break', i };
  }

  private renderLyrics(f: SingingFrame): void {
    const pos = f.posMs + CONFIG.lyricLeadMs;
    const lines = f.lines;
    const mode = this.lyricMode(lines, pos, f.durationMs);
    const key = mode.kind === 'line' || mode.kind === 'break' ? `${mode.kind}${mode.i}` : `${mode.kind}${mode.next}`;

    if (key !== this.modeKey) {
      const prevKey = this.modeKey;
      this.modeKey = key;
      const text = (k: number) => (k >= 0 && k < lines.length ? lines[k].text : '');
      const nonEmptyAfter = (k: number) => {
        let n = k + 1;
        while (n < lines.length && !lines[n].text) n++;
        return n;
      };
      const nonEmptyBefore = (k: number) => {
        let p = k - 1;
        while (p >= 0 && !lines[p].text) p--;
        return p;
      };
      this.timing = null;
      this.words = null;
      this.wordEls = [];
      this.dots = [];
      this.sungCount = -1;
      this.cur.className = 'line cur';
      this.prev.className = 'line prev';

      switch (mode.kind) {
        case 'line': {
          const t = text(mode.i);
          setLine(this.prev, text(nonEmptyBefore(mode.i)));
          setLine(this.next, text(nonEmptyAfter(mode.i)));
          this.timing = lineTiming(lines, mode.i, f.durationMs, CONFIG);
          this.words = wordMap(t);
          this.setCurWords(t);
          this.cur.dataset.size = currentLineSize(t);
          break;
        }
        case 'upcoming': {
          const t = text(mode.next);
          // The dots take the previous line's slot, so nothing shifts when singing starts.
          this.prev.className = 'line prev is-dots';
          this.prev.dataset.text = '';
          this.dots = [0, 1, 2].map(() => el('span', 'dot'));
          this.prev.replaceChildren(...this.dots);
          setLine(this.next, text(nonEmptyAfter(mode.next)));
          this.setCurWords(t);
          this.cur.classList.add('upcoming');
          this.cur.dataset.size = currentLineSize(t);
          break;
        }
        case 'card': {
          setLine(this.prev, '');
          setLine(this.next, text(mode.next));
          this.cur.classList.add('is-card');
          this.cur.dataset.size = 'xl';
          this.cur.dataset.text = '';
          this.cur.replaceChildren(el('span', 'card-name', [mode.intro ? 'Intro' : 'Instrumental']), ' ', this.cardTime);
          break;
        }
        case 'break': {
          setLine(this.prev, text(nonEmptyBefore(mode.i + 1)));
          setLine(this.next, text(nonEmptyAfter(mode.i)));
          this.cur.classList.add('is-break');
          this.cur.dataset.size = 'xl';
          this.cur.dataset.text = '';
          this.cur.replaceChildren(el('span', 'w', [BREAK]));
          break;
        }
      }

      // Slide in a new line — but not when the previewed line simply starts being sung.
      const sameLine = mode.kind === 'line' && prevKey === `upcoming${mode.i}`;
      if (prevKey && !sameLine && typeof this.lyrics.animate === 'function') {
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

    // Per-frame updates.
    if (mode.kind === 'card') {
      setText(this.cardTime, mmss(lines[mode.next].t - pos));
    } else if (mode.kind === 'upcoming') {
      const lit = countdownDots(lines[mode.next].t - pos);
      this.dots.forEach((d, k) => d.classList.toggle('on', k < lit));
    } else if (this.timing && this.words) {
      const k = sungWordCount(this.words, lineFraction(this.timing, pos));
      if (k !== this.sungCount) {
        this.sungCount = k;
        this.wordEls.forEach((w, n) => w.classList.toggle('on', n < k));
      }
    }
  }

  private setCurWords(text: string): void {
    this.wordEls = wordSpans(text);
    this.cur.dataset.text = text;
    this.cur.replaceChildren(...this.wordEls.flatMap((sp, k) => (k ? [' ', sp] : [sp])));
  }

  private renderFooter(f: SingingFrame): void {
    setText(this.elapsed, mmss(f.posMs));
    setText(this.total, mmss(f.durationMs));
    const frac = f.durationMs > 0 ? Math.min(1, f.posMs / f.durationMs) : 0;
    this.fill.style.transform = `scaleX(${frac.toFixed(4)})`;

    this.nextSong.render(f.next);
  }
}

/** "Next  Title — Artist" in the footer, between the two control corners. */
export class NextSongLine {
  readonly root = el('div', 'next-song');
  private label = el('span', 'next-label', ['Next']);
  private text = el('span', 'next-text');

  constructor() {
    this.root.append(this.label, this.text);
  }

  render(next: QueueItem | null): void {
    this.root.classList.toggle('empty', !next);
    setText(this.text, next ? `${next.title} — ${next.artist}` : '');
  }
}
