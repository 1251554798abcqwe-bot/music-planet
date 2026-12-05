// Demo mode: the real player with a few built-in sample tracks, so anyone can
// try Nebula in a browser without NetEase, an account or the desktop app.
//
// On when the page address has ?demo, or when it is served from *.github.io
// (the public demo). The desktop app loads index.html from a file with no
// ?demo, so it never enters demo mode by accident.
//
// The tracks, covers and lyric lines in app/demo/ were made for this demo.
// demoApi() answers the same paths the NetEase API wrapper answers, in the same
// shapes, so the rest of the player runs unchanged.

export function isDemo(loc) {
  if (!loc) return false;
  let hasParam = false;
  try { hasParam = new URLSearchParams(loc.search || '').has('demo'); } catch (_) { /* no search */ }
  return hasParam || /(^|\.)github\.io$/i.test(loc.hostname || '');
}

const ARTIST = 'Nebula demo track';
export const DEMO_TRACKS = [
  { id: 900001, name: 'Soft Pink', file: 'soft-pink', seconds: 42, lines: [
    'A sample track made for this demo', 'Pale pink light on a quiet wall', 'Slow breath in, slow breath out',
    'The room turns the colour of the song', 'Stay here a little longer', 'Soft pink, all the way down' ] },
  { id: 900002, name: 'Night Drive', file: 'night-drive', seconds: 42, lines: [
    'A sample track made for this demo', 'Blue road, no one else awake', 'Every streetlight keeps the beat',
    'Windows down, the city hums', 'Count the kicks until the bridge', 'Blue all the way home' ] },
  { id: 900003, name: 'Marmalade', file: 'marmalade', seconds: 42, lines: [
    'A sample track made for this demo', 'Orange peel and morning sun', 'Sparks jump on every beat',
    'Spread it thick, spread it bright', 'Kitchen radio turned up loud', 'Marmalade on everything' ] },
];

function song(t, base) {
  const pic = `${base}${t.file}.jpg`, ms = t.seconds * 1000;
  return { id: t.id, name: t.name, fee: 0, dt: ms, duration: ms,
    ar: [{ name: ARTIST }], artists: [{ name: ARTIST }],
    al: { name: 'Nebula demo', picUrl: pic }, album: { name: 'Nebula demo', picUrl: pic } };
}

/** LRC text for a track: its lines spread evenly, the first at 1 s. */
export function demoLrc(t) {
  const gap = (t.seconds - 4) / t.lines.length;
  return t.lines.map((line, i) => {
    const s = 1 + i * gap, mm = String(Math.floor(s / 60)).padStart(2, '0'), ss = (s % 60).toFixed(2).padStart(5, '0');
    return `[${mm}:${ss}]${line}`;
  }).join('\n');
}

const idOf = path => Number((/[?&]ids?=(\d+)/.exec(path) || [])[1]);
const find = path => DEMO_TRACKS.find(t => t.id === idOf(path));

/** Answers an API path from the built-in tracks. `base` is the URL of app/demo/. */
export function demoApi(path, base = 'demo/') {
  const p = String(path).split('?')[0];
  if (p === '/login/status') return { data: { code: 200, profile: null, account: null } };
  if (p === '/top/song') return { code: 200, data: DEMO_TRACKS.map(t => song(t, base)) };
  if (p === '/cloudsearch' || p === '/search') {
    const kw = decodeURIComponent((/[?&]keywords=([^&]*)/.exec(path) || [])[1] || '').trim().toLowerCase();
    return { code: 200, result: { songs: DEMO_TRACKS.filter(t => !kw || t.name.toLowerCase().includes(kw)).map(t => song(t, base)) } };
  }
  if (p === '/song/url/v1' || p === '/song/url') {
    const t = find(path);
    return { code: 200, data: t ? [{ id: t.id, url: `${base}${t.file}.mp3`, freeTrialInfo: null }] : [] };
  }
  if (p === '/song/detail') { const t = find(path); return { code: 200, songs: t ? [song(t, base)] : [] }; }
  if (p === '/lyric/new' || p === '/lyric') {
    const t = find(path);
    return { code: 200, lrc: { lyric: t ? demoLrc(t) : '' }, tlyric: { lyric: '' }, yrc: { lyric: '' } };
  }
  return { code: 200 };   // likes, playlists, login refresh: nothing to do in the demo
}
