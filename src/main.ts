import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/800.css';
import '@fontsource/space-grotesk/700.css';
import './styles.css';

import { App } from './app';
import { LrclibProvider } from './lyrics/lrclib';
import { MockLyricsProvider } from './lyrics/provider';
import { MOCK_QUEUE, MOCK_TRACKS } from './mock/library';
import { MockSource } from './playback/mock';
import type { PlaybackSource } from './playback/types';
import { attachHiddenLongPress, SetupScreen } from './screens/setup';
import { buildSetFromOrderedTracks, type ShowerSet } from './set';
import { applyLook, loadSettings, saveSettings } from './settings';
import { appRoot, beginLogin, completeLoginIfCallback, isLoggedIn, logout, missingScopes } from './spotify/auth';
import { listPlaylistChoices, loadPlaylistTracks, type SetTrack } from './spotify/playlists';
import { candidatesFromPlaylist, saveSet, shuffleSet } from './builder/flow';
import { SpotifySource } from './spotify/source';

const SET_CACHE_KEY = 'sk.set';
const SET_REFRESH_MS = 10 * 60_000;

void boot();

async function boot(): Promise<void> {
  let settings = loadSettings();
  applyLook(settings);

  // Returning from Spotify's consent page?
  let loginMessage = '';
  const cb = await completeLoginIfCallback().catch((e) => ({ handled: true, error: String(e) }));
  if (cb.handled) {
    history.replaceState(null, '', appRoot());
    loginMessage = cb.error ?? 'Spotify connected. Now choose your Shower Set playlist.';
  }

  const params = new URLSearchParams(location.search);
  const mock = settings.testMode || params.has('mock');

  let source: PlaybackSource;
  let set: ShowerSet | null;
  let mockSource: MockSource | null = null;
  let speed = 1;

  if (mock) {
    // Demo params: ?mock&slot=1..6 (6 = a non-set track with no lyrics)  &at=<seconds>  &speed=<1..20>
    const slot = clampInt(params.get('slot'), 1, MOCK_QUEUE.length, 1);
    const atSec = clampInt(params.get('at'), 0, 3600, 0);
    speed = clampInt(params.get('speed'), 1, 20, 1);
    mockSource = new MockSource({ startIndex: slot - 1, startAtMs: atSec * 1000, speed });
    source = mockSource;
    set = buildSetFromOrderedTracks(MOCK_TRACKS);
  } else {
    source = new SpotifySource();
    set = readCachedSet();
  }

  const app = new App(document.getElementById('app')!, {
    source,
    lyrics: mock ? new MockLyricsProvider() : new LrclibProvider(),
    set,
    rate: speed,
  });

  const refreshSet = async (): Promise<ShowerSet | null> => {
    const id = loadSettings().playlistId;
    if (mock || !id || !isLoggedIn()) return app.currentSet;
    try {
      const tracks = await loadPlaylistTracks(id);
      writeCachedSet(tracks);
      app.setSet(buildSetFromOrderedTracks(tracks));
      if (app.statusText.startsWith('Choose your Shower Set')) app.setStatus('');
    } catch (e) {
      console.warn('set refresh failed; keeping cached set', e);
    }
    return app.currentSet;
  };

  const setup = new SetupScreen({
    // ?mock in the URL counts as test mode for display purposes.
    settings: () => ({ ...settings, testMode: settings.testMode || mock }),
    save: (patch) => {
      settings = saveSettings(patch);
      applyLook(settings);
    },
    loggedIn: isLoggedIn,
    missingScopes,
    connect: () => void beginLogin(),
    disconnect: () => {
      logout();
      app.setStatus('Not connected to Spotify — hold the top-left corner for Setup');
    },
    listPlaylists: listPlaylistChoices,
    candidates: candidatesFromPlaylist,
    shuffle: (cs) => shuffleSet(cs, app.recentTrackIds(3)),
    saveSet,
    reloadSet: refreshSet,
    currentSet: () => app.currentSet,
    reload: () => location.replace(appRoot()),
  });
  attachHiddenLongPress(() => setup.open());
  // Desktop convenience: S opens Setup, Escape closes it. (The iPad has no keyboard.)
  window.addEventListener('keydown', (e) => {
    if (e.key === 's' && !setup.isOpen) setup.open();
    else if (e.key === 'Escape' && setup.isOpen) setup.close();
  });

  if (!mock) {
    if (!isLoggedIn()) app.setStatus('Not connected to Spotify — hold the top-left corner for Setup');
    else if (!settings.playlistId) app.setStatus('Choose your Shower Set playlist — hold the top-left corner for Setup');
  }

  app.start();
  (window as unknown as { app: App }).app = app;

  if (loginMessage) setup.open(loginMessage);
  else if (!mock && !isLoggedIn()) setup.open('Welcome. Connect Spotify to get started.');

  if (!mock) {
    void refreshSet();
    window.setInterval(() => void refreshSet(), SET_REFRESH_MS);
    // Waking the iPad is how a shower starts: pick up any set changes made on the phone.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void refreshSet();
        app.pollSoon(0);
      }
    });
  }

  // Desktop demo controls for mock mode only (the iPad has no keyboard).
  if (mockSource) {
    const ms = mockSource;
    window.addEventListener('keydown', (e) => {
      if (setup.isOpen) return;
      const act: Record<string, () => unknown> = {
        ' ': () => ms.togglePause(),
        ArrowLeft: () => ms.seekBy(-10_000),
        ArrowRight: () => ms.seekBy(10_000),
        n: () => ms.skip(),
        p: () => ms.previous(),
        r: () => ms.restart(),
        '0': () => ms.reset(0),
      };
      const fn = act[e.key];
      if (!fn) return;
      e.preventDefault();
      void fn();
      app.pollSoon(0);
    });
  }
}

function readCachedSet(): ShowerSet | null {
  try {
    const tracks = JSON.parse(localStorage.getItem(SET_CACHE_KEY) ?? 'null') as SetTrack[] | null;
    return tracks?.length ? buildSetFromOrderedTracks(tracks) : null;
  } catch {
    return null;
  }
}

function writeCachedSet(tracks: SetTrack[]): void {
  try {
    localStorage.setItem(SET_CACHE_KEY, JSON.stringify(tracks));
  } catch {
    /* ignore */
  }
}

function clampInt(v: string | null, lo: number, hi: number, dflt: number): number {
  const n = v === null ? NaN : parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
}
