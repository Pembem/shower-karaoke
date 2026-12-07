import { el, setText } from '../util/format';

/** Dim clock + "Ready". Repaints at most once a minute. */
export class IdleScreen {
  private clock = el('div', 'idle-clock');
  private note = el('div', 'idle-note');
  readonly root = el('section', 'screen idle', [this.clock, el('div', 'idle-ready', ['Ready']), this.note]);

  render(now: Date, note: string): void {
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    setText(this.clock, `${hh}:${mm}`);
    setText(this.note, note);
  }
}
