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

// ---------- Moving a login to another device (copy on one, paste on the other) ----------

const TRANSFER_PREFIX = 'SKLOGIN1.';

/** Pure: the text that carries a login between devices. */
export function encodeLoginTransfer(t: { refreshToken: string; scope: string }): string {
  const json = JSON.stringify({ r: t.refreshToken, s: t.scope });
  return TRANSFER_PREFIX + base64url(new TextEncoder().encode(json));
}

/** Pure: finds and decodes a transfer in pasted text (extra spaces or words around it are fine). */
export function decodeLoginTransfer(text: string): { refreshToken: string; scope: string } | null {
  const m = text.match(/SKLOGIN1\.([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))) as { r?: unknown; s?: unknown };
    if (typeof j.r !== 'string' || !j.r) return null;
    return { refreshToken: j.r, scope: typeof j.s === 'string' ? j.s : '' };
  } catch {
    return null;
  }
}

/**
 * This device's login as transfer text, or null if not logged in. The caller
 * signs this device out afterwards: Spotify rotates the login on every
 * refresh, so two devices sharing one would knock each other out.
 */
export function exportLogin(): string | null {
  const t = readTokens();
  return t?.refreshToken ? encodeLoginTransfer(t) : null;
}

/** Takes over a login copied from another device. Throws a readable Error if it can't. */
export async function importLogin(text: string): Promise<void> {
  const d = decodeLoginTransfer(text);
  if (!d) throw new Error('That isn’t a Shower Karaoke login. Copy it again on the other device.');
  try {
    await refresh({ accessToken: '', refreshToken: d.refreshToken, expiresAt: 0, scope: d.scope });
  } catch (e) {
    if (e instanceof AuthError && e.needsLogin) {
      throw new Error('That login has expired or was already used. Copy a fresh one on the other device.');
    }
    throw new Error('Couldn’t reach Spotify to check the login. Try again in a moment.');
  }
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
