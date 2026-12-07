import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/800.css';
import '@fontsource/space-grotesk/700.css';
import './styles.css';

import { App } from './app';
import { LrclibProvider } from './lyrics/lrclib';
import { MockLyricsProvider } from './lyrics/provider';
import { MOCK_QUEUE } from './mock/library';
import { MockSource } from './playback/mock';
import type { PlaybackSource } from './playback/types';
import { attachHiddenLongPress, SetupScreen } from './screens/setup';
import type { Session } from './session';
import { applyLook, loadSettings, saveSettings } from './settings';
import { appRoot, beginLogin, completeLoginIfCallback, exportLogin, importLogin, isLoggedIn, logout, missingScopes } from './spotify/auth';
import { SpotifySource } from './spotify/source';
import { idbAll, idbSet } from './util/idb';
import { computeWrapped } from './wrapped';
import { WrappedScreen } from './screens/wrapped';

// iOS ignores user-scalable=no; a pinch on the kiosk (or by water) shouldn't zoom it.
for (const ev of ['gesturestart', 'gesturechange'] as const) {
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
}

void boot();

async function boot(): Promise<void> {
  let settings = loadSettings();
  applyLook(settings);

  // Returning from Spotify's consent page?
  let loginMessage = '';
  const cb = await completeLoginIfCallback().catch((e) => ({ handled: true, error: String(e) }));
  if (cb.handled) {
    history.replaceState(null, '', appRoot());
    loginMessage = cb.error ?? 'Spotify connected. Press play on your phone and sing.';
  }

  const params = new URLSearchParams(location.search);
  const mock = settings.testMode || params.has('mock');

  let source: PlaybackSource;
  let mockSource: MockSource | null = null;
  let speed = 1;

  if (mock) {
    // Demo params: ?mock&song=1..6 (6 = a song with no lyrics)  &at=<seconds>  &speed=<1..20>
    const slot = clampInt(params.get('song') ?? params.get('slot'), 1, MOCK_QUEUE.length, 1);
    const atSec = clampInt(params.get('at'), 0, 3600, 0);
    speed = clampInt(params.get('speed'), 1, 20, 1);
    mockSource = new MockSource({ startIndex: slot - 1, startAtMs: atSec * 1000, speed });
    source = mockSource;
  } else {
    source = new SpotifySource();
  }

  // The shower log lives in IndexedDB; test mode neither reads nor writes it.
  const logged = mock ? [] : await loadSessions();
  const openSession = logged.find((x) => x.endedAt === null) ?? null;
  const pastShowers = logged.filter((x) => x.endedAt !== null);

  const app = new App(document.getElementById('app')!, {
    source,
    lyrics: mock ? new MockLyricsProvider() : new LrclibProvider(),
    rate: speed,
    history: pastShowers,
    openSession,
    persist: mock ? undefined : (x) => void idbSet('sessions', x.id, x),
  });

  const wrapped = new WrappedScreen(() => wrapped.root.remove());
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
    exportLogin,
    importLogin: async (text) => {
      await importLogin(text);
      app.setStatus('');
      app.resume();
    },
    showerCount: () => (mock ? 0 : app.sessions.length),
    exportLog: () => exportLog(app.sessions),
    openWrapped: () => {
      wrapped.render(computeWrapped(app.sessions, new Date().getFullYear()));
      document.getElementById('app')!.append(wrapped.root);
    },
    currentSong: () => app.currentSong(),
    saveSections: (id, o) => app.setSectionOverride(id, o),
    reload: () => location.replace(appRoot()),
  });
  attachHiddenLongPress(() => setup.open());
  // Desktop convenience: S opens Setup, Escape closes it. (The iPad has no keyboard.)
  window.addEventListener('keydown', (e) => {
    if (e.key === 's' && !setup.isOpen) setup.open();
    else if (e.key === 'Escape' && wrapped.root.isConnected) wrapped.root.remove();
    else if (e.key === 'Escape' && setup.isOpen) setup.close();
  });

  if (!mock) {
    if (!isLoggedIn()) app.setStatus('Not connected to Spotify — hold the top-left corner for Setup');
  }

  app.start();
  (window as unknown as { app: App }).app = app;

  if (loginMessage) setup.open(loginMessage);
  else if (!mock && !isLoggedIn()) setup.open('Welcome. Connect Spotify to get started.');

  // Waking the iPad is how a shower starts: check the player straight away.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') app.pollSoon(0);
  });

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

async function loadSessions(): Promise<Session[]> {
  const all = (await idbAll<Session>('sessions')) ?? [];
  return all.filter((x) => x && Array.isArray(x.tracks)).sort((a, b) => a.startedAt - b.startedAt);
}

/** Downloads every logged shower as shower-log-YYYY-MM-DD.json. */
function exportLog(sessions: Session[]): void {
  const d = new Date();
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const body = JSON.stringify({ app: 'shower-karaoke', version: 1, exportedAt: d.toISOString(), sessions }, null, 2);
  const url = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `shower-log-${ymd}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function clampInt(v: string | null, lo: number, hi: number, dflt: number): number {
  const n = v === null ? NaN : parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
}
