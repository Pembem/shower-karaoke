import { sectionIndexAt, type Section } from '../lyrics/sections';
import type { QueueItem } from '../playback/types';
import { el, mmss, setText } from '../util/format';
import { SongHeader } from './header';
import { NextSongLine } from './singing';

export interface ByHeartFrame {
  trackKey: string;
  title: string;
  artist: string;
  posMs: number;
  durationMs: number;
  /** Empty unless a manual section override exists (no synced lyrics to infer from). */
  sections: readonly Section[];
  next: QueueItem | null;
}

export function sectionNameSize(name: string): 'xl' | 'l' | 'm' {
  const n = name.length;
  return n <= 7 ? 'xl' : n <= 9 ? 'l' : 'm';
}

/** Songs without synced lyrics: the structure if known, else just the time left. */
export class ByHeartScreen {
  readonly root: HTMLElement;
  private header = new SongHeader();
  private now = el('div', 'bh-now', ['Now']);
  private name = el('div', 'bh-name');
  private countdown = el('div', 'bh-countdown');
  private blocks = el('div', 'bh-blocks');
  private progress: HTMLElement;
  private fill = el('div', 'bar-fill');
  private elapsed = el('span', 'time');
  private total = el('span', 'time');
  private blockEls: HTMLElement[] = [];
  private sectionsRef: readonly Section[] | null = null;
  private idx = -2;
  private nextSong = new NextSongLine();

  constructor() {
    this.progress = el('div', 'progress', [this.elapsed, el('div', 'bar', [this.fill]), this.total]);
    this.root = el('section', 'screen byheart', [
      this.header.root,
      el('div', 'bh-centre', [this.now, this.name, this.countdown]),
      el('footer', 'bh-bottom', [this.blocks, this.progress, this.nextSong.root]),
    ]);
  }

  render(f: ByHeartFrame): void {
    this.header.render(f);
    this.nextSong.render(f.next);
    const has = f.sections.length > 0;
    this.root.classList.toggle('no-sections', !has);

    if (!has) {
      // No structure to show: a plain "sing it from memory" with the time left.
      setText(this.now, 'No synced lyrics for this one');
      this.setName('By heart');
      setText(this.countdown, `${mmss(f.durationMs - f.posMs)} left in the song`);
      setText(this.elapsed, mmss(f.posMs));
      setText(this.total, mmss(f.durationMs));
      const frac = f.durationMs > 0 ? Math.min(1, f.posMs / f.durationMs) : 0;
      this.fill.style.transform = `scaleX(${frac.toFixed(4)})`;
      this.sectionsRef = null;
      return;
    }

    setText(this.now, 'Now');
    if (f.sections !== this.sectionsRef) {
      this.sectionsRef = f.sections;
      this.idx = -2;
      this.blocks.style.gridTemplateColumns = `repeat(${f.sections.length}, minmax(0, 1fr))`;
      this.blockEls = f.sections.map((s) => el('div', 'bh-block', [el('div', 'bh-block-bar'), el('div', 'bh-block-label', [s.name])]));
      this.blocks.replaceChildren(...this.blockEls);
    }

    const i = Math.max(0, sectionIndexAt(f.sections, f.posMs));
    if (i !== this.idx) {
      this.idx = i;
      this.setName(f.sections[i].name);
      this.blockEls.forEach((b, k) => (b.className = `bh-block ${k < i ? 'done' : k === i ? 'current' : 'todo'}`));
    }

    const next = f.sections[i + 1];
    setText(
      this.countdown,
      next ? `${next.name} in ${mmss(next.start - f.posMs)}` : `Song ends in ${mmss(f.durationMs - f.posMs)}`,
    );
  }

  private setName(name: string): void {
    const upper = name.toUpperCase();
    if (this.name.textContent !== upper) {
      this.name.textContent = upper;
      this.name.dataset.size = sectionNameSize(name);
    }
  }
}
