import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLRC, parseYRC, linesFromLRC, buildLyrics, activeLineIndex,
  wordProgress, matchTranslations, findInterludes,
} from '../app/lyrics.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('parseLRC handles 2- and 3-digit fractions, multiple tags and blank lines', () => {
  const lines = parseLRC('[ti:Song]\n[00:01.50]one\n[00:02.250]two\n[00:00.00][00:03.00]chorus\n[00:04.00]\n');
  assert.deepEqual(lines.map(l => l.text), ['chorus', 'one', 'two', 'chorus']);
  close(lines[1].time, 1.5); close(lines[2].time, 2.25); close(lines[3].time, 3);
});

test('parseYRC reads line and word timing in milliseconds and skips metadata', () => {
  const yrc = [
    '{"t":0,"c":[{"tx":"作曲: "},{"tx":"某人"}]}',
    '[16210,3460](16210,670,0)还(16880,410,0)没(17290,500,0)好',
    '[20000,1000](20000,500,0)Hel(20500,500,0)lo ',
  ].join('\n');
  const lines = parseYRC(yrc);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].text, '还没好');
  close(lines[0].time, 16.21); close(lines[0].end, 19.67);
  close(lines[0].words[0].end, lines[0].words[1].time); // durations chain in ms
  assert.equal(lines[1].text, 'Hello');
});

test('LRC lines become one sweep-filled word lasting until the next line (capped)', () => {
  const lines = linesFromLRC([{ time: 1, text: 'a' }, { time: 3, text: 'b' }, { time: 30, text: 'c' }], 8);
  close(lines[0].end, 3); close(lines[1].end, 11); close(lines[2].end, 38);
  assert.deepEqual(lines[0].words, [{ time: 1, end: 3, text: 'a' }]);
});

test('buildLyrics prefers word-timed YRC and falls back to LRC', () => {
  assert.equal(buildLyrics({ lrc: '[00:01.00]x', yrc: '[1000,500](1000,500,0)y' }).wordTimed, true);
  const lrcOnly = buildLyrics({ lrc: '[00:01.00]x', yrc: '' });
  assert.equal(lrcOnly.wordTimed, false);
  assert.equal(lrcOnly.lines[0].text, 'x');
  assert.deepEqual(buildLyrics({}).lines, []);
});

test('activeLineIndex finds the current line by binary search', () => {
  const lines = [1, 2, 5, 9].map(time => ({ time }));
  assert.equal(activeLineIndex(lines, 0.5), -1);
  assert.equal(activeLineIndex(lines, 2), 1);
  assert.equal(activeLineIndex(lines, 8.99), 2);
  assert.equal(activeLineIndex(lines, 100), 3);
  assert.equal(activeLineIndex([], 3), -1);
});

test('wordProgress is 0 before, linear during and 1 after a word', () => {
  const w = { time: 2, end: 3 };
  assert.equal(wordProgress(w, 1), 0);
  close(wordProgress(w, 2.25), 0.25);
  assert.equal(wordProgress(w, 3.5), 1);
  assert.equal(wordProgress({ time: 2, end: 2 }, 2.1), 1);
});

test('translations match the nearest line within tolerance', () => {
  const lines = [{ time: 10 }, { time: 14 }, { time: 20 }];
  const map = matchTranslations(lines, [{ time: 10.3, text: 'A' }, { time: 13.2, text: 'far' }, { time: 20, text: 'C' }]);
  assert.equal(map.get(0), 'A');
  assert.equal(map.has(1), false);
  assert.equal(map.get(2), 'C');
});

test('interludes are found for a long intro and long gaps only', () => {
  const lines = [{ time: 12, end: 15 }, { time: 16, end: 18 }, { time: 30, end: 32 }];
  assert.deepEqual(findInterludes(lines, 5), [
    { after: -1, start: 0, end: 12 },
    { after: 1, start: 18, end: 30 },
  ]);
});

import { countdownAt } from '../app/lyrics.js';

test('count-in: 3-2-1 before the first line after an intro', () => {
  const lines = [{ time: 12, end: 15 }, { time: 15.5, end: 18 }, { time: 30, end: 33 }];
  assert.equal(countdownAt(lines, 8.5), null);                 // too early
  assert.equal(countdownAt(lines, 9.2).n, 3);
  assert.equal(countdownAt(lines, 10.5).n, 2);
  assert.equal(countdownAt(lines, 11.4).n, 1);
  assert.ok(Math.abs(countdownAt(lines, 10.5).progress - 0.5) < 1e-9);
  assert.equal(countdownAt(lines, 12.1), null);                // singing started
});

test('count-in: after a long gap, never between close lines', () => {
  const lines = [{ time: 12, end: 15 }, { time: 15.5, end: 18 }, { time: 30, end: 33 }];
  assert.equal(countdownAt(lines, 14.8), null);                // 0.5 s gap → no count
  assert.equal(countdownAt(lines, 28).n, 2);                   // 12 s gap → counts
  assert.equal(countdownAt([], 1), null);
  assert.equal(countdownAt([{ time: 2, end: 4 }], 0.5), null); // short intro
});

test('count-in can be shorter: three numbers share whatever lead time is given', () => {
  const lines = [{ time: 12, end: 15 }];
  // 1.5 s lead (three beats at 120 BPM): each number lasts 0.5 s
  assert.equal(countdownAt(lines, 10.4, 1.5), null);
  assert.equal(countdownAt(lines, 10.6, 1.5).n, 3);
  assert.equal(countdownAt(lines, 11.1, 1.5).n, 2);
  assert.equal(countdownAt(lines, 11.6, 1.5).n, 1);
});

test('respaceWords restores spaces the word-timed lyrics dropped, and leaves mismatches alone', async () => {
  const { respaceWords, buildLyrics } = await import('../app/lyrics.js');
  const w = t => ({ time: 0, end: 1, text: t });
  const words = [w('You '), w("don't "), w('even '), w('have'), w('to '), w('do '), w('too '), w('much')];
  assert.equal(respaceWords(words, "You don't even have to do too much"), true);
  assert.equal(words.map(x => x.text).join(''), "You don't even have to do too much");
  const syll = [w('May'), w('be '), w('you')];            // one word split in two: no space inside it
  assert.equal(respaceWords(syll, 'Maybe you'), false);
  assert.equal(syll.map(x => x.text).join(''), 'Maybe you');
  const other = [w('abc'), w('def')];
  assert.equal(respaceWords(other, 'something else'), false);
  assert.equal(other[0].text, 'abc');
  const built = buildLyrics({ yrc: "[1000,2000](1000,500,0)I'm(1500,500,0)going (2000,500,0)through", lrc: "[00:01.00]I'm going through" });
  assert.equal(built.lines[0].text, "I'm going through");
});
