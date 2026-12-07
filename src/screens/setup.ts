import type { CurrentSong } from '../app';
import { draftFrom, markAt, nudge, remove, rename, type DraftSection } from '../lyrics/edit';
import { sectionIndexAt, sectionsFromOverride, type SectionOverride } from '../lyrics/sections';
import { ACCENTS, TEXT_SCALES, type Settings } from '../settings';
import { el, mmss } from '../util/format';
import { PressInterpreter, type PressAction } from '../controls/press';

export interface SetupHooks {
  settings: () => Settings;
  save: (patch: Partial<Settings>) => void;
  loggedIn: () => boolean;
  /** Permissions the current login lacks (it predates a newer one). */
  missingScopes: () => string[];
  connect: () => void;
  disconnect: () => void;
  /** This device's login as copyable text (null if signed out). */
  exportLogin: () => string | null;
  /** Takes over a login pasted from another device; rejects with a readable message. */
  importLogin: (text: string) => Promise<void>;
  /** Showers logged on this device (not in test mode). */
  showerCount: () => number;
  /** Downloads the shower log as JSON. */
  exportLog: () => void;
  /** Opens the Shower Wrapped view. */
  openWrapped: () => void;
  /** The song playing now (for the section editor). */
  currentSong: () => CurrentSong | null;
  /** Saves hand-made sections; null goes back to automatic. */
  saveSections: (trackId: string, o: SectionOverride | null) => Promise<void>;
  /** Switching mock/Spotify rebuilds everything: simplest is a reload. */
  reload: () => void;
}

/**
 * Opened from the gear in the top-left corner (the kiosk is locked with
 * Guided Access). Big rows, used with dry hands, but still ≥88px targets.
 */
export class SetupScreen {
  readonly root = el('section', 'setup');
  private body = el('div', 'setup-body');
  private message = '';
  /** Section editor draft, while editing. */
  private edit: { song: CurrentSong; draft: DraftSection[] } | null = null;
  private editTimer = 0;
  /** Moving the login to another device: 'confirm' → (clipboard failed) 'manual'. */
  private transfer: { mode: 'confirm' } | { mode: 'manual'; text: string } | null = null;
  private importing = false;

  constructor(private readonly h: SetupHooks) {
    const close = el('button', 'setup-btn setup-close', ['Done']);
    close.addEventListener('click', () => this.close());
    this.root.append(el('div', 'setup-head', [el('h1', 'setup-title', ['Setup']), close]), this.body);
  }

  open(message = ''): void {
    this.message = message;
    this.edit = null;
    this.transfer = null;
    this.render();
    document.getElementById('app')!.append(this.root);
  }

  close(): void {
    this.root.remove();
    this.stopEditTimer();
  }

  get isOpen(): boolean {
    return this.root.isConnected;
  }

  private button(label: string, onClick: () => void, cls = ''): HTMLButtonElement {
    const b = el('button', `setup-btn ${cls}`, [label]);
    b.addEventListener('click', onClick);
    return b;
  }

  private group(title: string, ...children: (Node | string)[]): HTMLElement {
    return el('div', 'setup-group', [el('h2', 'setup-group-title', [title]), ...children]);
  }

  private note(text: string): HTMLElement {
    return el('p', 'setup-note', [text]);
  }

  render(): void {
    const s = this.h.settings();
    const parts: HTMLElement[] = [];
    if (this.message) parts.push(el('div', 'setup-message', [this.message]));

    // Spotify
    if (s.testMode) {
      parts.push(this.group('Spotify', this.note('Test mode is on: the fake player is running, Spotify isn’t used.')));
    } else if (this.h.loggedIn()) {
      const missing = this.h.missingScopes();
      parts.push(
        this.group(
          'Spotify',
          this.note(
            missing.length
              ? 'Connected, but this login is missing a permission the app now needs. Reconnect once to add it.'
              : 'Connected. The login stays on this device and refreshes itself.',
          ),
          el('div', 'setup-row', [
            ...(missing.length ? [this.button('Reconnect Spotify', () => this.h.connect(), 'primary')] : []),
            this.button('Copy login for another device', () => {
              this.transfer = { mode: 'confirm' };
              this.render();
            }),
            this.button('Disconnect Spotify', () => {
              this.h.disconnect();
              this.render();
            }, 'quiet'),
          ]),
          ...this.transferPanel(),
        ),
      );
    } else {
      const field = el('textarea', 'setup-paste');
      field.placeholder = 'Or press and hold here, then Paste';
      field.rows = 2;
      field.setAttribute('autocapitalize', 'off');
      field.setAttribute('autocorrect', 'off');
      field.spellcheck = false;
      parts.push(
        this.group(
          'Spotify',
          this.note('Not connected. You’ll sign in on Spotify’s page and come straight back.'),
          this.button('Connect Spotify', () => this.h.connect(), 'primary'),
          el('h3', 'setup-sub', ['Sign-in not working here?']),
          this.note(
            'Sign in on your Mac or iPhone instead: open this same page there, connect Spotify, then in Setup tap “Copy login for another device”. Then paste it here.',
          ),
          el('div', 'setup-row', [
            this.button(this.importing ? 'Checking…' : 'Paste login', () => void this.pasteFromClipboard(field)),
          ]),
          field,
          this.button('Use the login in the box', () => void this.useLogin(field.value), 'quiet'),
        ),
      );
    }

    parts.push(this.sectionsGroup());

    // Shower log
    const n = this.h.showerCount();
    parts.push(
      this.group(
        'Shower log',
        this.note(
          s.testMode
            ? 'Test mode doesn’t log showers.'
            : n
              ? `${n} shower${n === 1 ? '' : 's'} logged on this iPad. The log never leaves it unless you export it.`
              : 'No showers logged yet. Each one is saved on this iPad when the music stops.',
        ),
        ...(n && !s.testMode
          ? [
              el('div', 'setup-row', [
                this.button('Shower Wrapped', () => this.h.openWrapped(), 'primary'),
                this.button('Export as JSON', () => this.h.exportLog()),
              ]),
            ]
          : []),
      ),
    );

    // Look
    parts.push(
      this.group(
        'Accent colour',
        el(
          'div',
          'setup-row',
          ACCENTS.map((c) => {
            const b = this.button('', () => {
              this.h.save({ accent: c });
              this.render();
            }, `swatch${s.accent.toLowerCase() === c.toLowerCase() ? ' selected' : ''}`);
            b.style.background = c;
            b.setAttribute('aria-label', `Accent ${c}`);
            return b;
          }),
        ),
      ),
      this.group(
        'Lyrics size',
        el(
          'div',
          'setup-row',
          TEXT_SCALES.map((t) =>
            this.button(t.label, () => {
              this.h.save({ textScale: t.value });
              this.render();
            }, s.textScale === t.value ? 'selected' : ''),
          ),
        ),
      ),
      this.group(
        'Test mode',
        this.note('Plays invented demo songs on a fake player, no Spotify needed.'),
        this.button(s.testMode ? 'Test mode is ON — turn off' : 'Turn test mode on', () => {
          this.h.save({ testMode: !s.testMode });
          this.h.reload();
        }, s.testMode ? 'selected' : ''),
      ),
    );

    this.body.replaceChildren(...parts);
  }

  // ---------- Moving the login between devices ----------

  private transferPanel(): HTMLElement[] {
    const t = this.transfer;
    if (!t) return [];
    const cancel = this.button('Cancel', () => {
      this.transfer = null;
      this.render();
    }, 'quiet');
    if (t.mode === 'confirm') {
      return [
        el('div', 'setup-callout', [
          this.note(
            'This copies your Spotify login so you can paste it into Setup on the iPad, and signs this device out (two devices can’t share one login — they’d keep knocking each other out). The copied text unlocks your Spotify playback for this app: paste it only into Shower Karaoke.',
          ),
          el('div', 'setup-row', [this.button('Copy and sign out here', () => void this.copyLogin(), 'primary'), cancel]),
        ]),
      ];
    }
    // Clipboard refused: show it to copy by hand.
    const box = el('textarea', 'setup-paste');
    box.readOnly = true;
    box.rows = 3;
    box.value = t.text;
    return [
      el('div', 'setup-callout', [
        this.note('Couldn’t copy automatically. Select all of this and copy it, then tap “Done, sign out here”.'),
        box,
        el('div', 'setup-row', [
          this.button('Done, sign out here', () => this.finishCopy(), 'primary'),
          cancel,
        ]),
      ]),
    ];
  }

  private async copyLogin(): Promise<void> {
    const text = this.h.exportLogin();
    if (!text) {
      this.transfer = null;
      this.message = 'This device isn’t signed in any more.';
      return this.render();
    }
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      this.transfer = { mode: 'manual', text };
      return this.render();
    }
    this.finishCopy();
  }

  private finishCopy(): void {
    this.transfer = null;
    this.h.disconnect();
    this.message =
      'Login copied, and this device is signed out. On the iPad: tap the gear (top left) for Setup, then tap “Paste login”. Afterwards, copy something else here so the login doesn’t sit on the clipboard.';
    this.render();
  }

  private async pasteFromClipboard(field: HTMLTextAreaElement): Promise<void> {
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      this.message = 'Couldn’t read the clipboard. Press and hold in the box, tap Paste, then “Use the login in the box”.';
      this.render();
      field.focus();
      return;
    }
    await this.useLogin(text);
  }

  private async useLogin(text: string): Promise<void> {
    if (this.importing) return;
    this.importing = true;
    this.render();
    try {
      await this.h.importLogin(text);
      this.message = 'Spotify connected. Press play on your phone and sing.';
    } catch (e) {
      this.message = e instanceof Error ? e.message : String(e);
    }
    this.importing = false;
    this.render();
  }

  // ---------- Sections: fix the verse/chorus labels of the song playing now ----------

  private sectionsGroup(): HTMLElement {
    const title = 'Sections';
    if (this.edit) return this.sectionEditor(title, this.edit);

    const song = this.h.currentSong();
    if (!song) {
      return this.group(title, this.note('Play a song, then open Setup while it plays to fix its verse / chorus labels.'));
    }
    const state = song.overridden
      ? 'Using the sections you set.'
      : song.sections.length
        ? 'Guessed from the lyrics.'
        : 'No synced lyrics, so no sections yet — you can mark them yourself as it plays.';
    return this.group(
      title,
      this.note(`${song.title} — ${song.artist}. ${state}`),
      ...(song.sections.length
        ? [el('div', 'setup-chips', song.sections.map((x) => el('span', 'setup-chip', [`${x.name} ${mmss(x.start)}`])))]
        : []),
      this.button('Fix sections', () => {
        this.edit = { song, draft: draftFrom(song.sections) };
        this.render();
      }, 'primary'),
    );
  }

  private sectionEditor(title: string, e: { song: CurrentSong; draft: DraftSection[] }): HTMLElement {
    const set = (draft: DraftSection[]) => {
      e.draft = draft;
      this.render();
    };
    const dur = e.song.durationMs;
    const rows = e.draft.map((x, i) =>
      el('div', 'setup-sec-row', [
        el('span', 'setup-sec-time', [mmss(x.startMs)]),
        this.button(x.name, () => set(rename(e.draft, i)), 'setup-sec-name'),
        this.button('−1s', () => set(nudge(e.draft, i, -1000, dur)), 'small'),
        this.button('+1s', () => set(nudge(e.draft, i, 1000, dur)), 'small'),
        this.button('Remove', () => set(remove(e.draft, i)), 'small quiet'),
      ]),
    );
    const mark = this.button('Mark a new section here', () => set(markAt(e.draft, this.livePos(e))), 'primary');
    const g = this.group(
      title,
      this.note(
        `${e.song.title}. Tap a name to change it (Intro → Verse → Pre-chorus → Chorus → Bridge → Break → Outro); verses number themselves. Keep the song playing and tap “Mark” when a new part starts.`,
      ),
      el('div', 'setup-sec-list', rows.length ? rows : [this.note('No sections yet.')]),
      mark,
      el('div', 'setup-row', [
        this.button('Save', () => void this.saveEdit(e, e.draft), 'primary'),
        this.button('Cancel', () => {
          this.edit = null;
          this.render();
        }, 'quiet'),
        ...(e.song.overridden
          ? [this.button(e.song.canDetect ? 'Back to automatic' : 'Clear my sections', () => void this.saveEdit(e, null), 'quiet')]
          : []),
      ]),
    );
    // Live: the Mark button shows the time it would mark, and the row you're in is lit.
    this.stopEditTimer();
    const tick = () => {
      if (!this.isOpen) return this.stopEditTimer();
      const pos = this.livePos(e);
      mark.textContent = `Mark a new section here (${mmss(pos)})`;
      const cur = sectionIndexAt(sectionsFromOverride({ sections: e.draft }, dur), pos);
      rows.forEach((r, k) => r.classList.toggle('current', k === cur));
    };
    tick();
    this.editTimer = window.setInterval(tick, 500);
    return g;
  }

  private livePos(e: { song: CurrentSong }): number {
    const now = this.h.currentSong();
    return now && now.trackId === e.song.trackId ? now.posMs : e.song.posMs;
  }

  private async saveEdit(e: { song: CurrentSong }, draft: DraftSection[] | null): Promise<void> {
    try {
      await this.h.saveSections(e.song.trackId, draft ? { sections: draft } : null);
      this.message = draft ? `Saved sections for ${e.song.title}.` : `${e.song.title} is back to guessed sections.`;
    } catch (err) {
      this.message = `Couldn’t save: ${err instanceof Error ? err.message : String(err)}`;
    }
    this.edit = null;
    this.stopEditTimer();
    this.render();
  }

  private stopEditTimer(): void {
    clearInterval(this.editTimer);
    this.editTimer = 0;
  }
}

/**
 * The settings button: a quiet gear in the top-left corner of the window.
 * A deliberate tap (or a hold) opens Setup; water is filtered the same way
 * as Restart / Skip, so a droplet or a smear won't open it mid-song.
 */
export function attachSetupButton(onOpen: () => void): HTMLElement {
  const btn = el('div', 'setup-gear');
  btn.setAttribute('role', 'button');
  btn.setAttribute('aria-label', 'Settings');
  btn.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6a.5.5 0 0 0 .1-.6l-2-3.5a.5.5 0 0 0-.6-.2l-2.5 1a7.4 7.4 0 0 0-1.7-1l-.4-2.6a.5.5 0 0 0-.5-.5h-4a.5.5 0 0 0-.5.5l-.4 2.6a7.4 7.4 0 0 0-1.7 1l-2.5-1a.5.5 0 0 0-.6.2l-2 3.5a.5.5 0 0 0 .1.6L4.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6a.5.5 0 0 0-.1.6l2 3.5a.5.5 0 0 0 .6.2l2.5-1a7.4 7.4 0 0 0 1.7 1l.4 2.6a.5.5 0 0 0 .5.5h4a.5.5 0 0 0 .5-.5l.4-2.6a7.4 7.4 0 0 0 1.7-1l2.5 1a.5.5 0 0 0 .6-.2l2-3.5a.5.5 0 0 0-.1-.6L19.4 13zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z"/></svg>';
  // Tap (70ms–1.5s) or hold (fires at 0.6s) both open it.
  const p = new PressInterpreter({ holdMs: 600, repeatMs: 60_000, cooldownMs: 1000 });
  let ticker = 0;
  const fire = (actions: PressAction[]) => {
    if (!actions.length) return;
    clearInterval(ticker);
    ticker = 0;
    btn.classList.remove('pressing');
    onOpen();
  };
  const sync = () => btn.classList.toggle('pressing', p.pressing);
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try {
      btn.setPointerCapture(e.pointerId);
    } catch {
      /* fine */
    }
    p.down(e.pointerId, performance.now(), e.clientX, e.clientY);
    sync();
    if (!ticker) ticker = window.setInterval(() => fire(p.tick(performance.now())), 100);
  });
  btn.addEventListener('pointermove', (e) => {
    p.move(e.pointerId, e.clientX, e.clientY);
    sync();
  });
  btn.addEventListener('pointerup', (e) => {
    fire(p.up(e.pointerId, performance.now()));
    sync();
    if (!p.pressing) {
      clearInterval(ticker);
      ticker = 0;
    }
  });
  btn.addEventListener('pointercancel', (e) => {
    p.cancel(e.pointerId);
    sync();
    clearInterval(ticker);
    ticker = 0;
  });
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  document.body.append(btn);
  return btn;
}
