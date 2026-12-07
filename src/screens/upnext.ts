import type { QueueItem } from '../playback/types';
import { el, mmss, setText } from '../util/format';

export interface UpNextFrame {
  /** Upcoming songs, soonest first (at least one). */
  queue: readonly QueueItem[];
  /** Time left in the current song. */
  leftMs: number;
  /** The card's full window, for the ring. */
  windowMs: number;
  /** The song that's ending. */
  nowTitle: string;
}

const SVG = 'http://www.w3.org/2000/svg';
const R = 54;
const CIRC = 2 * Math.PI * R;

export function titleSize(title: string): 'xl' | 'l' | 'm' {
  const n = title.length;
  return n <= 14 ? 'xl' : n <= 26 ? 'l' : 'm';
}

/** End-of-song card: the next song big, a countdown, and what follows it. */
export class UpNextScreen {
  readonly root: HTMLElement;
  private label = el('div', 'slot-label', ['Up next']);
  private ending = el('div', 'un-cue');
  private title = el('h1', 'un-title');
  private sub = el('div', 'un-sub');
  private ringNum = el('div', 'un-ring-num');
  private ringArc: SVGCircleElement;
  private startIn = el('div', 'un-start');
  private list = el('div', 'un-list');
  private aside: HTMLElement;
  private listKey = '';

  constructor() {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 120 120');
    svg.setAttribute('class', 'un-ring-svg');
    svg.setAttribute('aria-hidden', 'true');
    const track = document.createElementNS(SVG, 'circle');
    const arc = document.createElementNS(SVG, 'circle');
    for (const c of [track, arc]) {
      c.setAttribute('cx', '60');
      c.setAttribute('cy', '60');
      c.setAttribute('r', String(R));
    }
    track.setAttribute('class', 'un-ring-track');
    arc.setAttribute('class', 'un-ring-arc');
    arc.setAttribute('stroke-dasharray', CIRC.toFixed(2));
    svg.append(track, arc);
    this.ringArc = arc;

    this.aside = el('aside', 'un-set', [el('div', 'un-set-head', [el('div', 'un-set-title', ['After that'])]), this.list]);
    this.root = el('section', 'screen upnext', [
      el('div', 'un-main', [
        this.label,
        el('div', 'un-song', [this.ending, this.title, this.sub]),
        el('div', 'un-count', [el('div', 'un-ring', [svg, this.ringNum]), el('div', 'un-count-text', [this.startIn])]),
      ]),
      this.aside,
    ]);
  }

  render(f: UpNextFrame): void {
    const next = f.queue[0];
    setText(this.ending, `${f.nowTitle} is ending`);
    if (this.title.textContent !== next.title) {
      this.title.textContent = next.title;
      this.title.dataset.size = titleSize(next.title);
    }
    setText(this.sub, `${next.artist} · ${mmss(next.durationMs)}`);

    const secs = Math.max(1, Math.ceil(f.leftMs / 1000));
    setText(this.ringNum, String(secs));
    setText(this.startIn, `Starts in ${secs} second${secs === 1 ? '' : 's'}`);
    this.ringArc.setAttribute('stroke-dashoffset', (CIRC * (1 - Math.max(0, f.leftMs) / f.windowMs)).toFixed(1));

    const after = f.queue.slice(1);
    const key = after.map((q) => `${q.trackId}|${q.title}`).join();
    if (key !== this.listKey) {
      this.listKey = key;
      this.aside.classList.toggle('empty', after.length === 0);
      this.list.replaceChildren(
        ...after.map((q) =>
          el('div', 'un-row todo', [el('div', 'un-row-title', [q.title]), el('div', 'un-row-slot', [q.artist])]),
        ),
      );
    }
  }
}
