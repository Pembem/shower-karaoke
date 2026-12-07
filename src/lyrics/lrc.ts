/**
 * LRC parsing. Handles:
 *  - [mm:ss], [mm:ss.x], [mm:ss.xx], [mm:ss.xxx] and [mm:ss:xx] stamps
 *  - several stamps on one line ("[00:12.00][01:30.00]Chorus line")
 *  - metadata tags ([ar:], [ti:], [length:] …) and [offset:±ms]
 *  - enhanced/word-level LRC: inline <mm:ss.xx> word stamps are stripped
 *  - blank stamped lines (instrumental breaks) are kept as empty-text lines,
 *    because they mark where the previous line ends
 */

export interface LyricLine {
  /** Start time in ms, after applying [offset:]. */
  t: number;
  text: string;
}

export interface ParsedLrc {
  lines: LyricLine[];
  meta: Record<string, string>;
}

const STAMP = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const META = /^\[([a-zA-Z#]+):(.*)\]\s*$/;
const WORD_STAMP = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;

function stampToMs(min: string, sec: string, frac: string | undefined): number {
  let ms = 0;
  if (frac) {
    // ".5" = 500ms, ".05" = 50ms, ".005" = 5ms
    ms = Math.round(Number(frac) * Math.pow(10, 3 - frac.length));
  }
  return Number(min) * 60_000 + Number(sec) * 1000 + ms;
}

export function parseLrc(src: string): ParsedLrc {
  const meta: Record<string, string> = {};
  const lines: LyricLine[] = [];

  for (const raw of src.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;

    STAMP.lastIndex = 0;
    const stamps: number[] = [];
    let lastEnd = 0;
    let m: RegExpExecArray | null;
    // Stamps must be contiguous at the start of the line.
    while ((m = STAMP.exec(line)) && m.index === lastEnd) {
      stamps.push(stampToMs(m[1], m[2], m[3]));
      lastEnd = STAMP.lastIndex;
    }

    if (stamps.length === 0) {
      const mm = META.exec(line);
      if (mm) meta[mm[1].toLowerCase()] = mm[2].trim();
      continue;
    }

    const text = line.slice(lastEnd).replace(WORD_STAMP, '').replace(/\s+/g, ' ').trim();
    for (const t of stamps) lines.push({ t, text });
  }

  const offset = Number(meta.offset);
  // LRC convention: positive offset shifts lyrics earlier.
  if (Number.isFinite(offset) && offset !== 0) {
    for (const l of lines) l.t = Math.max(0, l.t - offset);
  }

  // Stable sort keeps original order for identical stamps.
  lines.sort((a, b) => a.t - b.t);

  // Collapse runs of empty lines; drop a leading empty line at t=0.
  const out: LyricLine[] = [];
  for (const l of lines) {
    const prev = out[out.length - 1];
    if (l.text === '' && (!prev || prev.text === '')) {
      if (prev && prev.text === '') continue;
      if (!prev && l.t === 0) continue;
    }
    out.push(l);
  }

  return { lines: out, meta };
}

/** Plain (unsynced) lyrics → non-empty lines. */
export function parsePlain(src: string): string[] {
  return src
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}
