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
/** Countdown digits, in SVG units (the ring's viewBox is 120). */
const NUM_SIZE = 58;
const NUM_FONT = (px: number) => `700 ${px}px "Space Grotesk", system-ui, sans-serif`;

let measureCtx: CanvasRenderingContext2D | null | undefined;
const offsets = new Map<string, { x: number; y: number }>();

/**
 * Where to put a number's baseline so its *drawn* digits sit dead centre in
 * the ring. Browsers place text in a line box differently (Safari vs
 * Chrome), so this measures the glyphs themselves.
 */
export function numberPosition(text: string): { x: number; y: number } {
  const hit = offsets.get(text);
  if (hit) return hit;
  measureCtx ??= document.createElement('canvas').getContext('2d');
  const ctx = measureCtx;
  let pos = { x: 60 - (text.length * NUM_SIZE * 0.6) / 2, y: 60 + NUM_SIZE * 0.35 }; // rough fallback
  if (ctx) {
    ctx.font = NUM_FONT(100);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText(text);
    const k = NUM_SIZE / 100;
    if (m.actualBoundingBoxAscent > 0) {
      pos = {
        x: 60 - ((m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2) * k,
        y: 60 + ((m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2) * k,
      };
      // Only trust it once the real font is in (else it's the fallback's shape).
      if (!document.fonts || document.fonts.check(NUM_FONT(100))) offsets.set(text, pos);
    }
  }
  return pos;
}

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
  private ringNum: SVGTextElement;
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
    // Start the arc at 12 o'clock (rotating only the arc keeps the number upright).
    arc.setAttribute('transform', 'rotate(-90 60 60)');
    const num = document.createElementNS(SVG, 'text');
    num.setAttribute('class', 'un-ring-num');
    num.setAttribute('font-size', String(NUM_SIZE));
    svg.append(track, arc, num);
    this.ringArc = arc;
    this.ringNum = num;

    this.aside = el('aside', 'un-set', [el('div', 'un-set-head', [el('div', 'un-set-title', ['After that'])]), this.list]);
    this.root = el('section', 'screen upnext', [
      el('div', 'un-main', [
        this.label,
        el('div', 'un-song', [this.ending, this.title, this.sub]),
        el('div', 'un-count', [el('div', 'un-ring', [svg]), el('div', 'un-count-text', [this.startIn])]),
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
    const label = String(secs);
    if (this.ringNum.textContent !== label || !this.ringNum.hasAttribute('x')) {
      const at = numberPosition(label);
      this.ringNum.textContent = label;
      this.ringNum.setAttribute('x', at.x.toFixed(2));
      this.ringNum.setAttribute('y', at.y.toFixed(2));
    }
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
