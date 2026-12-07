import { el } from '../util/format';
import type { Wrapped } from '../wrapped';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function hoursMinutes(ms: number): string {
  const m = Math.round(ms / 60_000);
  return m < 60 ? plural(m, 'minute') : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

/** Full-screen look back over the year, opened from Setup. */
export class WrappedScreen {
  readonly root = el('div', 'wrapped');
  private stage = el('div', 'stage');

  constructor(onClose: () => void) {
    const done = el('button', 'setup-btn setup-close wr-done', ['Done']);
    done.addEventListener('click', onClose);
    this.root.append(this.stage, done);
  }

  render(w: Wrapped): void {
    const head = el('div', 'tl-head', [el('div', 'slot-label', [`Shower Wrapped · ${w.year}`])]);
    if (!w.showers) {
      head.append(
        el('h1', 'tl-title', ['Nothing yet']),
        el('div', 'tl-sub', [`No showers logged in ${w.year} on this iPad. Sing one and come back.`]),
      );
      this.stage.replaceChildren(el('section', 'screen wr', [head]));
      return;
    }

    head.append(
      el('h1', 'tl-title', [`${plural(w.showers, 'shower')}, ${plural(w.songs, 'song')}`]),
      el('div', 'tl-sub', [`${hoursMinutes(w.durationMs)} under the water · ${plural(w.distinctSongs, 'different song')}`]),
    );

    const card = (big: string, label: string, sub: string, accent = false) =>
      el('div', 'tl-card', [
        el('div', `tl-num wr-num${accent ? ' accent' : ''}`, [big]),
        el('div', 'tl-card-label', [label]),
        el('div', 'tl-card-sub', [sub]),
      ]);
    const cards = el('div', 'tl-cards', [
      card(String(w.longestStreakDays), 'Longest streak', w.longestStreakDays === 1 ? 'day in a row' : 'days in a row', true),
      card(w.favouriteDay ?? '—', 'Favourite day', w.favouriteDay ? 'most showers' : 'no clear winner'),
      w.mostRetaken
        ? card(`${w.mostRetaken.count}×`, 'Most retaken', w.mostRetaken.title)
        : card('0', 'Retakes', 'Clean all year'),
    ]);

    const rows = (title: string, items: { left: string; right: string }[]) =>
      el('div', 'tl-top', [
        el('div', 'tl-top-title', [title]),
        ...items.map((it, i) =>
          el('div', 'tl-row', [
            el('div', 'tl-row-title', [el('span', `tl-rank${i === 0 ? ' accent' : ''}`, [String(i + 1)]), it.left]),
            el('div', 'tl-row-count', [it.right]),
          ]),
        ),
      ]);

    const ls = w.longestShower!;
    const longest = new Date(ls.startedAt).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

    this.stage.replaceChildren(
      el('section', 'screen wr', [
        head,
        cards,
        el('div', 'wr-cols', [
          rows('Most sung', w.topSongs.map((s) => ({ left: s.title, right: `${s.count}×` }))),
          el('div', 'wr-side', [
            rows('Top artists', w.topArtists.map((a) => ({ left: a.artist, right: `${a.count}×` }))),
            el('div', 'tl-top', [
              el('div', 'tl-top-title', ['Longest shower']),
              el('div', 'wr-longest', [`${hoursMinutes(ls.durationMs)} · ${plural(ls.songs, 'song')} · ${longest}`]),
            ]),
          ]),
        ]),
      ]),
    );
  }
}
