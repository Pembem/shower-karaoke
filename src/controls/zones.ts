import { el } from '../util/format';
import { PressInterpreter, type PressAction, type PressOptions } from './press';

export interface ZoneSpec {
  side: 'left' | 'right';
  label: string;
  icon: string;
  /** Shown briefly while a hold action repeats ("Back 10s"). */
  holdLabel?: string;
  press?: Partial<PressOptions>;
  onTap: () => Promise<void>;
  onHold?: () => Promise<void>;
}

/**
 * Two big, quiet touch zones in the bottom corners. Water-resistant: every
 * press goes through PressInterpreter (see press.ts for what gets ignored).
 */
export class TouchControls {
  readonly root = el('div', 'controls');
  private toast = el('div', 'controls-toast');
  private toastTimer = 0;

  constructor(specs: ZoneSpec[]) {
    for (const s of specs) this.root.append(this.zone(s));
    this.root.append(this.toast);
  }

  set visible(v: boolean) {
    this.root.classList.toggle('hidden', !v);
  }

  showError(msg: string): void {
    this.toast.textContent = msg;
    this.toast.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove('show'), 4000);
  }

  private zone(s: ZoneSpec): HTMLElement {
    const label = el('span', 'zone-label', [s.label]);
    const z = el('div', `zone ${s.side}`, [el('span', 'zone-icon', [s.icon]), label]);
    z.setAttribute('role', 'button');
    z.setAttribute('aria-label', s.label);
    const p = new PressInterpreter(s.press);
    let ticker = 0;
    let labelTimer = 0;

    const fire = (actions: PressAction[]) => {
      for (const a of actions) {
        const run = a === 'hold' ? s.onHold : s.onTap;
        if (!run) continue;
        z.classList.remove('fired');
        void z.offsetWidth; // restart the flash animation
        z.classList.add('fired');
        if (a === 'hold' && s.holdLabel) {
          label.textContent = s.holdLabel;
          clearTimeout(labelTimer);
          labelTimer = window.setTimeout(() => (label.textContent = s.label), 1500);
        }
        run().catch((e) => this.showError(errorText(e)));
      }
    };
    const sync = () => z.classList.toggle('pressing', p.pressing);
    const stopTicker = () => {
      clearInterval(ticker);
      ticker = 0;
    };

    z.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        z.setPointerCapture(e.pointerId);
      } catch {
        /* fine */
      }
      p.down(e.pointerId, performance.now(), e.clientX, e.clientY);
      sync();
      if (!ticker && p.o.holdMs) {
        ticker = window.setInterval(() => {
          fire(p.tick(performance.now()));
          sync();
        }, 100);
      }
    });
    z.addEventListener('pointermove', (e) => {
      p.move(e.pointerId, e.clientX, e.clientY);
      sync();
    });
    z.addEventListener('pointerup', (e) => {
      fire(p.up(e.pointerId, performance.now()));
      sync();
      if (!p.pressing) stopTicker();
    });
    z.addEventListener('pointercancel', (e) => {
      p.cancel(e.pointerId);
      sync();
      if (!p.pressing) stopTicker();
    });
    z.addEventListener('contextmenu', (e) => e.preventDefault());
    return z;
  }
}

function errorText(e: unknown): string {
  const status = (e as { status?: number } | null)?.status;
  if (status === 403) return 'Spotify refused — controls need Premium';
  if (status === 404) return 'No active Spotify device';
  return 'Couldn’t reach Spotify';
}
