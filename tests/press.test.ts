import { describe, expect, it } from 'vitest';
import { PressInterpreter } from '../src/controls/press';

const skip = () => new PressInterpreter();
const restart = () => new PressInterpreter({ holdMs: 700, repeatMs: 1000 });

describe('PressInterpreter — taps', () => {
  it('a deliberate tap fires, including a quick finger tap', () => {
    const p = skip();
    p.down(1, 0, 10, 10);
    expect(p.up(1, 300)).toEqual(['tap']);
    const q = skip();
    q.down(1, 0, 10, 10);
    expect(q.up(1, 90)).toEqual(['tap']);
  });

  it('a droplet-length touch is ignored', () => {
    const p = skip();
    p.down(1, 0, 10, 10);
    expect(p.up(1, 40)).toEqual([]);
  });

  it('a very long touch (water sheet) is ignored', () => {
    const p = skip();
    p.down(1, 0, 10, 10);
    expect(p.up(1, 4000)).toEqual([]);
  });

  it('a second contact during the press cancels it', () => {
    const p = skip();
    p.down(1, 0, 10, 10);
    p.down(2, 100, 50, 50);
    expect(p.up(2, 150)).toEqual([]);
    expect(p.up(1, 300)).toEqual([]);
  });

  it('sliding (a drip running down) cancels', () => {
    const p = skip();
    p.down(1, 0, 10, 10);
    p.move(1, 10, 80);
    expect(p.up(1, 300)).toEqual([]);
  });

  it('small wobble is fine', () => {
    const p = skip();
    p.down(1, 0, 10, 10);
    p.move(1, 25, 30);
    expect(p.up(1, 300)).toEqual(['tap']);
  });

  it('cooldown swallows a quick second tap, then allows the next', () => {
    const p = skip();
    p.down(1, 0, 0, 0);
    expect(p.up(1, 200)).toEqual(['tap']);
    p.down(2, 1000, 0, 0);
    expect(p.up(2, 1300)).toEqual([]);
    p.down(3, 2500, 0, 0);
    expect(p.up(3, 2800)).toEqual(['tap']);
  });

  it('ignored presses do not start a cooldown', () => {
    const p = skip();
    p.down(1, 0, 0, 0);
    p.up(1, 30);
    p.down(2, 200, 0, 0);
    expect(p.up(2, 500)).toEqual(['tap']);
  });
});

describe('PressInterpreter — hold', () => {
  it('tap still restarts', () => {
    const p = restart();
    p.down(1, 0, 0, 0);
    expect(p.tick(400)).toEqual([]);
    expect(p.up(1, 400)).toEqual(['tap']);
  });

  it('holding fires "back 10s" at 700ms and every second after, no tap on release', () => {
    const p = restart();
    p.down(1, 0, 0, 0);
    expect(p.tick(699)).toEqual([]);
    expect(p.tick(700)).toEqual(['hold']);
    expect(p.tick(1500)).toEqual([]);
    expect(p.tick(1700)).toEqual(['hold']);
    expect(p.up(1, 2000)).toEqual([]);
  });

  it('catches up if ticks are late', () => {
    const p = restart();
    p.down(1, 0, 0, 0);
    expect(p.tick(2800)).toEqual(['hold', 'hold', 'hold']);
  });

  it('a hold that started in cooldown does nothing', () => {
    const p = restart();
    p.down(1, 0, 0, 0);
    p.up(1, 200); // tap → cooldown until 2200
    p.down(2, 1000, 0, 0);
    expect(p.tick(2100)).toEqual([]);
    expect(p.up(2, 2150)).toEqual([]);
  });
});
