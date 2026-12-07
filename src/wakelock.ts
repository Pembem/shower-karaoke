/**
 * Screen Wake Lock while a song is on screen (Safari 16.4+). Elsewhere, or
 * if the request is refused, we do nothing and Auto-Lock applies.
 *
 * Note: on iPadOS before 18.4, WebKit ignored wake locks in Home Screen web
 * apps; there the README's Auto-Lock setting is what keeps the screen on.
 */
type Sentinel = { released: boolean; release(): Promise<void>; addEventListener(t: 'release', f: () => void): void };
type WakeLockApi = { request(type: 'screen'): Promise<Sentinel> };

export class ScreenAwake {
  private sentinel: Sentinel | null = null;
  private wanted = false;
  private pending = false;
  readonly supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;

  constructor() {
    // The lock is dropped whenever the page is hidden; take it back on return.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.wanted) void this.acquire();
    });
  }

  set(want: boolean): void {
    if (want === this.wanted) return;
    this.wanted = want;
    if (want) void this.acquire();
    else void this.release();
  }

  private async acquire(): Promise<void> {
    if (!this.supported || this.pending || (this.sentinel && !this.sentinel.released)) return;
    this.pending = true;
    try {
      const s = await (navigator as unknown as { wakeLock: WakeLockApi }).wakeLock.request('screen');
      if (!this.wanted) {
        await s.release();
        return;
      }
      this.sentinel = s;
      s.addEventListener('release', () => {
        if (this.sentinel === s) this.sentinel = null;
      });
    } catch {
      /* refused (low battery, not visible): let Auto-Lock decide */
    } finally {
      this.pending = false;
    }
  }

  private async release(): Promise<void> {
    const s = this.sentinel;
    this.sentinel = null;
    try {
      await s?.release();
    } catch {
      /* already released */
    }
  }
}
