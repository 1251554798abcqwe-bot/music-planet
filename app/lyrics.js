// Lyric parsing and timing for Nebula's immersive lyrics.
// Pure functions only (no DOM) so they are unit-tested in test/lyrics.test.mjs.
//
// Two sources:
//  * LRC  — line timing only:   [mm:ss.xx]text
//  * YRC  — NetEase word timing: [lineStartMs,lineDurMs](wordStartMs,wordDurMs,0)word(...)...
//    The API docs describe the word duration as centiseconds, but their own
//    example "(16210,670,0)还(16880,410,0)" only adds up in milliseconds
//    (16210 + 670 = 16880), so durations are read as milliseconds.
//
// Every parsed line has the same shape:
//   { time, end, text, words: [{ time, end, text }] }   (seconds)
// LRC lines get a single "word" spanning the whole line, so the renderer can
// sweep-fill any song the same way.

const LRC_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

/** Parses LRC text into lines sorted by time. Handles multiple tags per line. */
export function parseLRC(lrc) {
  const lines = [];
  for (const raw of String(lrc || '').split(/\r?\n/)) {
    const times = [];
    let m, last = 0;
    LRC_TAG.lastIndex = 0;
    while ((m = LRC_TAG.exec(raw)) !== null) {
      const frac = m[3] ? Number(m[3]) / 10 ** m[3].length : 0;
      times.push(Number(m[1]) * 60 + Number(m[2]) + frac);
      last = LRC_TAG.lastIndex;
    }
    const text = raw.slice(last).trim();
    if (!times.length || !text) continue;
    for (const time of times) lines.push({ time, text });
  }
  lines.sort((a, b) => a.time - b.time);
  return lines;
}

const YRC_LINE = /^\[(\d+),(\d+)\](.*)$/;
const YRC_WORD = /\((\d+),(\d+),\d+\)([^(]*)/g;

/** Parses NetEase YRC word-timed lyrics. Metadata (JSON) lines are skipped. */
export function parseYRC(yrc) {
  const lines = [];
  for (const raw of String(yrc || '').split(/\r?\n/)) {
    const m = YRC_LINE.exec(raw.trim());
    if (!m) continue;
    const time = Number(m[1]) / 1000;
    const end = time + Number(m[2]) / 1000;
    const words = [];
    let w;
    YRC_WORD.lastIndex = 0;
    while ((w = YRC_WORD.exec(m[3])) !== null) {
      if (!w[3]) continue;
      const wt = Number(w[1]) / 1000;
      words.push({ time: wt, end: wt + Number(w[2]) / 1000, text: w[3] });
    }
    const text = words.map(x => x.text).join('').trim();
    if (text) lines.push({ time, end, text, words });
  }
  lines.sort((a, b) => a.time - b.time);
  return lines;
}

/**
 * Turns LRC lines into the common shape. A line lasts until the next line
 * starts (capped so a long instrumental gap doesn't stretch the sweep).
 */
export function linesFromLRC(lrcLines, maxLine = 8) {
  return lrcLines.map((l, i) => {
    const next = lrcLines[i + 1]?.time ?? l.time + maxLine;
    const end = Math.min(next, l.time + maxLine);
    return { time: l.time, end, text: l.text, words: [{ time: l.time, end, text: l.text }] };
  });
}

/**
 * Restores missing spaces between timed words using a reference line with the
 * same letters. Only adds a space where the reference has one and the word
 * does not; if the letters do not match the reference exactly, nothing changes.
 * Returns true when at least one space was added.
 */
export function respaceWords(words, reference) {
  const squash = t => String(t).replace(/\s+/g, '');
  const ref = String(reference || '').trim();
  if (!words?.length || squash(words.map(w => w.text).join('')) !== squash(ref)) return false;
  let pos = 0, changed = false;
  words.forEach((w, i) => {
    for (const ch of squash(w.text)) { while (/\s/.test(ref[pos])) pos++; if (ref[pos] === ch) pos++; }
    if (i < words.length - 1 && /\s/.test(ref[pos] || '') && !/\s$/.test(w.text)) { w.text += ' '; changed = true; }
  });
  return changed;
}

/** Picks the best source: word-timed YRC if present, else LRC. */
export function buildLyrics({ lrc = '', yrc = '' } = {}) {
  const y = parseYRC(yrc);
  if (y.length) {
    // Word-timed lyrics sometimes drop the space between two words ("haveto",
    // "I'mgoing"). The plain line-timed lyrics have the right spacing, so borrow it.
    const plain = parseLRC(lrc);
    if (plain.length) for (const line of y) {
      const ref = plain.find(l => Math.abs(l.time - line.time) < 0.6);
      if (ref && respaceWords(line.words, ref.text)) line.text = line.words.map(w => w.text).join('').trim();
    }
    return { lines: y, wordTimed: true };
  }
  return { lines: linesFromLRC(parseLRC(lrc)), wordTimed: false };
}

/** Index of the line being sung at time t (the last line that has started), or -1. */
export function activeLineIndex(lines, t) {
  let lo = 0, hi = lines.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

/** 0..1 fill for a word at time t. */
export function wordProgress(word, t) {
  if (t <= word.time) return 0;
  if (t >= word.end || word.end <= word.time) return 1;
  return (t - word.time) / (word.end - word.time);
}

/**
 * Matches translation lines (LRC) to lyric lines by nearest start time, within
 * `tolerance` seconds — YRC and LRC timestamps for the same line can differ a little.
 */
export function matchTranslations(lines, transLrcLines, tolerance = 0.6) {
  const out = new Map();
  for (let i = 0; i < lines.length; i++) {
    let best = null, bestGap = tolerance;
    for (const tl of transLrcLines) {
      const gap = Math.abs(tl.time - lines[i].time);
      if (gap <= bestGap) { best = tl; bestGap = gap; }
    }
    if (best) out.set(i, best.text);
  }
  return out;
}

/**
 * Instrumental gaps long enough to show a "breathing dots" cue:
 * returns [{ after, start, end }] where `after` is the line index before the gap (-1 = intro).
 */
export function findInterludes(lines, minGap = 5) {
  const gaps = [];
  if (lines.length && lines[0].time >= minGap) gaps.push({ after: -1, start: 0, end: lines[0].time });
  for (let i = 0; i < lines.length - 1; i++) {
    const start = lines[i].end, end = lines[i + 1].time;
    if (end - start >= minGap) gaps.push({ after: i, start, end });
  }
  return gaps;
}

/**
 * Count-in before singing resumes: during the last `lead` seconds before a
 * line that follows a long quiet stretch (the intro, or a gap of at least
 * `minGap` seconds), returns { next, remaining, n, progress }:
 *   remaining — seconds until the line starts (0 < remaining <= lead)
 *   n         — the number to show: 3, 2, 1 (each lasts lead / counts seconds)
 *   progress  — 0 at the start of the count-in, 1 when the line starts
 * Otherwise null.
 */
export function countdownAt(lines, t, lead = 3, minGap = 6, counts = 3) {
  if (!lines.length) return null;
  const next = activeLineIndex(lines, t) + 1;
  if (next >= lines.length) return null;
  const prevEnd = next > 0 ? lines[next - 1].end : 0;
  const startAt = lines[next].time;
  if (startAt - prevEnd < minGap) return null;
  const remaining = startAt - t;
  if (!(remaining > 0 && remaining <= lead)) return null;
  // `counts` numbers share the lead time equally (3-2-1 over `lead` seconds).
  return { next, remaining, n: Math.min(counts, Math.max(1, Math.ceil(remaining / (lead / counts) - 1e-9))), progress: 1 - remaining / lead };
}
