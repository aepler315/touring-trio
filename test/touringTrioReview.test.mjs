import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { TOURING_RANGES } from '../src/world/TouringRangeCatalog.js';
import { REVIEW_TIMES_MS, parseReviewArgs, parseClip, MAX_CLIP_FRAMES, isTerrainPayload, reviewProblems, summarizeOperations } from '../tools/touring-trio-review.mjs';

test('the actual CLI starts through an aliased checkout path', async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'touring-review-cli-'));
  const alias = path.join(temporary, 'checkout');
  try {
    const checkout = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    await fs.symlink(checkout, alias, process.platform === 'win32' ? 'junction' : 'dir');
    const { stdout } = await promisify(execFile)(process.execPath, [path.join(alias, 'tools/touring-trio-review.mjs'), '--help'], { windowsHide: true });
    assert.match(stdout, /Usage: node tools\/touring-trio-review.mjs/);
  } finally {
    if (process.platform === 'win32') await fs.rmdir(alias);
    else await fs.unlink(alias);
    await fs.rmdir(temporary);
  }
});

test('review controls pin the same whole-song checkpoints and reject invalid workloads', () => {
  const args = parseReviewArgs(['--out', '.smoke/review', '--audio', 'song.wav']);
  assert.deepEqual(args.times, [8000, 64000, 180000, 340000, 500000]);
  assert.deepEqual(args.times, REVIEW_TIMES_MS);
  assert.equal(args.width, 1280);
  assert.equal(args.height, 720);
  assert.equal(args.quality, 0);
  assert.equal(parseReviewArgs(['--help']).help, true);
  assert.throws(() => parseReviewArgs([]), /--out/);
  assert.throws(() => parseReviewArgs(['--out', 'x', '--times', '8000,NaN']), /times/);
  assert.throws(() => parseReviewArgs(['--out', 'x', '--width', '801']), /even/);
  assert.throws(() => parseReviewArgs(['--out', 'x', '--wat']), /unknown/);
  const comparison = parseReviewArgs(['--out', 'x', '--before', 'source', '--before-touring']);
  assert.equal(comparison.beforeTouring, true, 'a ridge-only comparison must keep the before cast and camera');
});

test('DEM request evidence distinguishes generated geography from renderer code and metadata', () => {
  for (const name of ['/src/assets/range/v2/teton/manifest.json', '/src/assets/range/v2/teton/terrain.bin.gz',
    '/src/world/terrain/tetonsFrontData.js', '/src/world/terrain/ranges/tetons.js?fresh=1']) {
    assert.equal(isTerrainPayload(`http://localhost${name}`), true, name);
  }
  for (const name of ['/src/world/terrain/ranges/index.js', '/src/world/terrain/RangeLibrary.js',
    '/src/world/terrain/ranges/shapes.js', '/src/assets/range/v2/voxel/white-mountains-owens.v2.js',
    '/src/world/alpine/RangeScene.js', '/src/world/terrain/sceneCatalogData.js', '/src/assets/cast/midio.png']) {
    assert.equal(isTerrainPayload(`http://localhost${name}`), false, name);
  }
});

test('review fails absent actors, hidden terrain loading, a failed seek, blank frames and overcommit', () => {
  const good = { mode: 'target', terrainRequests: [], errors: [], frames: [{ timeMs: 8000, blank: false,
    actors: { midio: true, midasus: true, broshi: true }, terrainProfiles: 0, songTerrain: false,
    backdrop: { id: 'tetons', sourceChecksum: TOURING_RANGES.find(r => r.id === 'tetons').sourceChecksum, stripSets: 0 },
    residency: { liveBytes: 40, pendingBytes: 10, budgetBytes: 100, overcommits: 0 } }],
  seekChecks: [{ timeMs: 8000, equalPixels: true, equalState: true }] };
  assert.deepEqual(reviewProblems(good), []);
  const pixelRidge = structuredClone(good);
  pixelRidge.requireFullResolutionRidge = true;
  assert.ok(reviewProblems(pixelRidge).some(p => p.includes('Dancing Ridge')));
  pixelRidge.frames[0].dancingRidge = { resolution: 'output', extraCanvasBytes: 0 };
  assert.deepEqual(reviewProblems(pixelRidge), []);
  const bad = structuredClone(good);
  bad.terrainRequests.push('/src/assets/range/v2/teton/manifest.json');
  bad.frames[0].actors.broshi = false;
  bad.frames[0].midioBounds = { visible: false };
  bad.frames[0].blank = true;
  bad.frames[0].terrainProfiles = 2;
  bad.frames[0].residency.overcommits = 1;
  bad.seekChecks[0].equalPixels = false;
  const problems = reviewProblems(bad).join('\n');
  for (const expected of ['terrain payload', 'broshi', 'blank', 'terrain profiles', 'overcommit', 'seek', 'Midio is offscreen']) assert.match(problems, new RegExp(expected));
});

test('operation summary adds WebGL pass work without confusing it with presenter draws or FPS', () => {
  const summary = summarizeOperations({ by: { far: { draws: 2, triangles: 90, readbacks: 1 }, water: { draws: 3, triangles: 30, readbacks: 0 } },
    presenter: { draws: 1, textureUploads: 1 }, canvas2d: { ops: 44, getImageData: 2 }, waits: { read: { calls: 2, ms: 3 } } });
  assert.equal(summary.sceneDraws, 5);
  assert.equal(summary.triangles, 120);
  assert.equal(summary.glReadbacks, 1);
  assert.equal(summary.presenter.draws, 1);
  assert.equal(summary.canvas2d.ops, 44);
  assert.equal(Object.hasOwn(summary, 'fps'), false);
});


test('review accepts the selected pinned range and rejects stale identity or extra profile imports', () => {
  for (const source of TOURING_RANGES) {
    const frame = { timeMs: 64000, actors: { midio: true, broshi: true, midasus: true },
      backdrop: { id: source.id, sourceChecksum: source.sourceChecksum, stripSets: 0 } };
    const run = { mode: 'target', frames: [frame], skylineRequests: [`/src/world/terrain/ranges/${source.id}.js`] };
    assert.deepEqual(reviewProblems(run), []);
    frame.backdrop.sourceChecksum = 'wrong';
    assert.match(reviewProblems(run).join(' '), /unverified/);
    frame.backdrop.sourceChecksum = source.sourceChecksum;
    run.skylineRequests.push('/src/world/terrain/ranges/another.js');
    assert.match(reviewProblems(run).join(' '), /skyline payloads/);
  }
});

test('--clip parses START:DURMS:FPS into fixed-clock frame times, repeatably, and rejects bad specs', () => {
  const clip = parseClip('64000:8000:30');
  assert.equal(clip.frames, 240);
  assert.equal(clip.times[0], 64000);
  assert.equal(clip.times[30], 65000, 'frame i is start + i*1000/fps (a product, not a running sum)');
  assert.ok(clip.times.at(-1) < 72000);
  assert.equal(parseClip('1000:100:30').frames, 3, 'a partial last frame interval still gets its frame');
  const args = parseReviewArgs(['--out', 'x', '--clip', '64000:8000:30', '--clip', '180000:8000:30']);
  assert.deepEqual(args.clips.map(c => c.startMs), [64000, 180000], 'clips repeat rather than overwrite');
  assert.deepEqual(parseReviewArgs(['--out', 'x']).clips, []);
  for (const bad of ['64000:8000', '64000:8000:0', '64000:0:30', '-5:100:30', 'a:b:c', '0:8000:61', '0:8000:29.97', `0:${(MAX_CLIP_FRAMES + 1) * 1000}:1`]) {
    assert.throws(() => parseClip(bad), /clip/, bad);
  }
  assert.throws(() => parseReviewArgs(['--out', 'x', '--clip']), /missing value/);
  assert.throws(() => parseReviewArgs(['--out', 'x', '--clip', '0:100:30', '--clip', '0:200:30']), /distinct/);
});

test('review fails a clip whose frame differs from the cold-seek still or goes blank', () => {
  const run = { mode: 'before', frames: [{ timeMs: 8000 }], clips: [{ startMs: 64000, blankFrames: 0,
    coldSeek: { timeMs: 68000, equalPixels: true, equalTime: true } }] };
  assert.deepEqual(reviewProblems(run), []);
  run.clips[0].coldSeek.equalPixels = false;
  assert.match(reviewProblems(run).join(' '), /cold-seek still at 68000/);
  run.clips[0].coldSeek.equalPixels = true; run.clips[0].blankFrames = 2;
  assert.match(reviewProblems(run).join(' '), /2 blank clip frames/);
});
