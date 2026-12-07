import { CONFIG, pad2 } from '../config';
import { timeLeftInSetMs, type ShowerSet } from '../set';
import { el, mmss, setText } from '../util/format';

export interface UpNextFrame {
  set: ShowerSet;
  slotIndex: number;
  title: string;
  artist: string;
  durationMs: number;
  posMs: number;
  /** How long Up next stays up. */
  windowMs: number;
}

const SVG = 'http://www.w3.org/2000/svg';
const R = 54;
const CIRC = 2 * Math.PI * R;

export function titleSize(title: string): 'xl' | 'l' | 'm' {
  const n = title.length;
  return n <= 14 ? 'xl' : n <= 26 ? 'l' : 'm';
}

export class UpNextScreen {
  readonly root: HTMLElement;
  private label = el('div', 'slot-label');
  private cue = el('div', 'un-cue');
  private title = el('h1', 'un-title');
  private sub = el('div', 'un-sub');
  private ringNum = el('div', 'un-ring-num');
  private ringArc: SVGCircleElement;
  private startIn = el('div', 'un-start');
  private setLeft = el('div', 'un-set-left');
  private list = el('div', 'un-list');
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

    this.root = el('section', 'screen upnext', [
      el('div', 'un-main', [
        this.label,
        el('div', 'un-song', [this.cue, this.title, this.sub]),
        el('div', 'un-count', [
          el('div', 'un-ring', [svg, this.ringNum]),
          el('div', 'un-count-text', [this.startIn, el('div', 'un-hint', [CONFIG.controlsHint])]),
        ]),
      ]),
      el('aside', 'un-set', [el('div', 'un-set-head', [el('div', 'un-set-title', ['Tonight’s set']), this.setLeft]), this.list]),
    ]);
  }

  render(f: UpNextFrame): void {
    const slot = f.set.entries[f.slotIndex].slot;
    setText(this.label, `Up next · ${pad2(slot.n)} · ${slot.upNext}`);
    setText(this.cue, slot.cue);
    if (this.title.textContent !== f.title) {
      this.title.textContent = f.title;
      this.title.dataset.size = titleSize(f.title);
    }
    setText(this.sub, `${f.artist} · ${mmss(f.durationMs)}`);

    const remaining = Math.max(0, f.windowMs - f.posMs);
    const secs = Math.max(1, Math.ceil(remaining / 1000));
    setText(this.ringNum, String(secs));
    setText(this.startIn, `Lyrics in ${secs} second${secs === 1 ? '' : 's'}`);
    this.ringArc.setAttribute('stroke-dashoffset', (CIRC * (1 - remaining / f.windowMs)).toFixed(1));

    setText(this.setLeft, `${mmss(timeLeftInSetMs(f.set, f.slotIndex, f.posMs))} left`);

    const key = `${f.slotIndex}|${f.set.entries.map((e) => e.trackId).join()}`;
    if (key !== this.listKey) {
      this.listKey = key;
      this.list.replaceChildren(
        ...f.set.entries.map((e, i) =>
          el('div', `un-row ${i < f.slotIndex ? 'done' : i === f.slotIndex ? 'current' : 'todo'}`, [
            el('div', 'un-row-slot', [`${pad2(e.slot.n)} · ${e.slot.short}`]),
            el('div', 'un-row-title', [e.title]),
          ]),
        ),
      );
    }
  }
}
