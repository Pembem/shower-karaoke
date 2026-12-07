import { describe, expect, it } from 'vitest';
import { appRoot, codeChallenge, redirectUri } from '../src/spotify/auth';
import { parseCurrentlyPlaying } from '../src/spotify/source';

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
