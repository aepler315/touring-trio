import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { TOURING_RANGES } from '../src/world/TouringRangeCatalog.js';
import { REVIEW_TIMES_MS, parseReviewArgs, isTerrainPayload, reviewProblems, summarizeOperations } from '../tools/touring-trio-review.mjs';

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
  assert.equal(parseReviewArgs(['--out', 'x', '--valley-features']).valleyFeatures, true);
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

test('the valley review verifies two profiles, route alignment, sky ridge and both riders on deck', () => {
  const source = '/src/world/terrain/pendOreilleValley.js';
  const frame = { timeMs: 10000, actualTimeMs: 10000, actors: { midio: true, broshi: true, midasus: true },
    backdrop: { id: 'pend-oreille-valley', sourceChecksum: '3361ba02af8e1da99840660d83f06ce1529dcef079a18323a18e1f5ef3d742bd',
      samples: 120, farSamples: 120, routePositionM: 200, stripSets: 0 },
    dancingRidge: { placement: 'sky', resolution: 'output', extraCanvasBytes: 0 }, reflection: { drawn: true },
    valley: { routePositionM: 200, progress: .5, rise: 0, crossing: { name: 'A Creek', kind: 'raft', deckY: 640, x: 420, width: 102,
      riders: { midio: { x: 450, y: 640, lift: 0 }, broshi: { x: 390, y: 640, lift: 0 } } } } };
  const run = { mode: 'target', frames: [frame], skylineRequests: [source], requireFullResolutionRidge: true,
    valleyCheckpoints: [{ timeMs: 10000, kind: 'raft', phase: 'cross' }] };
  assert.deepEqual(reviewProblems(run), []);
  frame.backdrop.routePositionM += 2;
  frame.valley.crossing.riders.broshi.y += 5;
  frame.dancingRidge.placement = undefined;
  frame.reflection.drawn = false;
  assert.match(reviewProblems(run).join('\n'), /route position[\s\S]*sky ridge[\s\S]*reflection[\s\S]*unseated performer at the raft crossing/);
});
