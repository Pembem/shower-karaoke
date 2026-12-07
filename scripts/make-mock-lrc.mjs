// Usage: node scripts/make-mock-lrc.mjs src/mock/lrc
// One-off: generate the invented sample LRC files for mock mode.
// All words below are original placeholder lyrics written for this project.
import { writeFileSync } from 'node:fs';

const out = process.argv[2];

const V = (name, ...lines) => ({ name, lines });

const songs = [
  {
    file: 'morning-static', title: 'Morning Static', artist: 'Hollow Kettle', durationMs: 130_000, lineMs: 3300, introMs: 7000,
    sections: [
      V('v', 'Radio is crackling in the hallway', 'Somebody is singing out of tune', 'I think that somebody is me now', 'Warming up the pipes and the room'),
      V('c', 'Morning static, morning static', 'Fuzzy little song inside my head', 'Morning static, morning static', 'Better than the silence in my bed'),
      V('v', 'Water takes a minute to remember', 'Kettle takes a minute to agree', 'Give the day a minute to get started', 'Give the voice a minute to be free'),
      V('c', 'Morning static, morning static', 'Fuzzy little song inside my head', 'Morning static, morning static', 'Better than the silence in my bed'),
    ],
  },
  {
    file: 'cold-water-anthem', title: 'Cold Water Anthem', artist: 'The Tile Echoes', durationMs: 221_000, lineMs: 4200, introMs: 9000,
    sections: [
      V('v', 'Woke up with the radio still humming', 'Coffee going cold beside the sink', 'I left the porch light on for nobody', 'Now I’m standing here too loud to think'),
      V('c', 'So turn it up and let the walls sing back', 'Every tile’s a stadium tonight', 'Cold water running down the soundtrack (down the soundtrack)', 'I’m a headline in a fog of light'),
      V('v', 'Neighbours knocking on the plaster', 'I just knock right back in time', 'Every morning’s getting faster', 'Every chorus sounds like mine'),
      V('c', 'So turn it up and let the walls sing back', 'Every tile’s a stadium tonight', 'Cold water running down the soundtrack (down the soundtrack)', 'I’m a headline in a fog of light'),
      V('b', 'Hold it, hold it', 'Let the steam take the high notes', 'Hold it, hold it', 'I’m not done yet'),
      V('c', 'So turn it up and let the walls sing back', 'Every tile’s a stadium tonight', 'Cold water running down the soundtrack (down the soundtrack)', 'I’m a headline in a fog of light'),
    ],
  },
  {
    file: 'kitchen-floor-disco', title: 'Kitchen Floor Disco', artist: 'Saturday Static', durationMs: 150_000, lineMs: 3000, introMs: 8000,
    sections: [
      V('v', 'Socks on the lino', 'Spinning by the fridge', 'Nobody watching', 'Nobody minds'),
      V('c', 'Kitchen floor disco', 'Lights from the oven', 'Kitchen floor disco', 'Dancing on my own'),
      V('v', 'Toast in the toaster', 'Keeping the beat', 'Cat on the counter', 'Tapping its feet'),
      V('c', 'Kitchen floor disco', 'Lights from the oven', 'Kitchen floor disco', 'Dancing on my own'),
      V('b', 'Turn the tap on, turn it off', 'Hi-hat from the dripping tap'),
      V('c', 'Kitchen floor disco', 'Lights from the oven', 'Kitchen floor disco', 'Dancing on my own'),
    ],
  },
  {
    file: 'slow-glass', title: 'Slow Glass', artist: 'Marina Lowe', durationMs: 252_000, lineMs: 5200, introMs: 12000,
    sections: [
      V('v', 'There’s a window in the bathroom', 'That forgets what it has seen', 'Every morning it goes misty', 'Every evening wiped clean'),
      V('c', 'Slow glass, hold my reflection', 'Just a little longer than you should', 'Slow glass, I lost direction', 'Show me someone doing good'),
      V('v', 'I wrote your name in the condensation', 'Watched it running down like rain', 'Funny how the things we write in water', 'Always find a way to stay'),
      V('c', 'Slow glass, hold my reflection', 'Just a little longer than you should', 'Slow glass, I lost direction', 'Show me someone doing good'),
      V('b', 'And when the steam clears', 'I’ll still be here', 'Rinsing out the years'),
      V('c', 'Slow glass, hold my reflection', 'Just a little longer than you should', 'Slow glass, I lost direction', 'Show me someone doing good'),
    ],
  },
  {
    file: 'last-one-out', title: 'Last One Out', artist: 'Night Bus Choir', durationMs: 140_000, lineMs: 3800, introMs: 6000,
    sections: [
      V('v', 'Clock on the wall says time to go', 'One more verse and then I’m out the door', 'Towel on the hook is calling me', 'Just one chorus, maybe more'),
      V('c', 'Last one out, turn off the water', 'Last one out, switch off the light', 'Last one out, sing it louder', 'Last one out tonight'),
      V('v', 'Fingers wrinkled like a raisin', 'Mirror fogged from side to side', 'Every song needs a good ending', 'This one’s mine'),
      V('c', 'Last one out, turn off the water', 'Last one out, switch off the light', 'Last one out, sing it louder', 'Last one out tonight'),
    ],
  },
];

const fmt = (ms) => {
  const m = Math.floor(ms / 60000);
  const s = ((ms % 60000) / 1000).toFixed(2).padStart(5, '0');
  return `[${String(m).padStart(2, '0')}:${s}]`;
};

for (const s of songs) {
  const outroMs = 10_000;
  let t = s.introMs;
  const rows = [
    `[ti:${s.title}]`,
    `[ar:${s.artist}]`,
    `[length:${fmt(s.durationMs).slice(1, 6)}]`,
    '[re:Shower Karaoke mock — invented lyrics, not a real song]',
  ];
  // Choruses are sung twice through, like most real songs.
  for (const sec of s.sections) if (sec.name === 'c') sec.lines = [...sec.lines, ...sec.lines];
  const sing2 = s.sections.reduce((a, sec) => a + sec.lines.length * s.lineMs, 0);
  const gap2 = Math.max(5000, (s.durationMs - s.introMs - outroMs - sing2) / (s.sections.length - 1));
  s.sections.forEach((sec, i) => {
    for (const line of sec.lines) {
      rows.push(fmt(t) + line);
      t += s.lineMs;
    }
    if (i < s.sections.length - 1) {
      rows.push(fmt(t)); // blank stamp: instrumental break
      t += gap2 - s.lineMs;
    }
  });
  rows.push(fmt(t));
  writeFileSync(`${out}/${s.file}.lrc`, rows.join('\n') + '\n');
  console.log(s.file, 'last line ends', (t / 1000).toFixed(1), 's of', s.durationMs / 1000);
}

writeFileSync(
  `${out}/tracks.json`,
  JSON.stringify(
    songs.map(({ file, title, artist, durationMs }) => ({ id: `mock-${file}`, file, title, artist, album: 'Shower Demos', durationMs })),
    null,
    2,
  ) + '\n',
);
