import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slimSong, filterSongs, sortSongs, summarise, playlistStamp, shuffled, PlaylistStore } from '../app/playlists.js';

const song = (id, name, artists, album, dt = 200000) => ({ id, name, dt, ar: artists.map(n => ({ name: n })), al: { name: album, picUrl: `http://p/${id}.jpg` }, extra: 'x'.repeat(500) });
const list = [song(1, 'Levitating', ['Dua Lipa'], 'Future Nostalgia', 203000), song(2, '晴天', ['周杰伦'], '叶惠美', 269000), song(3, 'Blinding Lights', ['The Weeknd'], 'After Hours', 200000), song(4, 'levitating (Remix)', ['Dua Lipa', 'DaBaby'], 'Single', 190000)];

test('filterSongs: every word must match title, artist or album; case and width do not matter', () => {
  assert.deepEqual(filterSongs(list, 'dua lev').map(s => s.id), [1, 4]);
  assert.deepEqual(filterSongs(list, '周杰伦').map(s => s.id), [2]);
  assert.deepEqual(filterSongs(list, 'AFTER hours').map(s => s.id), [3]);
  assert.deepEqual(filterSongs(list, 'ｄｕａ').map(s => s.id), [1, 4]);
  assert.equal(filterSongs(list, '   '), list);
  assert.deepEqual(filterSongs(list, 'nothing here'), []);
});

test('sortSongs returns copies in the asked order and leaves the original alone', () => {
  assert.equal(sortSongs(list, 'default'), list);
  assert.deepEqual(sortSongs(list, 'reverse').map(s => s.id), [4, 3, 2, 1]);
  assert.deepEqual(sortSongs(list, 'duration').map(s => s.id), [4, 3, 1, 2]);
  const byName = sortSongs(list, 'name').map(s => s.name);
  assert.ok(byName.indexOf('Blinding Lights') < byName.indexOf('Levitating') && byName.indexOf('Levitating') < byName.indexOf('levitating (Remix)'));
  assert.deepEqual(list.map(s => s.id), [1, 2, 3, 4]);
});

test('summarise and playlistStamp', () => {
  assert.equal(summarise(list), '4 首 · 14 分钟');
  assert.equal(summarise(Array.from({ length: 681 }, () => ({ dt: 222000 }))), '681 首 · 约 42 小时');
  assert.equal(summarise([{ dt: 3600000 }, { dt: 1500000 }]), '2 首 · 1 小时 25 分');
  assert.equal(summarise([]), '0 首');
  assert.notEqual(playlistStamp({ trackUpdateTime: 1, trackCount: 5 }), playlistStamp({ trackUpdateTime: 2, trackCount: 5 }));
});

test('shuffled keeps every song exactly once', () => {
  const out = shuffled(list, () => 0.3);
  assert.deepEqual(out.map(s => s.id).sort(), [1, 2, 3, 4]);
  assert.deepEqual(list.map(s => s.id), [1, 2, 3, 4]);
});

function fakeStorage(limit = Infinity) {
  const m = new Map();
  return { m,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { let size = 0; for (const [kk, vv] of m) if (kk !== k) size += vv.length; if (size + v.length > limit) throw new Error('QuotaExceededError'); m.set(k, v); },
    removeItem: k => m.delete(k) };
}

test('PlaylistStore: instant reopen, slim records, freshness by stamp', () => {
  const st = new PlaylistStore(fakeStorage());
  assert.equal(st.get(7), null);
  st.set(7, '1:4', list, 123);
  const rec = st.get(7);
  assert.equal(rec.songs.length, 4);
  assert.equal(rec.songs[0].extra, undefined, 'only the needed fields are stored');
  assert.deepEqual(rec.songs[0], JSON.parse(JSON.stringify(slimSong(list[0]))));
  assert.equal(st.isFresh(7, '1:4'), true);
  assert.equal(st.isFresh(7, '2:5'), false);
});

test('PlaylistStore: keeps the most recent playlists and drops the oldest when full', () => {
  const st = new PlaylistStore(fakeStorage(), { max: 3 });
  for (const id of [1, 2, 3]) st.set(id, 's', list);
  st.get(1);                 // 1 is now the most recently used
  st.set(4, 's', list);      // drops 2, the least recently used
  assert.equal(st.get(2), null);
  assert.ok(st.get(1) && st.get(3) && st.get(4));
  const small = fakeStorage(1500);                          // room for about two playlists
  const s2 = new PlaylistStore(small, { max: 6 });
  s2.set(1, 's', list); s2.set(2, 's', list); s2.set(3, 's', list);
  assert.ok(s2.get(3), 'the newest is kept');
  assert.equal(s2.get(1), null, 'the oldest made room');
  const tiny = new PlaylistStore(fakeStorage(50));
  assert.equal(tiny.set(9, 's', list), false, 'too big to cache: skipped without throwing');
});
