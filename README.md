# Shower Karaoke

A lyrics screen for an iPad mounted in the shower. Press play on your phone; the iPad shows what Spotify is playing with big synced lyrics, the song's verse/chorus structure, and what's coming next.

The iPad never plays audio. It reads your Spotify playback and fetches lyrics from [LRCLIB](https://lrclib.net). There's no backend: everything runs in the browser, and your Spotify login, shower log and settings stay on the iPad.

Live at **https://pembem.github.io/shower-karaoke/**

## What's on screen

| Screen | When |
| --- | --- |
| **Singing** | A song with synced lyrics is playing. Previous, current (lit word by word) and next lines; the section you're in (top right) with a strip of the song's sections; a progress bar; *Next: title — artist* from your queue. Karaoke-style cues: an *Intro* / *Instrumental* card with time left during long gaps, the coming line shown early with 3-2-1 dots before vocals return, the header counting into the next section (“Chorus in 3”), and bracketed backing vocals drawn smaller and quieter. |
| **By heart** | The song has no synced lyrics: the time left (and its sections, if you've marked them). |
| **Up next** | The last 10 s of a song, once its lyrics are done: the next song, a countdown, and the two after it. |
| **Tally** | 20 s after your queue runs out (or 5 min after you stop): songs sung, time, retakes, streak, top songs this month. Starting music again dismisses it. |
| **Idle** | Nothing playing: a dim clock. |

Sections (Intro, Verse, Chorus, Bridge, Break, Outro) are guessed from the lyrics: repeated runs of lines are the chorus. When a guess is wrong, fix it in Setup while the song plays.

### Controls

Two big, quiet corners at the bottom, plus the settings gear top left:

- **Restart** (bottom left): tap to go back to the start (counts as a retake); hold to go back 10 s, again every second you keep holding.
- **Skip** (bottom right): tap for the next song.

Built to ignore water: touches shorter than 0.07 s, two-contact smears, sliding drips and a second press within 2 s are all ignored. Controls need Spotify Premium.

### Setup

Tap the **gear** in the top-left corner (holding it works too). It ignores water the same way the corners do. On a computer you can also press **S**; **Escape** closes it.

- **Spotify** — connect / reconnect / disconnect, and copy or paste a login between devices.
- **Sections** — fix the playing song's labels: tap a name to cycle it (verses number themselves), nudge starts by a second, remove, or *Mark a new section here* as the song plays. *Back to automatic* undoes it.
- **Shower log** — *Shower Wrapped* (your year: showers, songs, top songs and artists, longest streak, favourite day, most retaken, longest shower) and *Export as JSON* (`shower-log-YYYY-MM-DD.json`).
- **Accent colour**, **Lyrics size**, **Test mode** (invented demo songs on a fake player; nothing is logged).

## Setting up the iPad

Tested target: iPad Pro 9.7″, iPadOS 16, landscape (1024 × 768).

1. In Safari, open https://pembem.github.io/shower-karaoke/ and tap **Share → Add to Home Screen**. Open it from the Home Screen icon so it runs full screen.
2. Setup opens on first run: tap **Connect Spotify**, sign in, and you're sent back to the app.
   - Home Screen apps keep their own storage, separate from Safari, so sign in from the Home Screen app itself.
   - If the sign-in page doesn't return you to the app, use it in a Safari tab instead (Safari shows its toolbar, but everything else works the same).
   - **If Spotify's sign-in won't work on the iPad at all** (for example, its emailed code page keeps reloading), sign in on another device and move the login across:
     1. On your Mac or iPhone, open https://pembem.github.io/shower-karaoke/, connect Spotify, then open Setup (the gear, top left) and tap **Copy login for another device → Copy and sign out here**.
     2. On the iPad, in Setup, tap **Paste login** (or press and hold in the box, tap Paste, then **Use the login in the box**). Apple's Universal Clipboard carries it between your devices.
     3. Copy something else afterwards so the login doesn't stay on the clipboard. The copied text controls your Spotify playback through this app, so paste it nowhere else.

     The other device signs out as it copies: Spotify replaces the login every time it refreshes, so two devices sharing one would keep knocking each other out.
3. **Keep the screen on.** iPadOS 16 doesn't let Home Screen web apps hold the screen awake (that arrived in iPadOS 18.4), so set **Settings → Display & Brightness → Auto-Lock → Never** while it's mounted and powered. The app dims itself to a static clock when idle.
4. **Lock it to the app** (recommended): **Settings → Accessibility → Guided Access → On**, then triple-click the top button inside the app and tap **Start**. Touch stays on, so the corners work; nothing else on the iPad can be opened by a stray drop.
5. Press play on your phone. That's it.

## Spotify app settings

The app uses Spotify's Authorization Code with PKCE flow entirely in the browser; there is no client secret anywhere. In the [Spotify developer dashboard](https://developer.spotify.com/dashboard), the app (client ID `49bc9384561b400a905e7c57cb80b21d`, in `src/spotify/auth.ts`) needs:

- **APIs used:** Web API
- **Redirect URIs:**
  - `https://pembem.github.io/shower-karaoke/callback`
  - `http://127.0.0.1:5173/callback` (development; Spotify doesn't accept `localhost`)
- **User Management:** apps in Development mode only work for Spotify accounts listed there (up to 5, and the owner needs Premium).

Permissions requested: `user-read-currently-playing`, `user-read-playback-state` (what's playing and the queue) and `user-modify-playback-state` (Restart / Skip).

## Development

```bash
npm install
```

```bash
npm run dev
```

Then open http://127.0.0.1:5173/ (use `127.0.0.1`, not `localhost`, or the Spotify redirect won't match).

Test mode without Spotify: http://127.0.0.1:5173/?mock — optional `&song=1`…`6` (6 has no lyrics), `&at=` seconds into the song, `&speed=1`…`20` to fast-forward. Keyboard in test mode: **Space** pause, **← / →** ±10 s, **N** next, **P** previous, **R** restart, **0** back to the first song.

```bash
npm test
```

```bash
npm run build
```

Code map:

- `src/director.ts` — which screen to show, and the shower session log (pure, tested).
- `src/lyrics/` — LRC parsing, the word-by-word cursor, section detection and editing, LRCLIB lookup with an IndexedDB cache.
- `src/playback/` — the interpolating clock and the mock player; `src/spotify/` — PKCE auth, API calls, now-playing and queue parsing.
- `src/controls/` — the water-resistant press interpreter and the touch corners.
- `src/screens/` — one file per screen, plus Setup and Wrapped.
- `src/session.ts`, `src/wrapped.ts` — tally and year-in-review stats (pure, tested).

The demo songs in `src/mock/` are invented, words and all. Real lyrics are only ever fetched from LRCLIB at runtime and cached on the device; none are stored in this repository.

## Deploying

Every push to `main` runs the tests, builds, and publishes `dist/` to GitHub Pages (`.github/workflows/deploy.yml`). The repository's **Settings → Pages → Source** must be **GitHub Actions**.

## Data and privacy

- Network calls go only to Spotify (`accounts.spotify.com`, `api.spotify.com`) and LRCLIB (`lrclib.net`). No analytics, no third-party scripts; fonts are self-hosted.
- Spotify tokens: `localStorage` on the iPad. Settings: `localStorage`. Shower log, lyrics cache and section fixes: IndexedDB on the iPad.
- The shower log leaves the iPad only when you export it.
