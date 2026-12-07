import { sectionIndexAt, type Section } from '../lyrics/sections';
import { el, setText } from '../util/format';
import { nextSectionText } from './sectionstrip';

/** Title and artist on the left; the section you're in, big, on the right. */
export class SongHeader {
  readonly root: HTMLElement;
  private title = el('h1', 'title');
  private artist = el('div', 'artist');
  private section = el('div', 'hd-section');
  private sectionNext = el('div', 'hd-section-next');

  constructor() {
    this.root = el('header', 'top', [
      el('div', 'meta', [this.title, this.artist]),
      el('div', 'hd-sec', [this.section, this.sectionNext]),
    ]);
  }

  render(f: { title: string; artist: string; sections: readonly Section[]; posMs: number; durationMs: number }): void {
    setText(this.title, f.title);
    setText(this.artist, f.artist);
    const i = f.sections.length ? sectionIndexAt(f.sections, f.posMs) : -1;
    setText(this.section, i >= 0 ? f.sections[i].name : '');
    setText(this.sectionNext, i >= 0 ? nextSectionText(f.sections, f.posMs, f.durationMs) : '');
  }
}
