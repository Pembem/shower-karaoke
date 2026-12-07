import { CONFIG, pad2, SLOTS } from '../config';
import type { BuildResult, Candidate, Coverage } from '../builder/build';
import type { ShowerSet } from '../set';
import { ACCENTS, TEXT_SCALES, type Settings } from '../settings';
import type { PlaylistChoices, PlaylistSummary } from '../spotify/playlists';
import { el, mmss } from '../util/format';

export interface SetupHooks {
  settings: () => Settings;
  save: (patch: Partial<Settings>) => void;
  loggedIn: () => boolean;
  /** Permissions the current login lacks (it predates a newer one). */
  missingScopes: () => string[];
  connect: () => void;
  disconnect: () => void;
  listPlaylists: () => Promise<PlaylistChoices>;
  /** Re-read the chosen playlist; resolves to the set now in use. */
  reloadSet: () => Promise<ShowerSet | null>;
  currentSet: () => ShowerSet | null;
  /** Builder: songs + lyric coverage for a playlist. */
  candidates: (playlistId: string, onProgress: (done: number, total: number) => void) => Promise<Candidate[]>;
  shuffle: (candidates: Candidate[]) => BuildResult;
  /** Writes the set to "Shower Set" and returns that playlist. */
  saveSet: (picks: Candidate[]) => Promise<{ id: string; name: string }>;
  /** Switching mock/Spotify rebuilds everything: simplest is a reload. */
  reload: () => void;
}

type PlState =
  | { mode: 'summary' }
  | { mode: 'loading' }
  | { mode: 'choose'; choices: PlaylistChoices }
  | { mode: 'checking'; name: string; done: number; total: number }
  | { mode: 'preview'; name: string; candidates: Candidate[]; result: BuildResult; choices?: PlaylistChoices }
  | { mode: 'saving' }
  | { mode: 'error'; message: string };

const COVERAGE_LABEL: Record<Coverage, string> = {
  synced: 'synced lyrics',
  plain: 'plain lyrics only',
  missing: 'no lyrics',
  instrumental: 'instrumental',
  unknown: 'lyrics unchecked',
};

/**
 * Reached only by holding the top-left corner (the kiosk is locked with
 * Guided Access). Big rows, used with dry hands, but still ≥88px targets.
 */
export class SetupScreen {
  readonly root = el('section', 'setup');
  private body = el('div', 'setup-body');
  private message = '';
  private pl: PlState = { mode: 'summary' };

  constructor(private readonly h: SetupHooks) {
    const close = el('button', 'setup-btn setup-close', ['Done']);
    close.addEventListener('click', () => this.close());
    this.root.append(el('div', 'setup-head', [el('h1', 'setup-title', ['Setup']), close]), this.body);
  }

  open(message = ''): void {
    this.message = message;
    this.pl = { mode: 'summary' };
    this.render();
    document.getElementById('app')!.append(this.root);
  }

  close(): void {
    this.root.remove();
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

  private setPl(s: PlState): void {
    this.pl = s;
    this.render();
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
              ? 'Connected, but this login predates a newer permission (recently played, for the playlist chooser). Reconnect once to add it.'
              : 'Connected. The login stays on this device and refreshes itself.',
          ),
          el('div', 'setup-row', [
            ...(missing.length ? [this.button('Reconnect Spotify', () => this.h.connect(), 'primary')] : []),
            this.button('Disconnect Spotify', () => {
              this.h.disconnect();
              this.render();
            }, 'quiet'),
          ]),
        ),
      );
    } else {
      parts.push(
        this.group(
          'Spotify',
          this.note('Not connected. You’ll sign in on Spotify’s page and come straight back.'),
          this.button('Connect Spotify', () => this.h.connect(), 'primary'),
        ),
      );
    }

    if (!s.testMode && this.h.loggedIn()) parts.push(this.playlistGroup(s));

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

  // ---------- Shower Set: summary → choose → (use | build → preview → save) ----------

  private playlistGroup(s: Settings): HTMLElement {
    const pl = this.pl;
    const title = 'Shower Set';
    switch (pl.mode) {
      case 'summary': {
        const set = this.h.currentSet();
        return this.group(
          title,
          this.note(
            s.playlistName
              ? `Using “${s.playlistName}”. Its order is the slot order.`
              : 'No set yet. Pick a playlist to use as-is, or build a 5-song set from one.',
          ),
          ...(set?.entries.length ? [this.setRows(set)] : []),
          el('div', 'setup-row', [
            this.button('Choose a playlist', () => void this.loadChoices(), 'primary'),
            ...(s.playlistId ? [this.button('Re-read it', () => void this.h.reloadSet().then(() => this.render()), 'quiet')] : []),
          ]),
        );
      }
      case 'loading':
        return this.group(title, this.note('Loading your playlists…'));
      case 'checking':
        return this.group(
          title,
          this.note(`Checking lyrics for “${pl.name}”: ${pl.done} of ${pl.total} songs…`),
          this.note('Found lyrics are saved on this device, so these songs will be instant in the shower.'),
        );
      case 'saving':
        return this.group(title, this.note('Saving to your “Shower Set” playlist…'));
      case 'error':
        return this.group(title, this.note(pl.message), this.button('Back', () => this.setPl({ mode: 'summary' })));
      case 'choose':
        return this.chooser(title, pl.choices);
      case 'preview':
        return this.preview(title, pl);
    }
  }

  private setRows(set: ShowerSet): HTMLElement {
    return el(
      'div',
      'setup-set',
      set.entries.map((e) => el('div', 'setup-set-row', [`${pad2(e.slot.n)} · ${e.slot.short} — ${e.title}`])),
    );
  }

  private async loadChoices(): Promise<void> {
    this.setPl({ mode: 'loading' });
    try {
      this.setPl({ mode: 'choose', choices: await this.h.listPlaylists() });
    } catch (e) {
      this.setPl({ mode: 'error', message: `Couldn’t load playlists: ${errText(e)}` });
    }
  }

  private chooser(title: string, c: PlaylistChoices): HTMLElement {
    const row = (p: PlaylistSummary) =>
      el('div', `setup-pl-row${this.h.settings().playlistId === p.id ? ' selected' : ''}`, [
        el('div', 'setup-pl-name', [el('div', '', [p.name]), el('div', 'setup-pl-count', [`${p.count} song${p.count === 1 ? '' : 's'}`])]),
        el('div', 'setup-pl-actions', [
          this.button('Use as my set', () => void this.useAsSet(p)),
          this.button('Build a set from it', () => void this.buildFrom(p, c)),
        ]),
      ]);

    const sections: HTMLElement[] = [];
    if (c.recent.length) sections.push(el('h3', 'setup-sub', ['Recently played']), ...c.recent.map(row));
    else if (!c.recentAvailable) sections.push(this.note('Reconnect Spotify (above) to see recently played playlists first.'));
    if (c.others.length) sections.push(el('h3', 'setup-sub', [c.recent.length ? 'Your other playlists' : 'Your playlists']), ...c.others.map(row));
    if (!c.recent.length && !c.others.length) sections.push(this.note('You don’t have any playlists of your own yet.'));

    if (c.unreadable.length || c.hiddenRecentCount) {
      sections.push(
        el('h3', 'setup-sub', ['Can’t be used']),
        this.note(
          'Spotify doesn’t let personal apps read the songs in Daily Mixes, other Spotify-made mixes, or playlists owned by someone else. To use one, select its songs in Spotify and add them to a playlist of your own.',
        ),
        ...c.unreadable.map((p) => el('div', 'setup-pl-row unreadable', [el('div', 'setup-pl-name', [p.name])])),
      );
      if (c.hiddenRecentCount) {
        sections.push(
          this.note(
            `You also recently played ${c.hiddenRecentCount} Spotify-made playlist${c.hiddenRecentCount === 1 ? '' : 's'} (like Daily Mixes) that Spotify won’t even name for this app.`,
          ),
        );
      }
    }

    return this.group(title, ...sections, this.button('Back', () => this.setPl({ mode: 'summary' }), 'quiet'));
  }

  private async useAsSet(p: PlaylistSummary): Promise<void> {
    this.h.save({ playlistId: p.id, playlistName: p.name });
    this.setPl({ mode: 'loading' });
    await this.h.reloadSet();
    this.message = p.count > SLOTS.length ? `“${p.name}” has ${p.count} songs; only the first ${SLOTS.length} are the set.` : '';
    this.setPl({ mode: 'summary' });
  }

  private async buildFrom(p: PlaylistSummary, choices: PlaylistChoices): Promise<void> {
    this.setPl({ mode: 'checking', name: p.name, done: 0, total: p.count });
    try {
      const candidates = await this.h.candidates(p.id, (done, total) => {
        if (this.pl.mode === 'checking') this.setPl({ mode: 'checking', name: p.name, done, total });
      });
      this.setPl({ mode: 'preview', name: p.name, candidates, result: this.h.shuffle(candidates), choices });
    } catch (e) {
      this.setPl({ mode: 'error', message: `Couldn’t read “${p.name}”: ${errText(e)}` });
    }
  }

  private preview(title: string, pl: Extract<PlState, { mode: 'preview' }>): HTMLElement {
    const counts = countCoverage(pl.candidates);
    const coverageNote = this.note(
      `“${pl.name}”: ${pl.candidates.length} songs — ${counts.synced} with synced lyrics, ${counts.plain} plain only, ${counts.missing + counts.unknown} without, ${counts.instrumental} instrumental.`,
    );
    const back = this.button('Back to playlists', () =>
      pl.choices ? this.setPl({ mode: 'choose', choices: pl.choices }) : this.setPl({ mode: 'summary' }), 'quiet');

    if (!pl.result.ok) return this.group(title, coverageNote, this.note(pl.result.reason), back);

    const set = pl.result.set;
    const delta = set.totalMs - CONFIG.targetSetMs;
    const notes: string[] = [];
    if (set.guessedByHeart)
      notes.push('Slot 3 is a guess: no songs are tagged “by heart” yet (tagging comes with the set builder page). Pick one you know without lyrics, or shuffle.');
    if (set.reusedRecent) notes.push('Not enough fresh songs, so some from recent showers are back.');

    return this.group(
      title,
      coverageNote,
      el(
        'div',
        'setup-preview',
        set.picks.map((c, i) =>
          el('div', 'setup-preview-row', [
            el('div', 'setup-preview-slot', [`${pad2(SLOTS[i].n)} · ${SLOTS[i].short}`]),
            el('div', 'setup-preview-title', [`${c.title} — ${c.artist}`]),
            el('div', 'setup-preview-meta', [`${mmss(c.durationMs)} · ${COVERAGE_LABEL[c.coverage]}`]),
          ]),
        ),
      ),
      this.note(
        `Total ${mmss(set.totalMs)} — ${Math.abs(delta) < 10_000 ? 'right on' : `${mmss(Math.abs(delta))} ${delta > 0 ? 'over' : 'under'}`} the ${mmss(CONFIG.targetSetMs)} target.`,
      ),
      ...notes.map((n) => this.note(n)),
      el('div', 'setup-row', [
        this.button('Save as “Shower Set”', () => void this.save(set.picks), 'primary'),
        this.button('Shuffle again', () => this.setPl({ ...pl, result: this.h.shuffle(pl.candidates) })),
        back,
      ]),
      this.note('Saving replaces the songs in your private “Shower Set” playlist (it’s created if you don’t have one). Start that playlist on your phone to shower.'),
    );
  }

  private async save(picks: Candidate[]): Promise<void> {
    this.setPl({ mode: 'saving' });
    try {
      const pl = await this.h.saveSet(picks);
      this.h.save({ playlistId: pl.id, playlistName: pl.name });
      await this.h.reloadSet();
      this.message = `Saved. Start “${pl.name}” on your phone from the first song.`;
      this.setPl({ mode: 'summary' });
    } catch (e) {
      this.setPl({ mode: 'error', message: `Couldn’t save the set: ${errText(e)}` });
    }
  }
}

function countCoverage(cs: Candidate[]): Record<Coverage, number> {
  const r: Record<Coverage, number> = { synced: 0, plain: 0, missing: 0, instrumental: 0, unknown: 0 };
  for (const c of cs) r[c.coverage]++;
  return r;
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Hidden long-press target in the top-left corner of the window. Holding for
 * `ms` opens Setup; a brief touch (or a water droplet) does nothing. A small
 * wobble is allowed — wet fingers and trackpads drift.
 */
export function attachHiddenLongPress(onOpen: () => void, ms = 2000): void {
  const zone = el('div', 'secret-corner');
  zone.setAttribute('aria-hidden', 'true');
  let timer = 0;
  let x0 = 0;
  let y0 = 0;
  const cancel = () => {
    clearTimeout(timer);
    timer = 0;
  };
  zone.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    cancel();
    x0 = e.clientX;
    y0 = e.clientY;
    try {
      zone.setPointerCapture(e.pointerId);
    } catch {
      /* not supported: fine */
    }
    timer = window.setTimeout(() => {
      timer = 0;
      onOpen();
    }, ms);
  });
  zone.addEventListener('pointermove', (e) => {
    if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 40) cancel();
  });
  for (const ev of ['pointerup', 'pointercancel'] as const) zone.addEventListener(ev, cancel);
  zone.addEventListener('contextmenu', (e) => e.preventDefault());
  document.body.append(zone);
}
