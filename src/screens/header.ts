import { pad2 } from '../config';
import { timeLeftInSetMs, type ShowerSet } from '../set';
import { el, mmss, setText } from '../util/format';

/** Slot label, title, artist and the "left in the set" clock — shared by Singing and By heart. */
export class SongHeader {
  readonly root: HTMLElement;
  private slotLabel = el('div', 'slot-label');
  private title = el('h1', 'title');
  private artist = el('div', 'artist');
  private clock = el('div', 'set-clock-big');
  private clockBox: HTMLElement;

  constructor() {
    this.clockBox = el('div', 'set-clock', [this.clock, el('div', 'set-clock-label', ['left in the set'])]);
    this.root = el('header', 'top', [el('div', 'meta', [this.slotLabel, this.title, this.artist]), this.clockBox]);
  }

  render(f: { title: string; artist: string; set: ShowerSet | null; slotIndex: number; posMs: number }): void {
    setText(this.title, f.title);
    setText(this.artist, f.artist);
    const inSet = !!f.set && f.slotIndex >= 0;
    this.root.classList.toggle('no-set', !inSet);
    if (!inSet || !f.set) return;
    const slot = f.set.entries[f.slotIndex].slot;
    setText(this.slotLabel, `${pad2(slot.n)} · ${slot.header}`);
    setText(this.clock, mmss(timeLeftInSetMs(f.set, f.slotIndex, f.posMs)));
  }
}
