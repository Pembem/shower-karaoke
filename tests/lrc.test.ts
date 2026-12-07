import { describe, expect, it } from 'vitest';
import { parseLrc, parsePlain } from '../src/lyrics/lrc';

describe('parseLrc', () => {
  it('parses basic stamps with 2- and 3-digit fractions', () => {
    const { lines } = parseLrc('[00:01.50]one\n[00:02.250]two\n[01:03]three');
    expect(lines).toEqual([
      { t: 1500, text: 'one' },
      { t: 2250, text: 'two' },
      { t: 63000, text: 'three' },
    ]);
  });

  it('treats one-digit fractions as tenths and accepts colon separators', () => {
    const { lines } = parseLrc('[00:01.5]a\n[00:02:25]b');
    expect(lines.map((l) => l.t)).toEqual([1500, 2250]);
  });

  it('expands multiple stamps on one line and sorts', () => {
    const { lines } = parseLrc('[00:30.00][00:10.00]chorus\n[00:20.00]verse');
    expect(lines).toEqual([
      { t: 10000, text: 'chorus' },
      { t: 20000, text: 'verse' },
      { t: 30000, text: 'chorus' },
    ]);
  });

  it('reads metadata and applies a positive offset as "earlier"', () => {
    const { lines, meta } = parseLrc('[ar:Someone]\n[ti:Thing]\n[offset:500]\n[00:02.00]x');
    expect(meta).toMatchObject({ ar: 'Someone', ti: 'Thing', offset: '500' });
    expect(lines[0].t).toBe(1500);
  });

  it('applies a negative offset as "later" and never goes below zero', () => {
    expect(parseLrc('[offset:-250]\n[00:01.00]x').lines[0].t).toBe(1250);
    expect(parseLrc('[offset:5000]\n[00:01.00]x').lines[0].t).toBe(0);
  });

  it('strips enhanced word stamps', () => {
    const { lines } = parseLrc('[00:01.00]<00:01.00>Hello <00:01.50>there <00:02.00>you');
    expect(lines[0].text).toBe('Hello there you');
  });

  it('keeps blank stamped lines as breaks but collapses runs and a leading t=0 blank', () => {
    const { lines } = parseLrc('[00:00.00]\n[00:05.00]a\n[00:08.00]\n[00:09.00]\n[00:20.00]b');
    expect(lines).toEqual([
      { t: 5000, text: 'a' },
      { t: 8000, text: '' },
      { t: 20000, text: 'b' },
    ]);
  });

  it('ignores junk and unstamped text', () => {
    const { lines } = parseLrc('hello\n[not a stamp] x\n\n[00:01.00]ok');
    expect(lines).toEqual([{ t: 1000, text: 'ok' }]);
  });

  it('handles CRLF and extra whitespace', () => {
    const { lines } = parseLrc('[00:01.00]  spaced   out  \r\n[00:02.00]b\r\n');
    expect(lines[0].text).toBe('spaced out');
  });

  it('returns nothing for empty input', () => {
    expect(parseLrc('').lines).toEqual([]);
  });
});

describe('parsePlain', () => {
  it('drops blank lines and trims', () => {
    expect(parsePlain(' a \n\n b\r\n')).toEqual(['a', 'b']);
  });
});
