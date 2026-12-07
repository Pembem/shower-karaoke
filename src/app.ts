import { CONFIG } from './config';
import { Director, trackKey, type LyricsState, type ScreenId } from './director';
import type { Lyrics, LyricsProvider } from './lyrics/provider';
import { detectSections, sectionsFromOverride, type Section, type SectionOverride } from './lyrics/sections';
import { PlaybackClock } from './playback/clock';
import type { NowPlaying, PlaybackSource, QueueItem } from './playback/types';
import { ByHeartScreen } from './screens/byheart';
import { IdleScreen } from './screens/idle';
import { SingingScreen } from './screens/singing';
import { TallyScreen } from './screens/tally';
import { UpNextScreen } from './screens/upnext';
import { idbDelete, idbGet, idbSet } from './util/idb';
import { cleanTitle } from './lyrics/match';
import { AuthError } from './spotify/auth';
import { RateLimited } from './spotify/api';
import { ScreenAwake } from './wakelock';
import { el } from './util/format';
import { TouchControls } from './controls/zones';
import type { Session } from './session';

export interface AppDeps {
  source: PlaybackSource;
  lyrics: LyricsProvider;
  /** Interpolation rate (mock fast-forward); 1 for Spotify. */
  rate?: number;
  /** Logged showers, oldest first (for streaks and the tally). */
  history?: Session[];
  /** A shower that was still open when the page last closed. */
  openSession?: Session | null;
  /** Save a session whenever it changes. */
  persist?: (s: Session) => void;
}

interface TrackLyrics {
  key: string;
  lyrics: Lyrics | null;
  sections: Section[];
  /** Sections come from a hand-made override, not detection. */
  overridden: boolean;
}

/** The song now playing, as Setup's section editor needs it. */
export interface CurrentSong {
  trackId: string;
  title: string;
  artist: string;
  durationMs: number;
  /** Live position — call again for a fresh one. */
  posMs: number;
  sections: Section[];
  overridden: boolean;
  /** Synced lyrics exist, so "back to automatic" has something to go back to. */
  canDetect: boolean;
}

/**
 * Wires a playback source to the screens: polls on an adaptive cadence,
 * re-anchors the clock on every poll, lets the Director pick a screen, and
 * renders — every animation frame while singing, once a second when idle.
 */
export class App {
  private clock: PlaybackClock;
  private director: Director;
  private np: NowPlaying | null = null;
  private track: TrackLyrics = { key: '', lyrics: null, sections: [], overridden: false };
  private pollTimer = 0;
  private failures = 0;
  private rate: number;
  /** Upcoming songs, fetched when a track starts (and again near its end). */
  private queue: QueueItem[] = [];
  private queueFor = '';
  private queueRefreshed = false;
  private controls: TouchControls;
  /** Overrides the Idle note: setup problems, connection trouble. */
  private status = '';
  private authLost = false;
  private awake = new ScreenAwake();
  private lyricsRetries = 0;

  private stage: HTMLElement;
  private singing = new SingingScreen();
  private byheart = new ByHeartScreen();
  private upnext = new UpNextScreen();
  private tally = new TallyScreen();
  private idle = new IdleScreen();
  private current: HTMLElement | null = null;
  private screenId: ScreenId | null = null;

  constructor(
    private readonly mount: HTMLElement,
    private readonly deps: AppDeps,
  ) {
    this.rate = deps.rate ?? 1;
    this.clock = new PlaybackClock({ rate: this.rate });
    this.director = new Director(
      { rate: this.rate, endCardMs: CONFIG.endCardMs },
      deps.history ?? [],
      deps.persist ?? (() => {}),
    );
    if (deps.openSession) this.director.restore(deps.openSession, Date.now());
    this.stage = el('div', 'stage');
    if (deps.source.name === 'mock') this.stage.append(el('div', 'mock-badge', ['MOCK']));

    const src = deps.source;
    const act = (fn: () => Promise<void>) => async () => {
      await fn();
      this.pollSoon();
    };
    this.controls = new TouchControls([
      {
        side: 'left',
        label: 'Restart',
        icon: '↺',
        holdLabel: 'Back 10s',
        press: { holdMs: 700, repeatMs: 1000 },
        onTap: act(() => src.restart()),
        onHold: act(() => src.seekBy(-10_000)),
      },
      { side: 'right', label: 'Skip', icon: '⏭', onTap: act(() => src.skip()) },
    ]);
    this.stage.append(this.controls.root);
    this.mount.append(this.stage);
  }

  get stageEl(): HTMLElement {
    return this.stage;
  }

  /** Every logged shower (for the export). */
  get sessions(): Session[] {
    const open = this.director.session;
    return open ? [...this.director.history, open] : [...this.director.history];
  }

  get statusText(): string {
    return this.status;
  }

  setStatus(msg: string): void {
    this.status = msg;
  }

  /** After a re-login in Setup: resume polling. */
  resume(): void {
    this.authLost = false;
    this.pollSoon(0);
  }

  start(): void {
    void this.poll();
    this.loop();
  }

  /** Poll now (e.g. right after a control action) instead of waiting. */
  pollSoon(delay = 150): void {
    clearTimeout(this.pollTimer);
    this.pollTimer = window.setTimeout(() => void this.poll(), delay);
  }

  private loop = (): void => {
    const lowPower = this.frame(performance.now());
    // Idle and Tally are static: repaint once a second instead of 60×.
    if (lowPower) window.setTimeout(this.loop, 1000);
    else requestAnimationFrame(this.loop);
  };

  private async poll(): Promise<void> {
    clearTimeout(this.pollTimer);
    if (this.authLost) return;
    let next: number = CONFIG.pollIdleMs;
    try {
      const np = await this.deps.source.poll();
      const at = np?.sampledAt ?? performance.now();
      if (this.failures > 0 && this.status.startsWith('Can’t reach')) this.status = '';
      this.failures = 0;
      this.np = np;
      if (np && np.kind === 'track') {
        this.clock.anchor(
          { trackId: trackKey(np), progressMs: np.progressMs, durationMs: np.durationMs, isPlaying: np.isPlaying },
          at,
        );
        this.ensureLyrics(np);
        this.ensureQueue(np);
        next = np.isPlaying ? CONFIG.pollPlayingMs : CONFIG.pollPausedMs;
      } else if (np) {
        next = CONFIG.pollPausedMs; // ad / podcast: check back soon
      }
      this.director.observe({ np, now: Date.now() });
    } catch (err) {
      if (err instanceof AuthError && err.needsLogin) {
        // Refresh token revoked/expired: only a new login helps. Stop polling.
        this.authLost = true;
        this.np = null;
        this.status = 'Spotify needs reconnecting — hold the top-left corner for Setup';
        this.director.observe({ np: null, now: Date.now() });
        return;
      }
      this.failures++;
      if (err instanceof RateLimited) {
        next = err.retryAfterMs;
      } else {
        // Offline / Spotify hiccup: keep interpolating a little while, then admit it.
        next = Math.min(CONFIG.pollIdleMs, CONFIG.pollPlayingMs * 2 ** Math.min(this.failures, 3));
        if (this.failures >= 4) {
          this.np = null;
          this.status = 'Can’t reach Spotify — retrying';
          this.director.observe({ np: null, now: Date.now() });
        }
      }
      console.warn('poll failed', err);
    }
    // Mock fast-forward polls proportionally faster so the director sees track ends.
    next = Math.max(200, next / this.rate);
    this.pollTimer = window.setTimeout(() => void this.poll(), next);
  }

  /**
   * The queue is read when a song starts and once more in its last 30s
   * (you may have added something on the phone). A failure just leaves the
   * Next line empty — it's a nicety, never a reason to show an error.
   */
  private ensureQueue(np: NowPlaying): void {
    const key = trackKey(np);
    const nearEnd = np.durationMs - np.progressMs < 30_000;
    if (key === this.queueFor && (this.queueRefreshed || !nearEnd)) return;
    if (key !== this.queueFor) {
      this.queueFor = key;
      this.queueRefreshed = false;
      // Drop the old queue's head if it's the song now playing.
      if (this.queue[0] && trackKey(this.queue[0]) === key) this.queue = this.queue.slice(1);
    } else {
      this.queueRefreshed = true;
    }
    this.deps.source
      .queue()
      .then((q) => {
        if (this.queueFor === key) this.queue = q;
      })
      .catch((e) => console.warn('queue failed', e));
  }

  private ensureLyrics(np: NowPlaying): void {
    const key = trackKey(np);
    if (key === this.track.key) return;
    const entry: TrackLyrics = { key, lyrics: null, sections: [], overridden: false };
    this.track = entry;
    this.lyricsRetries = 0;
    this.loadLyrics(np, entry);
  }

  private loadLyrics(np: NowPlaying, entry: TrackLyrics): void {
    const overrideP = np.trackId
      ? idbGet<SectionOverride>('sectionOverrides', np.trackId).catch(() => undefined)
      : Promise.resolve(undefined);
    Promise.all([this.deps.lyrics.get(np).catch((): Lyrics => ({ kind: 'none' })), overrideP]).then(([lyrics, override]) => {
      if (this.track !== entry) return;
      entry.lyrics = lyrics;
      this.applySections(entry, override, np.durationMs);
      // LRCLIB unreachable: show By heart now, try again shortly.
      if (lyrics.kind === 'none' && lyrics.retryable && this.lyricsRetries < 3) {
        this.lyricsRetries++;
        window.setTimeout(() => {
          if (this.track === entry) this.loadLyrics(np, entry);
        }, 20_000);
      }
    });
  }

  private applySections(entry: TrackLyrics, override: SectionOverride | undefined | null, durationMs: number): void {
    const l = entry.lyrics;
    entry.overridden = !!override?.sections?.length;
    entry.sections = entry.overridden
      ? sectionsFromOverride(override!, durationMs)
      : l?.kind === 'synced'
        ? detectSections(l.lines, durationMs)
        : [];
  }

  /** The song playing now, or null (nothing playing, an ad, a local file, lyrics still loading). */
  currentSong(): CurrentSong | null {
    const np = this.np;
    if (!np || np.kind !== 'track' || !np.trackId || trackKey(np) !== this.track.key || !this.track.lyrics) return null;
    return {
      trackId: np.trackId,
      title: cleanTitle(np.title),
      artist: np.artist,
      durationMs: np.durationMs,
      posMs: this.clock.position(performance.now()),
      sections: this.track.sections,
      overridden: this.track.overridden,
      canDetect: this.track.lyrics.kind === 'synced',
    };
  }

  /** Saves (or with null, deletes) hand-made sections for a track; applies at once if it's playing. */
  async setSectionOverride(trackId: string, o: SectionOverride | null): Promise<void> {
    if (o && o.sections.length) await idbSet('sectionOverrides', trackId, o);
    else await idbDelete('sectionOverrides', trackId);
    const np = this.np;
    if (np && np.trackId === trackId && trackKey(np) === this.track.key) {
      this.applySections(this.track, o, np.durationMs);
    }
  }

  private show(id: ScreenId, screen: HTMLElement): void {
    if (this.current === screen) return;
    this.current?.remove();
    this.stage.prepend(screen);
    this.current = screen;
    this.screenId = id;
  }

  /** Returns true when the frame is static (low-power cadence is fine). */
  private frame(now: number): boolean {
    const np = this.np;
    const wall = Date.now();
    const posMs = np && np.kind === 'track' ? this.clock.position(now) : 0;
    const lyrics = np && trackKey(np) === this.track.key ? this.track.lyrics : null;
    const lyricsState: LyricsState = lyrics ? (lyrics.kind as LyricsState) : 'loading';
    const queue = np && trackKey(np) === this.queueFor ? this.queue : [];
    const next = queue[0] ? { ...queue[0], title: cleanTitle(queue[0].title) } : null;
    const sections = np && trackKey(np) === this.track.key ? this.track.sections : [];

    const id = this.director.decide({
      np,
      posMs,
      now: wall,
      lyrics: lyricsState,
      hasNext: !!next,
      lyricsDoneMs: lyrics?.kind === 'synced' ? lyricsDoneAt(lyrics) : 0,
    });
    const playingScreen = id === 'singing' || id === 'byheart' || id === 'upnext';
    // Keep the screen on only while a song is actually playing.
    this.awake.set(!!np && np.isPlaying && playingScreen);
    this.controls.visible = playingScreen;

    switch (id) {
      case 'tally': {
        const t = this.director.tally!;
        this.tally.render(t.session, t.stats);
        this.show(id, this.tally.root);
        return true;
      }
      case 'idle': {
        const note = this.status
          ? this.status
          : !np
          ? 'Press play on your phone'
          : np.kind === 'ad'
            ? 'Ad break'
            : np.kind === 'episode'
              ? 'Podcast playing — no lyrics'
              : 'Paused';
        this.idle.render(new Date(wall), note);
        this.show(id, this.idle.root);
        return true;
      }
      case 'upnext': {
        this.upnext.render({
          queue: queue.slice(0, CONFIG.upNextCount).map((q) => ({ ...q, title: cleanTitle(q.title) })),
          leftMs: np!.durationMs - posMs,
          windowMs: this.director.cfg.endCardMs,
          nowTitle: cleanTitle(np!.title),
        });
        this.show(id, this.upnext.root);
        return false;
      }
      case 'byheart': {
        this.byheart.render({
          trackKey: trackKey(np!),
          title: cleanTitle(np!.title),
          artist: np!.artist,
          posMs,
          durationMs: np!.durationMs,
          sections,
          next,
        });
        this.byheart.root.classList.toggle('paused', !np!.isPlaying);
        this.show(id, this.byheart.root);
        return !np!.isPlaying;
      }
      case 'singing': {
        this.singing.render({
          trackKey: trackKey(np!),
          title: cleanTitle(np!.title),
          artist: np!.artist,
          posMs,
          durationMs: np!.durationMs,
          lines: lyrics?.kind === 'synced' ? lyrics.lines : [],
          sections,
          next,
        });
        this.singing.root.classList.toggle('paused', !np!.isPlaying);
        this.show(id, this.singing.root);
        return !np!.isPlaying;
      }
    }
  }

  /** For debugging in the console. */
  get state() {
    return { screen: this.screenId, np: this.np, director: this.director };
  }
}

/** When the last sung line is over: its start plus a few seconds. */
function lyricsDoneAt(l: Lyrics): number {
  if (l.kind !== 'synced') return 0;
  for (let i = l.lines.length - 1; i >= 0; i--) if (l.lines[i].text) return l.lines[i].t + 4000;
  return 0;
}
