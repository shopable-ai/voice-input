'use strict';

// node tests/pixel-drawer-geometry.cjs evidence/pixel5-retest-2026-12-25[/pixel]
// Portrait Pixel 5 captures at 440 dpi. Pixel intervals are half-open. Read only.
const {readFileSync, existsSync} = require('node:fs');
const {join, resolve} = require('node:path');
const {PNG} = require('pngjs');
const assert = require('node:assert/strict');

const dp = 440 / 160;
const WHITE = 0xffffff;
const round = n => Math.round(n * 100) / 100;
const green = color => (color >> 8) & 255;

function read(dir, name) {
  const {width, height, data} = PNG.sync.read(readFileSync(join(dir, name + '.png')));
  assert(height > width, name + ' needs a full portrait screenshot');
  const pixel = (x, y) => data.readUInt32BE(4 * (y * width + x)) >>> 8;
  return {name, width, height, pixel};
}

// Use the transition from the recording pane to the gesture inset, independent
// of where the drawer ends. Both margins must agree with the gesture pill.
function homeBottom({name, width, height, pixel}) {
  const boundary = x => {
    let y = height;
    while (y && pixel(x, y - 1) === WHITE) y--;
    return y;
  };
  const bottom = boundary(0);
  assert(bottom > height / 2 && bottom < height && bottom === boundary(width - 1), name + ' navigation inset');
  const x = Math.floor(width / 2);
  let start = bottom, end = height;
  while (start < end && green(pixel(x, start)) > 180) start++;
  while (end > start && green(pixel(x, end - 1)) > 180) end--;
  assert(end > start && Math.abs(start + end - height - bottom) <= dp, name + ' gesture pill');
  return bottom;
}

// Count short dark strokes across the panel. Long solid runs (redaction bars,
// button backgrounds, horizontal rules) must not reset a blank-space counter.
function inkOnRow(pixel, y, width) {
  let count = 0, run = 0;
  for (let x = 1; x < width; x++) {
    if (green(pixel(x, y)) < 178) run++;
    else {
      if (run < 14 * dp) count += run;
      run = 0;
    }
  }
  return count;
}

// Locate the two thin inset rules below the title and tabs. Skip broad fills
// such as the selected tab. This also exposes blank space moved to the top.
function navigationRule(pixel, top, bottom, right) {
  const inset = Math.round(right * 0.065);
  const rules = [];
  let start;
  for (let y = top; y < bottom; y++) {
    const color = pixel(inset, y);
    let line = color !== WHITE && green(color) > 180;
    for (let x = inset; line && x < right - inset; x += 3) line = pixel(x, y) === color;
    if (line) start ??= y;
    else if (start !== undefined) {
      if (y - start <= 2 * dp) rules.push(start);
      if (rules.length === 2) return rules[1];
      start = undefined;
    }
  }
  throw new Error('Unable to distinguish title and navigation rules');
}

function drawer(im, safe) {
  const {name, width, height, pixel} = im;
  // Sample the light left gutter, including the border but excluding the
  // dimmed system bars. The unmasked top and bottom must have the same width.
  const inside = (x, y) => (pixel(x, y) >> 16) >= 216;
  let top = 0, bottom = height;
  while (top < height && !inside(0, top)) top++;
  while (bottom > top && !inside(0, bottom - 1)) bottom--;
  assert(bottom - top > height / 2, name + ' drawer frame missing');
  function span(y) {
    let x = 0;
    while (x < width && inside(x, y)) x++;
    return x;
  }
  const right = span(top + 1);
  const expected = Math.min(width * 0.8, 400 * dp);
  assert(Math.abs(right - expected) <= dp && Math.abs(span(bottom - 1) - expected) <= dp, name + ' drawer width');
  assert(Math.abs(top - safe.top) <= dp && Math.abs(bottom - safe.bottom) <= dp, name + ' safe area mismatch');

  let whiteEnd = top;
  while (whiteEnd < bottom && pixel(0, whiteEnd) === WHITE) whiteEnd++;
  assert(whiteEnd > top, name + ' white content surface missing');
  // Measure the actual contiguous full-width fill, excluding the right stroke.
  // Count the ink-free tail separately so white or recoloured gaps still fail.
  const fill = pixel(0, bottom - 1);
  let start = bottom;
  outer: while (start > whiteEnd) {
    for (let x = 0; x < right - Math.ceil(2 * dp); x++) {
      if (pixel(x, start - 1) !== fill) break outer;
    }
    start--;
  }
  const rail = bottom - start > dp ? bottom - start : 0;
  let lastInk = top, largestGap = 0;
  const strokes = [];
  for (let y = top; y < bottom; y++) {
    assert(inside(0, y), name + ' broken left edge at y=' + y);
    const n = inkOnRow(pixel, y, right);
    strokes.push(n);
    if (n < 3 * dp) continue;
    largestGap = Math.max(largestGap, y - lastInk);
    lastInk = y + 1;
  }
  assert(lastInk > top, name + ' no visible content');
  const tail = safe.bottom - lastInk;
  // The status line in the current build has no visible control bottom. A
  // glyph-to-edge distance includes padding and cannot certify a layout box.
  const tabsRuleY = navigationRule(pixel, top, bottom, right);
  const metrics = {top, bottom, right, tabsRuleY, whiteEnd, lastInkEnd: lastInk,
    whiteAfterInk: whiteEnd - lastInk, solidRail: rail,
    railPercent: round(100 * rail / (safe.bottom - safe.top)),
    blankAfterInk: tail, blankAfterInkDp: round(tail / dp), largestGap: Math.max(tail, largestGap)};
  return {name, metrics, strokes, pixel};
}

function compareScroll(first, end) {
  const a = first.strokes, b = end.strokes;
  const {top, bottom, right, tabsRuleY} = first.metrics;
  let y = top;
  scan: for (; y < bottom; y++) {
    for (let x = 0; x < right; x++) if (first.pixel(x, y) !== end.pixel(x, y)) break scan;
  }
  assert(y < bottom && y >= tabsRuleY, 'Title or tabs moved, or start and end captures are identical');
  const split = y - top;
  // Look for matching foreground runs well inside the clipped viewport.
  // Blank rows and redaction rectangles do not contribute to the match.
  let shift = 0, matches = 0;
  for (let dy = 1; dy < a.length - split; dy++) {
    let score = 0;
    for (let i = split; i < b.length && i + dy < a.length; i++) {
      if (b[i] >= 3 * dp && b[i] === a[i + dy]) score++;
    }
    if (score > matches) { shift = dy; matches = score; }
  }
  assert(shift > dp && matches > 44 * dp, 'No measurable upward scroll of common content');
  return {firstChangedY: y, contentShiftUp: shift, matchingInkRows: matches};
}

function run(directory) {
  const dir = existsSync(join(directory, 'pixel')) ? join(directory, 'pixel') : directory;
  const reference = read(dir, 'initial');
  const {width, height} = reference;
  const load = name => {
    const im = read(dir, name);
    assert(im.width === width && im.height === height, name + ' mismatched viewport');
    return im;
  };
  // The bare home status bar is white on white. Establish its lower edge
  // from the separate initial settings capture, never from the candidate.
  let top = 0;
  while (top < height && reference.pixel(0, top) !== WHITE) top++;
  assert(top > 0 && top < height / 4, 'Cannot locate the top system bar');
  const bottom = homeBottom(load('home8'));
  assert.equal(homeBottom(load('home9')), bottom, 'Home navigation inset changed');
  const safe = {top, bottom, height: bottom - top, gestureInset: height - bottom};
  const initial = drawer(reference, safe);
  const old = drawer(load('computer8'), safe);
  const first = drawer(load('computer9'), safe);
  const end = drawer(load('computer9end'), safe);
  const report = {width, height, safe, drawers: Object.fromEntries([initial, old, first, end].map(d => [d.name, d.metrics])),
    comparison: {navigationGrowth: first.metrics.tabsRuleY - old.metrics.tabsRuleY,
      solidRailReduction: old.metrics.solidRail - end.metrics.solidRail,
      blankAfterInkReduction: old.metrics.blankAfterInk - end.metrics.blankAfterInk}};
  // One minimum touch row is a conservative visual regression alarm, separate
  // from the 14 dp specification for the invisible last control's layout box.
  const row = 44 * dp;
  const failures = [];
  for (const {name, metrics: m} of [first, end]) {
    if (m.blankAfterInk > row || m.solidRail > row || m.largestGap > 2 * row) failures.push(name + ' excessive blank area');
    if (m.blankAfterInk >= old.metrics.blankAfterInk) failures.push(name + ' no reduction from baseline');
  }
  if (end.metrics.blankAfterInk <= dp) failures.push('Last line touches the viewport edge');
  try { report.scroll = compareScroll(first, end); } catch (error) { failures.push(error.message); }
  return {...report, failures};
}

if (require.main === module) {
  try {
    assert(process.argv[2], 'Usage: node pixel-drawer-geometry.cjs <evidence directory>');
    const result = run(resolve(process.argv[2]));
    console.log(JSON.stringify(result, null, 2));
    if (result.failures.length) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
