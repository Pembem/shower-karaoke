/**
 * Spotify Authorization Code + PKCE, entirely in the browser. Tokens live in
 * localStorage on this device only. Access tokens are refreshed silently
 * before they expire; Spotify may rotate the refresh token, so we always keep
 * the newest one. The kiosk survives indefinitely as long as it gets online
 * occasionally and the refresh token isn't revoked.
 */

export const SPOTIFY_CLIENT_ID = '49bc9384561b400a905e7c57cb80b21d';

export const SCOPES = [
  'user-read-currently-playing',
  'user-read-playback-state',
  'user-modify-playback-state',
  'playlist-read-private',
  'playlist-modify-private',
  // Not in the original list: the set builder (milestone 5) pulls top tracks and saved songs.
  'user-top-read',
  'user-library-read',
  // Orders the playlist chooser by what you've played lately.
  'user-read-recently-played',
].join(' ');

const TOKENS_KEY = 'sk.spotify.tokens';
const PKCE_KEY = 'sk.spotify.pkce';
const AUTH_URL = 'https://accounts.spotify.com/authorize';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';

interface Tokens {
  accessToken: string;
  refreshToken: string;
  /** Epoch ms. */
  expiresAt: number;
  scope: string;
}

export class AuthError extends Error {
  constructor(
    message: string,
    /** true = we need the user to log in again (revoked / invalid grant). */
    readonly needsLogin: boolean,
  ) {
    super(message);
  }
}

/** Folder the app is served from: "/" in dev, "/shower-karaoke/" on GitHub Pages. */
export function appRoot(loc: Pick<Location, 'pathname'> = location): string {
  return loc.pathname.replace(/[^/]*$/, '');
}

export function redirectUri(loc: Pick<Location, 'origin' | 'pathname'> = location): string {
  return `${loc.origin}${appRoot(loc)}callback`;
}

function readTokens(): Tokens | null {
  try {
    const raw = localStorage.getItem(TOKENS_KEY);
    return raw ? (JSON.parse(raw) as Tokens) : null;
  } catch {
    return null;
  }
}

function writeTokens(t: Tokens | null): void {
  try {
    if (t) localStorage.setItem(TOKENS_KEY, JSON.stringify(t));
    else localStorage.removeItem(TOKENS_KEY);
  } catch {
    /* storage full / private mode: we'll just need to log in again */
  }
}

export function isLoggedIn(): boolean {
  return readTokens() !== null;
}

/** Permissions this login is missing (it predates a newer scope). */
export function missingScopes(): string[] {
  const t = readTokens();
  if (!t) return [];
  const have = new Set(t.scope.split(' '));
  return SCOPES.split(' ').filter((s) => !have.has(s));
}

export function logout(): void {
  writeTokens(null);
}

// ---------- PKCE ----------

function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomString(len: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

export async function codeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

/** Sends the browser to Spotify's consent page. */
export async function beginLogin(): Promise<void> {
  const verifier = randomString(64);
  const state = randomString(16);
  localStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state }));
  const params = new URLSearchParams({
    client_id: SPOTIFY_CLIENT_ID,
    response_type: 'code',
    redirect_uri: redirectUri(),
    code_challenge_method: 'S256',
    code_challenge: await codeChallenge(verifier),
    scope: SCOPES,
    state,
  });
  location.assign(`${AUTH_URL}?${params}`);
}

/**
 * Handles /callback?code=…&state=…. Returns true if this page load was a
 * callback (successful or not); the caller then navigates back to the app.
 */
export async function completeLoginIfCallback(): Promise<{ handled: boolean; error?: string }> {
  const q = new URLSearchParams(location.search);
  const code = q.get('code');
  const err = q.get('error');
  if (!code && !err) return { handled: false };
  if (err) return { handled: true, error: err === 'access_denied' ? 'Spotify access was declined.' : err };

  let pkce: { verifier: string; state: string } | null = null;
  try {
    pkce = JSON.parse(localStorage.getItem(PKCE_KEY) ?? 'null');
  } catch {
    /* fallthrough */
  }
  localStorage.removeItem(PKCE_KEY);
  if (!pkce || pkce.state !== q.get('state')) {
    return {
      handled: true,
      error: 'Login started in a different window, so it could not be finished here. Try again from this screen.',
    };
  }

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: code!,
      redirect_uri: redirectUri(),
      client_id: SPOTIFY_CLIENT_ID,
      code_verifier: pkce.verifier,
    }),
  });
  if (!res.ok) return { handled: true, error: `Spotify login failed (${res.status}).` };
  storeTokenResponse(await res.json(), null);
  return { handled: true };
}

function storeTokenResponse(
  j: { access_token: string; refresh_token?: string; expires_in: number; scope?: string },
  previous: Tokens | null,
): Tokens {
  const t: Tokens = {
    accessToken: j.access_token,
    refreshToken: j.refresh_token ?? previous?.refreshToken ?? '',
    expiresAt: Date.now() + j.expires_in * 1000,
    scope: j.scope ?? previous?.scope ?? '',
  };
  writeTokens(t);
  return t;
}

let refreshing: Promise<Tokens> | null = null;

async function refresh(current: Tokens): Promise<Tokens> {
  // Single-flight: concurrent callers share one refresh (rotation-safe).
  if (refreshing) return refreshing;
  refreshing = (async () => {
    let res: Response;
    try {
      res = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: current.refreshToken,
          client_id: SPOTIFY_CLIENT_ID,
        }),
      });
    } catch {
      throw new AuthError('offline', false);
    }
    if (res.status === 400 || res.status === 401) {
      // invalid_grant: revoked or expired refresh token. Only a new login fixes it.
      writeTokens(null);
      throw new AuthError('Spotify login expired', true);
    }
    if (!res.ok) throw new AuthError(`token refresh failed (${res.status})`, false);
    return storeTokenResponse(await res.json(), current);
  })();
  try {
    return await refreshing;
  } finally {
    refreshing = null;
  }
}

/** A valid access token, refreshing first if it expires within a minute. */
export async function accessToken(force = false): Promise<string> {
  const t = readTokens();
  if (!t) throw new AuthError('not logged in', true);
  if (!force && t.expiresAt - Date.now() > 60_000) return t.accessToken;
  return (await refresh(t)).accessToken;
}
