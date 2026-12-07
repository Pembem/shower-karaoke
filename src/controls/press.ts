/**
 * Turns raw pointer events on a touch zone into deliberate actions, rejecting
 * what water does to a touchscreen:
 *
 *  - too short (a droplet hitting the glass)            → ignored
 *  - too long without a hold action (a sheet of water)  → ignored
 *  - a second finger/contact during the press (smear)   → whole press cancelled
 *  - sliding more than a little (a running drip)        → cancelled
 *  - another press soon after an action                 → ignored (cooldown)
 *
 * A zone can also have a hold action that fires after `holdMs` and repeats
 * every `repeatMs` while held (Restart's "back 10s").
 *
 * Pure state machine: time is passed in; the caller drives `tick` from a timer.
 */

export interface PressOptions {
  minPressMs: number;
  /** A release later than this (with no hold action) is not a tap. */
  maxTapMs: number;
  /** Hold action fires after this; 0 = no hold action. */
  holdMs: number;
  repeatMs: number;
  cooldownMs: number;
  moveTolerancePx: number;
}

export const PRESS_DEFAULTS: PressOptions = {
  minPressMs: 150,
  maxTapMs: 1500,
  holdMs: 0,
  repeatMs: 1000,
  cooldownMs: 3000,
  moveTolerancePx: 40,
};

export type PressAction = 'tap' | 'hold';

export class PressInterpreter {
  readonly o: PressOptions;
  private pointer: number | null = null;
  private downAt = 0;
  private x0 = 0;
  private y0 = 0;
  private cancelled = false;
  private holds = 0;
  private cooldownUntil = -Infinity;
  /** Other contacts currently down on the screen (smear detection). */
  private extra = new Set<number>();

  constructor(o: Partial<PressOptions> = {}) {
    this.o = { ...PRESS_DEFAULTS, ...o };
  }

  get pressing(): boolean {
    return this.pointer !== null && !this.cancelled;
  }

  down(id: number, t: number, x: number, y: number): void {
    if (this.pointer !== null) {
      // A second contact while pressing: water, not a finger. Cancel.
      this.extra.add(id);
      this.cancelled = true;
      return;
    }
    this.pointer = id;
    this.downAt = t;
    this.x0 = x;
    this.y0 = y;
    this.holds = 0;
    this.cancelled = t < this.cooldownUntil;
  }

  move(id: number, x: number, y: number): void {
    if (id !== this.pointer) return;
    if (Math.hypot(x - this.x0, y - this.y0) > this.o.moveTolerancePx) this.cancelled = true;
  }

  /** Call periodically while pressing; returns hold actions due by `t`. */
  tick(t: number): PressAction[] {
    if (this.pointer === null || this.cancelled || !this.o.holdMs) return [];
    const out: PressAction[] = [];
    const held = t - this.downAt;
    while (held >= this.o.holdMs + this.holds * this.o.repeatMs) {
      this.holds++;
      out.push('hold');
    }
    return out;
  }

  up(id: number, t: number): PressAction[] {
    if (this.extra.delete(id)) return [];
    if (id !== this.pointer) return [];
    const out = this.cancelled ? [] : this.tick(t);
    const dur = t - this.downAt;
    const wasCancelled = this.cancelled;
    const holds = this.holds;
    this.pointer = null;
    this.cancelled = false;
    if (wasCancelled) return [];
    if (holds > 0) {
      this.cooldownUntil = t + this.o.cooldownMs;
      return out;
    }
    if (dur >= this.o.minPressMs && dur <= this.o.maxTapMs) {
      this.cooldownUntil = t + this.o.cooldownMs;
      return ['tap'];
    }
    return [];
  }

  cancel(id: number): void {
    this.extra.delete(id);
    if (id === this.pointer) {
      this.pointer = null;
      this.cancelled = false;
    }
  }
}
