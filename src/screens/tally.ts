import { describeDelta, type Session, type TallyStats } from '../session';
import { el, mmss } from '../util/format';

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

export class TallyScreen {
  readonly root = el('section', 'screen tally');
  private shownFor = '';

  render(session: Session, s: TallyStats): void {
    if (this.shownFor === session.id) return;
    this.shownFor = session.id;

    const skipped = session.tracks.filter((t) => t.outcome === 'skipped').length;
    const subtitle = [describeDelta(s.deltaMs), skipped ? `${skipped} ${plural(skipped, 'skip')}.` : '']
      .filter(Boolean)
      .join(' ');

    const card = (num: number, label: string, sub: string, accent = false) =>
      el('div', 'tl-card', [
        el('div', `tl-num${accent ? ' accent' : ''}`, [String(num)]),
        el('div', 'tl-card-label', [label]),
        el('div', 'tl-card-sub', [sub]),
      ]);

    const top = s.topThisMonth.map((t, i) =>
      el('div', 'tl-row', [
        el('div', 'tl-row-title', [el('span', `tl-rank${i === 0 ? ' accent' : ''}`, [String(i + 1)]), t.title]),
        el('div', 'tl-row-count', [`${t.count}×`]),
      ]),
    );

    this.root.replaceChildren(
      el('div', 'tl-head', [
        el('div', 'slot-label', [session.completedSet ? 'Set done · towel time' : 'Shower done']),
        el('h1', 'tl-title', [`${s.songs} ${plural(s.songs, 'song')} in ${mmss(s.durationMs)}`]),
        el('div', 'tl-sub', [subtitle]),
      ]),
      el('div', 'tl-cards', [
        card(s.retakes, plural(s.retakes, 'Retake'), s.retakeSong ? `Most on ${s.retakeSong}` : 'Clean run'),
        card(s.streakDays, 'Day streak', `Longest so far: ${s.longestStreakDays}`, true),
        card(s.songsThisWeek, 'Songs this week', `${s.distinctThisWeek} different ${plural(s.distinctThisWeek, 'song')}`),
      ]),
      el('div', 'tl-top', top.length ? [el('div', 'tl-top-title', ['Most sung this month']), ...top] : []),
    );
  }
}
