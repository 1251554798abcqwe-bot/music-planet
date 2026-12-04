// Playlist helpers: searching, sorting, summarising and caching a playlist's songs.
// All pure (the store takes its storage as an argument), so they are unit-tested.

/** The fields the player and the list need; keeps a cached 700-song playlist around 100 KB. */
export function slimSong(s) {
  return {
    id: s.id, name: s.name || '', dt: s.dt || 0, fee: s.fee ?? 0,
    ar: (s.ar || []).map(a => ({ id: a.id, name: a.name || '' })),
    al: { id: s.al?.id, name: s.al?.name || '', picUrl: s.al?.picUrl || '' },
  };
}

const norm = t => String(t || '').toLowerCase().normalize('NFKC');
const haystack = s => norm(`${s.name} ${(s.ar || []).map(a => a.name).join(' ')} ${s.al?.name || ''}`);

/**
 * Songs matching a query. Every word must appear somewhere in the title, an
 * artist or the album ("dua lev" finds Levitating by Dua Lipa). Order is kept.
 */
export function filterSongs(songs, query) {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return songs;
  return songs.filter(s => { const h = haystack(s); return words.every(w => h.includes(w)); });
}

export const SORTS = [
  { id: 'default', label: '默认顺序' },
  { id: 'reverse', label: '倒序' },
  { id: 'name', label: '按歌名' },
  { id: 'artist', label: '按歌手' },
  { id: 'duration', label: '按时长' },
];

/** A sorted copy; 'default' returns the list as the playlist has it. */
export function sortSongs(songs, mode) {
  const cmp = (a, b) => String(a).localeCompare(String(b), 'zh-Hans-CN', { sensitivity: 'base', numeric: true });
  const artist = s => (s.ar || []).map(a => a.name).join(' ');
  switch (mode) {
    case 'reverse': return songs.slice().reverse();
    case 'name': return songs.slice().sort((a, b) => cmp(a.name, b.name));
    case 'artist': return songs.slice().sort((a, b) => cmp(artist(a), artist(b)) || cmp(a.name, b.name));
    case 'duration': return songs.slice().sort((a, b) => (a.dt || 0) - (b.dt || 0));
    default: return songs;
  }
}

/** "681 首 · 约 42 小时" / "12 首 · 48 分钟". */
export function summarise(songs) {
  const ms = songs.reduce((t, s) => t + (s.dt || 0), 0);
  const mins = Math.round(ms / 60000);
  let len = '';
  if (mins >= 600) len = `约 ${Math.round(mins / 60)} 小时`;
  else if (mins >= 60) len = `${Math.floor(mins / 60)} 小时 ${mins % 60} 分`;
  else if (mins > 0) len = `${mins} 分钟`;
  return `${songs.length} 首` + (len ? ` · ${len}` : '');
}

/** Changes whenever the playlist's contents do (the server bumps trackUpdateTime). */
export function playlistStamp(pl) { return `${pl?.trackUpdateTime || 0}:${pl?.trackCount ?? 0}`; }

/** A shuffled copy (Fisher–Yates); rnd is injectable for tests. */
export function shuffled(list, rnd = Math.random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/**
 * Remembers the songs of the playlists opened most recently, so reopening one
 * is instant and works on a slow connection. Keeps `max` playlists; the least
 * recently used one is dropped first, also when storage is full.
 */
export class PlaylistStore {
  constructor(storage, { max = 6, prefix = 'mp_pl_' } = {}) { this.s = storage; this.max = max; this.prefix = prefix; }
  _index() { try { return JSON.parse(this.s.getItem(this.prefix + 'index') || '[]'); } catch { return []; } }
  _saveIndex(ix) { try { this.s.setItem(this.prefix + 'index', JSON.stringify(ix)); } catch { /* full: the entries are still readable */ } }
  /** { stamp, songs, savedAt } or null. */
  get(id) {
    try {
      const rec = JSON.parse(this.s.getItem(this.prefix + id) || 'null');
      if (!rec || !Array.isArray(rec.songs)) return null;
      this._saveIndex([String(id), ...this._index().filter(x => x !== String(id))]);   // most recent first
      return rec;
    } catch { return null; }
  }
  set(id, stamp, songs, now = Date.now()) {
    const key = String(id);
    let ix = [key, ...this._index().filter(x => x !== key)];
    while (ix.length > this.max) this.s.removeItem(this.prefix + ix.pop());
    const data = JSON.stringify({ stamp, savedAt: now, songs: songs.map(slimSong) });
    for (;;) {
      try { this.s.setItem(this.prefix + key, data); break; }
      catch {
        if (ix.length <= 1) { ix = []; break; }          // does not fit even alone: skip caching it
        this.s.removeItem(this.prefix + ix.pop());       // make room by dropping the oldest
      }
    }
    this._saveIndex(ix);
    return ix.includes(key);
  }
  isFresh(id, stamp) { const r = this.get(id); return !!r && r.stamp === stamp; }
}
