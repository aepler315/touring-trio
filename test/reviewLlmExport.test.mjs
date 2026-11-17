import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildManifest, pairRowsPerSheet, parseArgs, resolveCrop, scrubLocalPaths, sheetLayout, sheetPlan, tileLabel,
} from '../tools/review-llm-export.mjs';

const tileTall = (tileWidth, w, h) => 2 * (Math.round((tileWidth * h) / w) + 14);

test('LLM export: arguments, crop and defaults', () => {
  const args = parseArgs(['--run', '.smoke/a', '--out', '.smoke/b', '--crop', '320,130,768,450', '--columns', '4']);
  assert.deepEqual(args.crop, { x: 320, y: 130, w: 768, h: 450 });
  assert.equal(args.columns, 4);
  assert.equal(args.stride, 4);
  assert.equal(args.withAudio, false, 'the private review audio stays out unless asked for');
  assert.equal(args.zip, true);
  assert.throws(() => parseArgs(['--run', 'a']), /required/);
  assert.throws(() => parseArgs(['--run', 'a', '--out', 'b', '--crop', '1,2,3']), /X,Y,W,H/);
  assert.throws(() => parseArgs(['--run', 'a', '--out', 'b', '--stride', '0']), /stride/);
  assert.throws(() => parseArgs(['--run', 'a', '--out', 'b', '--bogus', '1']), /unknown/);
});

test('LLM export: every sampled frame lands on exactly one sheet, in order', () => {
  const sheets = sheetPlan(240, 4, 24);
  assert.deepEqual(sheets.map(s => s.length), [24, 24, 12]);
  assert.deepEqual(sheets.flat(), Array.from({ length: 60 }, (_, i) => i * 4));
});

test('LLM export: sheets stay within the model image edge on both sides', () => {
  const shapes = [[6, 1280, 720], [4, 768, 450], [1, 1280, 720], [2, 1280, 720], [12, 1280, 720], [1, 800, 560], [3, 80, 120], [1, 200, 1500]];
  for (const [columns, w, h] of shapes) {
    const { tileWidth, pairRows } = pairRowsPerSheet(columns, w, h);
    assert.ok(tileWidth >= 1 && pairRows >= 1);
    assert.ok(columns * tileWidth <= 1536, `${columns}x ${w}x${h}: width ${columns * tileWidth}`);
    assert.ok(pairRows * tileTall(tileWidth, w, h) <= 1536, `${columns}x ${w}x${h}: height ${pairRows * tileTall(tileWidth, w, h)}`);
  }
  assert.deepEqual(pairRowsPerSheet(6, 1280, 720), { tileWidth: 256, pairRows: 4 }, 'the default layout is unchanged');
});

test('LLM export: a crop is resolved once against the frame', () => {
  assert.deepEqual(resolveCrop(null, 1280, 720), { crop: null, clamped: false });
  assert.deepEqual(resolveCrop({ x: 300, y: 130, w: 800, h: 560 }, 1280, 720), { crop: { x: 300, y: 130, w: 800, h: 560 }, clamped: false });
  // Past the edge: shrunk to what is really cut, and the sheet is planned for
  // that size, so it stays within the edge (the old code planned 768x450).
  const { crop, clamped } = resolveCrop({ x: 1200, y: 600, w: 768, h: 450 }, 1280, 720);
  assert.equal(clamped, true);
  assert.deepEqual(crop, { x: 1200, y: 600, w: 80, h: 120 });
  const { tileWidth, pairRows } = pairRowsPerSheet(6, crop.w, crop.h);
  assert.ok(pairRows * tileTall(tileWidth, crop.w, crop.h) <= 1536);
  assert.throws(() => resolveCrop({ x: 1280, y: 0, w: 10, h: 10 }, 1280, 720), /outside/);
  assert.throws(() => resolveCrop({ x: 0, y: 720, w: 10, h: 10 }, 1280, 720), /outside/);
  assert.throws(() => resolveCrop({ x: 0, y: 0, w: 10, h: 10 }, undefined, 720), /frame size/);
});

test('LLM export: each BEFORE row sits directly above its AFTER row, column-aligned, short rows padded', () => {
  const picks = [0, 4, 8, 12, 16, 20, 24, 28];
  const columns = 6;
  const tiles = sheetLayout(picks, columns);
  assert.equal(tiles.length, 2 * 2 * columns, 'two pair rows of B then A, every row full width');
  for (let r = 0; r < tiles.length; r += 2 * columns) {
    const b = tiles.slice(r, r + columns), a = tiles.slice(r + columns, r + 2 * columns);
    assert.ok(b.every(t => t.side === 'B'), 'BEFORE row first');
    assert.ok(a.every(t => t.side === 'A'), 'AFTER row second');
    assert.deepEqual(a.map(t => t.frame), b.map(t => t.frame), 'same frame index in each column');
  }
  const real = tiles.filter(t => t.frame !== null);
  assert.deepEqual(real.filter(t => t.side === 'A').map(t => t.frame), picks, 'every pick once per side, in order');
  assert.deepEqual(tiles.slice(-columns).map(t => t.frame), [24, 28, null, null, null, null], 'padding is blank, not a repeated frame');
});

test('LLM export: the manifest carries no local path and no audio path', () => {
  const report = {
    status: 'pass', scope: 'production', audioSha256: 'ab12',
    controls: {
      source: 'V:\\Development\\touring-trio-ridge', audio: 'C:/Users/someone/AppData/Local/Temp/audio/anthem.wav',
      browser: 'C:/Program Files/Google/Chrome/Application/chrome.exe', before: 'V:/Development/touring-trio-base',
      out: '.smoke/run', times: [24000], width: 1280, height: 720, grid: 'classicPlus', seed: 315, beforeTouring: true,
    },
    runs: [{
      mode: 'target', source: 'V:\\Development\\touring-trio-ridge', sourceDigest: 'd1', status: 'pass',
      errors: ['Uncaught TypeError at file:///V:/Development/touring-trio-ridge/src/main.js:10:3', 'GET http://127.0.0.1:8080/src/x.js 404'],
      problems: ['frame C:\\Users\\someone\\shot.png differs', 'see /home/someone/trio/log.txt'], seekChecks: [],
    }],
  };
  const stills = [{ file: 'still-24000.png', timeMs: 24000, before: null, after: { state: { worldId: 'custom' }, actors: { midio: true }, sha256: 'ff' } }];
  const clips = [{ startMs: 56000, sheets: [{ file: 'clip-56000-sheet-01.png', tiles: [] }], video: 'clip-56000-before-over-after.mp4' }];
  const manifest = buildManifest({ report, runDir: 'V:/Development/touring-trio-ridge/.smoke/run', stills, clips, audioIncluded: false });
  const json = JSON.stringify(manifest);
  assert.doesNotMatch(json, /(?<!\w)[A-Za-z]:[\\/]/, 'no drive-letter path');
  assert.doesNotMatch(json, /\\\\|file:\/\//, 'no UNC or file URL');
  assert.doesNotMatch(json, /\/home\/|Users|AppData|anthem\.wav|chrome\.exe/i, 'no user, temp, audio or browser path');
  assert.equal(manifest.controls.audio, undefined);
  assert.equal(manifest.audioIncluded, false);
  assert.equal(manifest.from, 'run');
  assert.equal(manifest.runs[0].source, 'touring-trio-ridge');
  assert.match(manifest.runs[0].errors[0], /<local>\/main\.js:10:3$/, 'an error keeps the file name, not its path');
  assert.equal(manifest.runs[0].errors[1], 'GET http://127.0.0.1:8080/src/x.js 404', 'URLs are not paths');
  assert.equal(manifest.stills[0].file, 'still-24000.png', 'bundle-relative names are kept');
  assert.deepEqual(scrubLocalPaths({ a: ['clip/target-56000/0000.png', '1/2 beat'] }), { a: ['clip/target-56000/0000.png', '1/2 beat'] });
});

test('LLM export: tile labels use only the sheet font glyphs', () => {
  const label = tileLabel('B', 56133.333, 4);
  assert.equal(label, 'B 56.133S #4');
  assert.match(label, /^[ A-Z0-9.,:\-_/=+()%#?]+$/);
});
