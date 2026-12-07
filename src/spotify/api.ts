import { accessToken, AuthError } from './auth';

const API = 'https://api.spotify.com/v1';

export class RateLimited extends Error {
  constructor(readonly retryAfterMs: number) {
    super(`rate limited for ${retryAfterMs}ms`);
  }
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Authenticated Spotify Web API call. Retries once with a forced token
 * refresh on 401; surfaces 429 as RateLimited with Spotify's Retry-After.
 * Returns null for 204 No Content.
 */
export async function spotify<T>(path: string, init: RequestInit = {}, timeoutMs = 8000): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await accessToken(attempt > 0);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetch(path.startsWith('http') ? path : `${API}${path}`, {
        ...init,
        signal: ctrl.signal,
        headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
      });
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 401 && attempt === 0) continue;
    if (res.status === 401) throw new AuthError('Spotify rejected the token', true);
    if (res.status === 429) {
      const s = Number(res.headers.get('Retry-After'));
      throw new RateLimited((Number.isFinite(s) && s > 0 ? s : 5) * 1000);
    }
    if (res.status === 204) return null;
    if (!res.ok) {
      let msg = res.statusText;
      try {
        msg = (await res.json())?.error?.message ?? msg;
      } catch {
        /* not JSON */
      }
      throw new ApiError(res.status, msg);
    }
    const text = await res.text();
    return text ? (JSON.parse(text) as T) : null;
  }
  return null;
}

/** Follows `next` links (paging objects) up to `max` items. */
export async function spotifyAll<T>(path: string, max = 500): Promise<T[]> {
  const out: T[] = [];
  let next: string | null = path;
  while (next && out.length < max) {
    const page: { items: T[]; next: string | null } | null = await spotify(next);
    if (!page) break;
    out.push(...page.items);
    next = page.next;
  }
  return out.slice(0, max);
}
