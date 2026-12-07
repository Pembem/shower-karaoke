import { CONFIG } from './config';
import { Director, trackKey, type LyricsState, type ScreenId } from './director';
import type { Lyrics, LyricsProvider } from './lyrics/provider';
import { detectSections, sectionsFromOverride, type Section, type SectionOverride } from './lyrics/sections';
import { PlaybackClock } from './playback/clock';
import type { NowPlaying, PlaybackSource } from './playback/types';
import { ByHeartScreen } from './screens/byheart';
import { IdleScreen } from './screens/idle';
import { SingingScreen } from './screens/singing';
import { TallyScreen } from './screens/tally';
import { UpNextScreen } from './screens/upnext';
import { slotIndexForTrack, type ShowerSet } from './set';
import { idbGet } from './util/idb';
import { cleanTitle } from './lyrics/match';
import { AuthError } from './spotify/auth';
import { RateLimited } from './spotify/api';
import { ScreenAwake } from './wakelock';
import { el } from './util/format';

export interface AppDeps {
  source: PlaybackSource;
  lyrics: LyricsProvider;
  set: ShowerSet | null;
  /** Interpolation rate (mock fast-forward); 1 for Spotify. */
  rate?: number;
}

interface TrackLyrics {
  key: string;
  lyrics: Lyrics | null;
  sections: Section[];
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
  private track: TrackLyrics = { key: '', lyrics: null, sections: [] };
  private pollTimer = 0;
  private failures = 0;
  private rate: number;
  private set: ShowerSet | null;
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
    this.set = deps.set;
    this.clock = new PlaybackClock({ rate: this.rate });
    this.director = new Director({ targetSetMs: CONFIG.targetSetMs, rate: this.rate });
    this.stage = el('div', 'stage');
    if (deps.source.name === 'mock') this.stage.append(el('div', 'mock-badge', ['MOCK']));
    this.mount.append(this.stage);
  }

  get stageEl(): HTMLElement {
    return this.stage;
  }

  get currentSet(): ShowerSet | null {
    return this.set;
  }

  setSet(set: ShowerSet | null): void {
    this.set = set;
  }

  /** Track ids sung in the last `showers` showers (the set builder avoids them). */
  recentTrackIds(showers: number): Set<string> {
    const recent = this.director.history.slice(-showers);
    return new Set(recent.flatMap((s) => s.tracks.map((t) => t.trackId)));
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
        next = np.isPlaying ? CONFIG.pollPlayingMs : CONFIG.pollPausedMs;
      } else if (np) {
        next = CONFIG.pollPausedMs; // ad / podcast: check back soon
      }
      this.director.observe({
        np,
        slotIndex: np ? slotIndexForTrack(this.set, np) : -1,
        setSize: this.set?.entries.length ?? 0,
        now: Date.now(),
      });
    } catch (err) {
      if (err instanceof AuthError && err.needsLogin) {
        // Refresh token revoked/expired: only a new login helps. Stop polling.
        this.authLost = true;
        this.np = null;
        this.status = 'Spotify needs reconnecting — hold the top-left corner for Setup';
        this.director.observe({ np: null, slotIndex: -1, setSize: this.set?.entries.length ?? 0, now: Date.now() });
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
          this.director.observe({ np: null, slotIndex: -1, setSize: this.set?.entries.length ?? 0, now: Date.now() });
        }
      }
      console.warn('poll failed', err);
    }
    // Mock fast-forward polls proportionally faster so the director sees track ends.
    next = Math.max(200, next / this.rate);
    this.pollTimer = window.setTimeout(() => void this.poll(), next);
  }

  private ensureLyrics(np: NowPlaying): void {
    const key = trackKey(np);
    if (key === this.track.key) return;
    const entry: TrackLyrics = { key, lyrics: null, sections: [] };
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
      entry.sections = override?.sections?.length
        ? sectionsFromOverride(override, np.durationMs)
        : lyrics.kind === 'synced'
          ? detectSections(lyrics.lines, np.durationMs)
          : [];
      entry.lyrics = lyrics;
      // LRCLIB unreachable: show By heart now, try again shortly.
      if (lyrics.kind === 'none' && lyrics.retryable && this.lyricsRetries < 3) {
        this.lyricsRetries++;
        window.setTimeout(() => {
          if (this.track === entry) this.loadLyrics(np, entry);
        }, 20_000);
      }
    });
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
    const set = this.set;
    const slotIndex = np ? slotIndexForTrack(set, np) : -1;
    const posMs = np && np.kind === 'track' ? this.clock.position(now) : 0;
    const lyrics = np && trackKey(np) === this.track.key ? this.track.lyrics : null;
    const lyricsState: LyricsState = lyrics ? (lyrics.kind as LyricsState) : 'loading';
    const byHeartSlot = !!set && slotIndex >= 0 && set.entries[slotIndex].slot.byHeart;

    const id = this.director.decide({ np, posMs, now: wall, byHeartSlot, lyrics: lyricsState });
    // Keep the screen on only while a song is actually playing.
    this.awake.set(!!np && np.isPlaying && (id === 'singing' || id === 'byheart' || id === 'upnext'));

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
          ? 'Start the Shower Set on your phone'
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
          set: set!,
          slotIndex,
          title: cleanTitle(np!.title),
          artist: np!.artist,
          durationMs: np!.durationMs,
          posMs,
          windowMs: this.director.cfg.upNextMs,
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
          sections: this.track.sections,
          set,
          slotIndex,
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
          set,
          slotIndex,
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
