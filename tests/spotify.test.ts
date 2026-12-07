import { describe, expect, it } from 'vitest';
import { appRoot, codeChallenge, decodeLoginTransfer, encodeLoginTransfer, redirectUri } from '../src/spotify/auth';
import { parseCurrentlyPlaying, parseQueue } from '../src/spotify/source';

describe('parseCurrentlyPlaying', () => {
  it('returns null for 204 / empty', () => {
    expect(parseCurrentlyPlaying(null)).toBeNull();
  });

  it('normalises a track', () => {
    const np = parseCurrentlyPlaying(
      {
        is_playing: true,
        progress_ms: 12345,
        currently_playing_type: 'track',
        item: { id: 'abc', name: 'T', duration_ms: 200000, artists: [{ name: 'A' }, { name: 'B' }], album: { name: 'Al' } },
      },
      99,
    );
    expect(np).toEqual({
      kind: 'track', trackId: 'abc', title: 'T', artist: 'A, B', primaryArtist: 'A', album: 'Al',
      durationMs: 200000, progressMs: 12345, isPlaying: true, isLocal: false, sampledAt: 99,
    });
  });

  it('local files have no track id but keep their text', () => {
    const np = parseCurrentlyPlaying({
      currently_playing_type: 'track',
      item: { id: null, is_local: true, name: 'Demo', duration_ms: 1000, artists: [{ name: 'Me' }] },
    });
    expect(np).toMatchObject({ kind: 'track', trackId: null, isLocal: true, title: 'Demo', primaryArtist: 'Me' });
  });

  it('ads come back as kind "ad" with no item', () => {
    expect(parseCurrentlyPlaying({ currently_playing_type: 'ad', is_playing: true, item: null })).toMatchObject({ kind: 'ad', trackId: null });
  });

  it('episodes use the show as artist', () => {
    const np = parseCurrentlyPlaying({ currently_playing_type: 'episode', item: { id: 'e', name: 'Ep', show: { name: 'Pod' } } });
    expect(np).toMatchObject({ kind: 'episode', artist: 'Pod' });
  });

  it('a track type with no item (rare) is unknown, not a broken track', () => {
    expect(parseCurrentlyPlaying({ currently_playing_type: 'track', item: null })?.kind).toBe('unknown');
  });
});

describe('auth helpers', () => {
  it('derives the redirect from where the app is served', () => {
    expect(redirectUri({ origin: 'http://127.0.0.1:5173', pathname: '/' })).toBe('http://127.0.0.1:5173/callback');
    expect(redirectUri({ origin: 'https://pembem.github.io', pathname: '/shower-karaoke/' })).toBe(
      'https://pembem.github.io/shower-karaoke/callback',
    );
    expect(appRoot({ pathname: '/shower-karaoke/callback' })).toBe('/shower-karaoke/');
  });

  it('computes the RFC 7636 example challenge', async () => {
    // Appendix B of RFC 7636.
    expect(await codeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
});

describe('parseQueue', () => {
  it('lists upcoming songs, soonest first, skipping junk', () => {
    const q = parseQueue({
      currently_playing: { id: 'now' },
      queue: [
        { id: 'a', name: 'Song A', duration_ms: 200_000, artists: [{ name: 'X' }, { name: 'Y' }] },
        null,
        { id: 'loc', name: 'Local', is_local: true, artists: [{ name: 'Me' }] },
        { id: 'ep', name: 'Episode 4', type: 'episode', show: { name: 'A Podcast' } },
        { id: 'nameless' },
      ],
    });
    expect(q).toEqual([
      { trackId: 'a', title: 'Song A', artist: 'X, Y', durationMs: 200_000 },
      { trackId: null, title: 'Local', artist: 'Me', durationMs: 0 },
      { trackId: 'ep', title: 'Episode 4', artist: 'A Podcast', durationMs: 0 },
    ]);
  });
  it('is empty for nothing queued', () => {
    expect(parseQueue(null)).toEqual([]);
    expect(parseQueue({ queue: [] })).toEqual([]);
  });
});

describe('login transfer', () => {
  const t = { refreshToken: 'AQB-abc_123.xyz/+=', scope: 'user-read-playback-state user-modify-playback-state' };

  it('round-trips', () => {
    const text = encodeLoginTransfer(t);
    expect(text).toMatch(/^SKLOGIN1\.[A-Za-z0-9_-]+$/);
    expect(decodeLoginTransfer(text)).toEqual(t);
  });

  it('finds it inside pasted text with spaces and line breaks around it', () => {
    expect(decodeLoginTransfer(`  \n${encodeLoginTransfer(t)}\n `)).toEqual(t);
  });

  it('rejects anything else', () => {
    expect(decodeLoginTransfer('hello')).toBeNull();
    expect(decodeLoginTransfer('SKLOGIN1.!!!')).toBeNull();
    expect(decodeLoginTransfer('SKLOGIN1.' + btoa('{"s":"x"}'))).toBeNull(); // no token
  });
});
