// Getting a song's audio URL quickly.
//
// NetEase is asked for each quality level (best first). Asking one after the
// other cost ~1.3 s per refused level; here all levels are requested at the
// same time and the best one that answered wins. Results are cached for a few
// minutes so a prefetched song (next in queue, or one being hovered) starts
// almost at once.

export const URL_TTL_MS = 8 * 60 * 1000;   // NetEase links expire after ~20 min

/**
 * tries: [{ quality, run: () => Promise<{url, trial}|null> }] in best-first order.
 * All run at once; resolves with the first success in priority order, or null.
 */
export async function bestOf(tries) {
  const pending = tries.map(t => Promise.resolve().then(t.run).then(r => (r && r.url ? { ...r, quality: t.quality } : null)).catch(() => null));
  for (const p of pending) {
    const r = await p;
    if (r) return r;
  }
  return null;
}

export class UrlCache {
  constructor(ttl = URL_TTL_MS, now = () => Date.now(), max = 40) {
    this.ttl = ttl; this.now = now; this.max = max; this.map = new Map();
  }

  /** Returns the cached promise for id, or starts load() and caches it. */
  get(id, load) {
    const hit = this.map.get(id);
    if (hit && this.now() - hit.at < this.ttl) return hit.p;
    const entry = { at: this.now(), p: null };
    entry.p = Promise.resolve().then(load).then(r => {
      if (!r && this.map.get(id) === entry) this.map.delete(id);   // don't cache failures
      return r;
    }, () => { if (this.map.get(id) === entry) this.map.delete(id); return null; });
    this.map.set(id, entry);
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
    return entry.p;
  }

  has(id) {
    const hit = this.map.get(id);
    return !!hit && this.now() - hit.at < this.ttl;
  }

  drop(id) { this.map.delete(id); }
}
