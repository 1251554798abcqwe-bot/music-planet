# Nebula (星云)

![Status: Work in Progress](https://img.shields.io/badge/status-work_in_progress-yellow.svg)
[![CI](https://github.com/alexwang-engineering/music-planet/actions/workflows/ci.yml/badge.svg)](https://github.com/alexwang-engineering/music-planet/actions/workflows/ci.yml)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

> 🚧 **Work in progress** — under active development, not feature-complete.
> Feedback and review are welcome via GitHub issues.

A personal-use Electron desktop app that wraps NetEase Cloud Music (网易云音乐)
in a custom Three.js/WebGL player interface, packaged for macOS and Windows.

## Try it in your browser

[Open the demo](https://alexwang-engineering.github.io/music-planet/) — the same
player, running on three short sample tracks made for the demo (no account, no
install). Pick a track and switch the visual mode from the dock. The demo needs a
browser with WebGL; your own music needs the desktop app below.

## Download

Get the latest build from the
[Releases page](https://github.com/alexwang-engineering/music-planet/releases/latest).

**Windows (64-bit):** run `…-windows-setup.exe`, or unzip
`…-windows-portable.zip` and start `Nebula.exe`. The files are not code-signed,
so Windows SmartScreen may show "Windows protected your PC": choose
**More info → Run anyway**. The Windows build is produced and start-tested by
CI; it has not been used day to day the way the macOS build has.

**macOS:** `…-mac-apple-silicon.zip` for M-series Macs, `…-mac-intel.zip` for
Intel Macs.

1. Unzip and move **Nebula** to Applications.
2. Open it once. macOS says it cannot verify the developer, because the build is
   ad-hoc signed and not notarised by Apple.
3. Go to **System Settings → Privacy & Security** and click **Open Anyway**.

Log in with your own NetEase Cloud Music account first: without an account most
songs are locked and will not play (the app says so and points at the login button).
Nebula is an unofficial third-party player for personal use and is not
affiliated with NetEase Cloud Music.

### Or build it yourself

You need a Mac, [Git](https://git-scm.com/) and [Node.js](https://nodejs.org/) 22 or newer.

```bash
git clone https://github.com/alexwang-engineering/music-planet.git
cd music-planet
npm run install:mac      # builds Nebula and puts it in ~/Applications
open ~/Applications/Nebula.app
```

A build made on your own Mac opens without the "unidentified developer"
warning. To update later: `git pull && npm run install:mac`.

## Highlights

- Electron main/renderer separation with a local API lifecycle managed by the
  desktop host.
- A playlist browser that opens instantly after the first time (songs are remembered and only re-fetched when the playlist changes), with search inside the playlist, five sort orders, play-all and shuffle, and a button that jumps to the song that is playing.
- A custom 3D visualiser with user-tunable rhythm and motion controls.
- In 流光 mode the lyrics are the centre-piece: centred and large, tinted with the cover's colours, drifting slowly with the flow, the sung line lifting on each kick. In every mode the lyrics carry a little of the cover's colour.
- One set of interaction rules: every control answers a press in about a tenth of a second, popovers grow from where they were asked for, tab highlights slide, song titles change softly, and all of it switches off under reduced motion.
- Colour character: the cover's colours also set the scene's manner (red turns faster with sharper spikes, blue breathes slower and deeper, yellow and orange throw more sparks, pink glows wider), following published colour–emotion findings; see `app/colour-character.js`.
- Beat-driven light is rate-limited to three flashes per second (WCAG 2.3.1); movement is not limited.
- A quiet interface around the scene: one type scale, three zones with one job each (library sheet, lyrics on the scene, transport dock; the cover and title appear once, in the dock), equal-sized icon buttons and a single solid play button.
- Session-cookie redaction before request or response data reaches logs.
- Packaged builds ask the GitHub API once per start whether a newer release exists and show a notice linking to the download page; nothing is downloaded or installed automatically.
- Electron web security remains enabled, and the companion API binds only to
  `127.0.0.1` instead of the local network.
- `electron-builder` packaging for Apple silicon and Intel macOS targets.

## How it works

- `main.js` is the Electron main process. On launch it spawns a local instance of the [NeteaseCloudMusicApi](https://github.com/Binaryify/NeteaseCloudMusicApi) (an unofficial NetEase Cloud Music API wrapper) on `127.0.0.1:3000`, waits for it to become ready, then opens the app window.
- `app/index.html` is the renderer — the player UI, built with Three.js/WebGL for the 3D visuals.
- API request/response logs are sanitized before being printed (cookies redacted) since NetEase session cookies can appear in query strings.

## How the visuals follow the music

The analysis lives in [`app/audio-analysis.js`](app/audio-analysis.js) and is
unit-tested in `test/audio-analysis.test.mjs`.

- **Bands in Hz.** `AnalyserNode` bins are spaced linearly from 0 Hz to half the
  sample rate, so each bin is `sampleRate / fftSize` wide (about 23 Hz at
  48 kHz with `fftSize` 2048). Bands are set in Hz: kick 40–150, bass 20–250,
  mid 250–2000, high 2000–6000, air 6000–16000.
- **Beats from the kick band only.** A beat is a jump in spectral flux (the sum
  of positive frame-to-frame increases in the spectrum) in the 40–150 Hz band,
  above an adaptive threshold. It is read from a second analyser with
  `smoothingTimeConstant = 0`, because the default 0.8 averaging blurs attacks.
- **One swell per kick.** Each beat pushes the ball outward and lets it ease
  back, settling just before the next expected beat at the measured tempo.
- **Latency compensation.** Features are delayed by
  `AudioContext.outputLatency + baseLatency`, plus the 同步微调 (sync) slider,
  so movement lines up with what you hear on Bluetooth headphones too.
- **Real bloom.** A half-resolution copy of the scene feeds Three.js
  `UnrealBloomPass`; only the glow is added over the normally rendered frame,
  so colours stay exactly as designed. Glow strength follows the bass and kicks
  (辉光强度 slider; 0 turns it off on slower Macs).

  ![Before and after bloom](docs/media/bloom-before-after.png)
- **Immersive lyrics.** Word-timed NetEase lyrics (`/lyric/new`, YRC) fill
  left to right as each word is sung; songs with only line timing (LRC) sweep
  the whole line. Lines move with a staggered spring, fade and blur with
  distance from the sung line, show translations, and long instrumental gaps
  get three breathing dots. Scroll to browse; it eases back after a pause.
  Parsing and timing live in [`app/lyrics.js`](app/lyrics.js) with tests.

  ![Lyrics before and after](docs/media/lyrics-before-after.png)
- **Album-art colours.** The cover is clustered with k-means
  ([`app/palette.js`](app/palette.js)) into a main and a second colour, so an
  orange-on-blue cover gives orange and blue rather than their purple
  average. Orb lines take the main colour; the core, rings, comets and glow
  take the second, easing over instead of snapping. Particles and the nebula
  keep their fixed muted purple.
- **Song transitions.** On a new song the orb inhales, then blooms in the new
  colours.

  ![Song change: inhale, then bloom in new colours](docs/media/song-transition.png)
- **Immersive mode** (`F`, the corner button, or double-click the planet;
  `Esc` to leave). Panels slide away, the window goes full screen, the camera
  eases into a slow wider orbit, and the sung line is shown large with its
  translation and the next line. Moving the mouse brings the controls back.

  ![Immersive mode](docs/media/immersive-mode.png)
- **Spectrum ring and beat sparks.** 96 glowing bars circle the orb, mirrored
  left/right with bass at the bottom and treble at the top (48 log-spaced
  bands, so the bass is not crammed into one bar). Strong kicks throw a burst
  of sparks off the orb surface. Both follow the cover colours and have their
  own sliders (频谱光环, 鼓点火花; 0 turns them off).

  ![Spectrum ring](docs/media/spectrum-ring.png)
- **Rhythm engine.** Besides the kick, snares/claps (1.8–5 kHz, minus part of
  the hat band so cymbals don't count) and hi-hats (8–15 kHz) are detected
  separately, and a beat clock (`TempoTracker`) estimates tempo and phase with
  a phase-locked loop. Kick → swell, glow and sparks; snare → the ring flashes
  and the glow lifts; hats → a faint glow lift; every beat on the grid → a
  soft glow pulse, even through bars where the kick drops out. The tuner
  shows the detected BPM; 节奏联动 scales it (0 = off). On the 118 BPM lab
  track through real Web Audio: 117.9 BPM, 17/17 snares on beats 2 and 4 with
  no false hits, 67 hats for 67 eighth notes.

  ![Rhythm: metronome swing and snare accents](docs/media/rhythm-sequence.png)
- **Easier to use.** The tuner is grouped (节奏 / 星球 / 光效 / 镜头与环境)
  with 柔和 / 标准 / 燃 presets, a hint on each name and double-click to reset
  one slider. Press `?` for a keyboard-shortcut sheet; a one-time hint
  mentions `F` and `?`. If the music service isn't reachable the list says so
  and retries, then offers a 重试 button. A badge next to the time shows the
  quality you actually got (极高 / 标准 / 普通 / 试听). Icon buttons have
  accessible names for VoiceOver.

  ![Tuner, shortcuts and connection state](docs/media/ux-tuner-shortcuts-service.png)
- **Calm motion.** One rule: only the kick and bass move the orb. It turns
  steadily (rolling a little further on each kick, always the same way),
  breathes gently and swells once on each kick, with its surface relief
  swelling at the same moment; the rings, comets and halo swell with it.
  Snares, hats, mids, highs and the beat grid change light (glow, ring flash)
  but never shape or position, and the camera only drifts slowly. Top: before
  (11 motion sources); bottom: after.
- **Visible pulse.** Measured on five real songs at 60 fps, the first calm
  version only changed the orb's size by about 5% per beat, which read as a
  still ball. The orb now rests at 0.96 while music plays and swells about
  10% per beat (soft ceiling under the 1.12 cap), and a fast bass-note pulse
  keeps it moving with the bass line between kicks.

  ![Orb size over 5 s of a real song: before vs after](docs/media/motion-presence.png)
- **动漫 mode.** A third visual mode (视觉模式 → 动漫) puts your own anime
  picture in the centre instead of the orb: an image, GIF or short mp4/webm
  loop, chosen with a click or dragged onto the window, and kept locally in
  IndexedDB for next time (换图 swaps it). It follows the same motion rule as
  the orb: it swells on each kick (up to +8%), floats slowly, and snares, hats
  and the beat grid only brighten it. Its edges are feathered, a blurred copy
  of the picture is its glow, petals drift past and gust on kicks, and a video
  loop plays only while the music does. (The test picture below is an
  original drawing.)

  ![动漫 mode](docs/media/anime-mode.jpg)
- **Count-in (full screen).** In immersive mode, 3-2-1 appears just before
  singing starts (after the intro or any gap of 6 s or more); the edges darken
  a little, the camera moves in, and the first line arrives with a soft bloom.
- **Speed.** The `1×` button (or `[` / `]`, `\` to reset) plays at 0.75× to
  1.5×. Visuals, beat clock and lyrics follow by themselves because they read
  the speed-changed audio; the orb's own drift slows or quickens too. "音调跟着
  速度变" switches between keeping the pitch and tape-style pitch change.
- **Songs start faster.** NetEase quality levels are requested at the same
  time instead of one after another (each refused level used to cost about
  1.3 s), audio no longer waits for lyrics or cover details, the next song in
  the queue and any song you hover are fetched ahead, and clicking another
  song while one is loading switches straight to it.
- **One world.** Sky, distance haze, hills and drifting dust take the orb's
  colour (blended part-way from the old fixed purple), and a soft haze behind
  the orb breathes with the bass and kick.
- **Pronunciation line.** When NetEase has a romanisation for a song (for
  example romaji for Japanese), it is shown under each lyric line and in full
  screen, alongside the translation. `R` turns it on or off.
- **Songs overlap.** Two audio decks share one Web Audio graph. A few seconds
  before a song ends (节奏调节器 → 歌曲衔接, 0–12 s, default 5) the next one
  starts on the other deck and the two blend on equal-power curves, so the
  loudness stays level. At 0 there is no overlap and no silence either: the
  next song is buffered on the standby deck about 15 s ahead and starts as the
  last one ends. Picking another song by hand blends over 0.7 s instead of
  fading to silence first. Pausing during a blend stops both.
- **星系 and 极光.** Two more centre-pieces (视觉模式). 星系 is a spiral of
  9,000 stars that turns steadily and swells once per kick, with bass lighting
  the core, mids the arms and highs the rim. 极光 is four curtains of light
  whose folds drift slowly and rise once per kick, each mirrored faintly on
  still water below it (the same curtain, flipped and rippled). Both take their two colours
  from the cover, and both keep the orb's rule: kick and bass move things,
  everything else only changes light.

  ![星系 (left) and 极光 (right)](docs/media/galaxy-aurora.jpg)
- **Modes blend.** Changing mode is never a cut: the orb draws into a point
  while the galaxy or aurora opens out (about 0.6 s), and the 流光 canvas and
  the 动漫 picture crossfade with the 3D scene.
- **Night sky.** The backdrop is a shader sky: a deep top-to-horizon gradient,
  a soft low band of light in the cover's main colour that breathes with the
  bass, and two faint, slowly drifting cloud layers in its second colour
  (dithered, so the dark gradient does not band). The old hill silhouettes are
  gone, and the blurred-cover wash is much quieter, so covers with mixed
  colours no longer turn the scene grey.
- **Two-tone everything.** The orb's lines flow from the cover's main colour
  into its second colour across a slowly turning diagonal; the galaxy runs
  warm-white heart → main colour → second colour at the rim over a soft
  luminous disc; the sky carries a wash of the second colour high on one side.
  Drifting dust is drawn as fine motes rather than blurry blobs.
- **Colour mixer.** Cover colours are not used raw (`app/colour-mixer.js`).
  Each hue gets the lightness that suits it (blue and violet are lifted,
  green and red are kept off full saturation); the second colour is chosen
  for contrast with the first, and skin tones count for little; highlights are
  a mix round the hue wheel for neighbouring colours and a pale tint of the
  main colour for contrasting ones; near-greyscale covers become pale, soft
  tones instead of brown.
- **On the beat (look-ahead).** The sound goes to the speakers 100 ms after it
  is analysed (a `DelayNode` on the output path), so the visuals know about a
  kick before it is heard. Reactions start 45 ms early and peak on the kick,
  instead of starting at the moment of detection and landing late. Lyrics use
  the heard position, so they stay where they were.
- **GIFs that dance in time.** In 动漫 mode an animated image (GIF, animated
  WebP/PNG) is decoded into frames and shown by the beat clock: one loop spans
  a whole number of beats (the count closest to its natural length) and
  restarts on a beat. Without a locked tempo it plays at its own speed; small
  pixel art is enlarged with crisp pixels.
- **Drag to spin, like water.** Dragging the orb (or the galaxy) does not turn
  it 1:1: its spin eases toward the pointer, it glides on after release, and
  the soft body leans against each change of speed, wobbles back and sends
  ripples over its surface (`app/fluid-drag.js`).
- **Count-in, quieter.** Each number lasts one beat of the song (1.2–2.4 s in
  all) and is drawn as a very large, soft numeral of light in the sky rather
  than a ring in front of the picture.
- **Tempo from the whole mix.** The beat period comes from the
  autocorrelation of the full-band onset strength over the last 10 s, scored
  at 1×, 2×, 3× and 4× each candidate lag so 4/3 and 3/2 mistakes lose. On
  five real songs the old estimate (gaps between detected kicks) wandered
  between 68 and 174 BPM inside one song; the new one held within 1 BPM of
  the listed tempo for four of them and at half-time for the fifth. Detected
  kicks now only set the phase of the grid.
- **Search results have covers.** Search uses `/cloudsearch`, which returns
  each song's album art and duration (`/search` stays as the fallback).
- **Colour follows the cover.** The bottom-bar colour dots were removed: each
  song's cover already sets the orb, rings and accent colours, so a manual
  picker only fought it.

  ![Calm motion: before (top) and after (bottom)](docs/media/calm-motion.png)
- **One coherent picture.** Every effect takes its colour from the cover or the
  orb and fades with the music: the current cover, heavily blurred, washes the
  scene as a faint ambient light (crossfading between songs, dimming when
  paused); a barely-there film grain adds texture; the spectrum ring's bars
  fade towards their tips in a blend of the orb and cover colours and fade
  out when paused or quiet; sparks are fewer and gentler.

  ![Spectrum ring before (left) and softened (right)](docs/media/ambient-softened.png)
- **Adaptive quality.** Frame time is measured every second; below ~45 fps for
  3 s the bloom (then render) resolution steps down, and above ~57 fps for 12 s
  it steps back up.
- **Frame-rate independent.** All smoothing and decay is scaled by frame time,
  so 60 Hz and 120 Hz displays look the same.

On a generated 120 BPM test track with off-beat vocal bursts, played through
real Web Audio analysers in Chrome, the previous detector fired 24 times
(10 on the vocals) and estimated 194 BPM; the new one fired 14 times, all on
kicks, at 120 BPM.

## Run locally

```bash
npm install
npm start
```

## Install on your own Mac

```bash
npm run install:mac
```

Builds Nebula and copies it to `~/Applications/Nebula.app` (a previous copy is
moved to the Trash). Open it from Launchpad or Spotlight.

## Build a distributable

```bash
npm run dist
```

This runs two steps:

1. `predist` stages a minimal, production-only copy of
   [NeteaseCloudMusicApi](https://github.com/Binaryify/NeteaseCloudMusicApi) into
   `api-staging/`, which `electron-builder` bundles into the app's
   `extraResources` as `api-runtime`.
2. `electron-builder --mac --dir` packages an **unpacked** `.app` (no installer)
   for both Apple silicon and Intel.

The built app appears under `dist/`:

```bash
open "dist/mac-arm64/Nebula.app"   # Apple silicon
open "dist/mac/Nebula.app"         # Intel
```

On first launch the app spawns the bundled NetEase API on `127.0.0.1:3000`,
waits for it to become ready, then opens the player window — no separate server
step is needed for the packaged build.

## Notes for reviewers

This is a personal-use project — it does not ship or host any music itself; it talks to NetEase's own (unofficial, community-reverse-engineered) API to play back a user's own accessible content.

The upstream API is unofficial and may change without notice. Users are
responsible for following the service's terms and local copyright rules.

## Verify

```bash
npm ci
node scripts/audit-gate.mjs
npm run check
npm test
```

GitHub Actions ([`ci.yml`](.github/workflows/ci.yml)) runs these installation,
high-severity dependency-audit, syntax and unit-test checks on every push and
pull request. The `node:test` suite covers the main-process helpers in
`lib/main-helpers.js`: cookie redaction in API logs, the allow-list that only
lets `http`/`https` links open in the system browser, and the API start-up
wait loop.

## Dependencies

The unofficial [NeteaseCloudMusicApi](https://github.com/Binaryify/NeteaseCloudMusicApi)
is pinned to `4.32.0` and staged at build time rather than listed as a runtime
dependency, so the bundled API is reproducible and does not shift when upstream
publishes a breaking change. The `predist` step also forces a
`music-metadata@13.0.5` override, the patched release, for that staging install
(the API loads it with a dynamic `import()` and only for cloud uploads). The root
dependency tree forces `brace-expansion@5.0.12`, `basic-ftp@6.2.6`, `tar@8.0.5`
and `minimatch@11.0.10` (for the vulnerable 7–11.0.7 range) to keep the patched
releases; `npm audit` reports no known vulnerabilities.

`scripts/audit-gate.mjs` fails CI on any high or critical advisory except the
reviewed exceptions recorded in that file. There are no exceptions today: the
earlier node-forge exception
([GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv)) was
removed once node-forge 1.4.4 shipped a fix.

## License

Licensed under the [Apache License 2.0](LICENSE).
