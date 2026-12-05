import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isDemo, demoApi, demoLrc, DEMO_TRACKS } from '../app/demo.js';
import { parseLRC } from '../app/lyrics.js';

test('demo mode is on only with ?demo or on github.io', () => {
  assert.equal(isDemo({ search: '?demo', hostname: 'localhost' }), true);
  assert.equal(isDemo({ search: '', hostname: 'alexwang-engineering.github.io' }), true);
  assert.equal(isDemo({ search: '', hostname: '' }), false);            // the desktop app (file://)
  assert.equal(isDemo({ search: '?x=1', hostname: 'example.com' }), false);
  assert.equal(isDemo({ search: '', hostname: 'notgithub.io.example.com' }), false);
});

test('the song list, audio link, detail and lyrics all answer for every track', () => {
  const list = demoApi('/top/song?type=0', 'demo/').data;
  assert.equal(list.length, DEMO_TRACKS.length);
  for (const s of list) {
    const url = demoApi(`/song/url/v1?id=${s.id}&level=exhigh`, 'demo/').data[0].url;
    assert.ok(fs.existsSync(new URL(`../app/${url}`, import.meta.url)), `${url} is in the repository`);
    assert.ok(fs.existsSync(new URL(`../app/${s.al.picUrl}`, import.meta.url)), `${s.al.picUrl} is in the repository`);
    assert.equal(demoApi(`/song/detail?ids=${s.id}`).songs[0].name, s.name);
    assert.ok(demoApi(`/lyric/new?id=${s.id}`).lrc.lyric.length > 0);
  }
});

test('lyric lines are timed inside the track', () => {
  for (const t of DEMO_TRACKS) {
    const lines = parseLRC(demoLrc(t));
    assert.equal(lines.length, t.lines.length);
    assert.ok(lines.every(l => l.time >= 0 && l.time < t.seconds));
  }
});

test('search filters by name and unknown paths are harmless', () => {
  assert.equal(demoApi('/cloudsearch?keywords=pink&limit=30&type=1').result.songs.length, 1);
  assert.equal(demoApi('/cloudsearch?keywords=&limit=30').result.songs.length, DEMO_TRACKS.length);
  assert.deepEqual(demoApi('/like?id=1&like=true'), { code: 200 });
  assert.deepEqual(demoApi('/song/url?id=1&br=128000').data, []);
});
