import test from 'node:test';
import assert from 'node:assert/strict';
import { BiomeManager } from '../src/world/BiomeManager.js';
import { SpaceRidge } from '../src/world/SpaceRidge.js';

function canvasRecorder() {
  const calls = [];
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({ calls, globalAlpha: 1,
    createLinearGradient: () => gradient, createRadialGradient: () => gradient,
  }, { get(target, key) {
    if (key in target) return target[key];
    return (...args) => calls.push([key, ...args]);
  } });
  return ctx;
}

function painter() {
  return Object.assign(Object.create(BiomeManager.prototype), {
    touringTrio: true, world: { kind: 'alpine' },
    tSec: 20, durationMs: 96000, songSeed: 315,
    groundY: 660, w: 1280, h: 720,
    _eqSmoothed: new Float32Array(7).fill(.45),
    _massifEqSmoothed: new Float32Array(7).fill(.45),
    _massifShapeScale: 1, budget: .8, openingGain: 1,
    _rotated: c => c, lerpCache: { get: a => a },
  });
}

const profile = { silhouette: '#446677', sky: ['#203040', '#405060', '#607080'],
  celestial: { haloColor: '#cceeff' } };
const stage = { width: 1280, height: 720 };

test('the touring waterline stays fixed as song time advances', () => {
  const manager = painter();
  for (const time of [0, 20, 90]) {
    manager.tSec = time;
    assert.equal(manager._oceanLifeRowY(stage, 1), stage.height * .56);
  }
});

test('procedural depth layers end at the waterline with distinct descending crests', () => {
  const manager = painter();
  const strip = { height: 400, ridge: { ridgeYs: new Float32Array([300, 140, 240]), step: 4 } };
  const heights = ['L2', 'L3', 'L4', 'L5'].map(key => manager._rangeDh(stage, strip, key, 1, false));
  assert.equal(manager._zoomedGroundY(stage) + 40, stage.height * .56,
    'painted ranges stand on the far shore rather than the actor stage');
  for (let i = 1; i < heights.length; i++) assert.ok(heights[i - 1] > heights[i] * 1.2,
    'each depth leaves a clear skyline above the next');
  assert.ok(heights[3] * .65 < stage.height * .12, 'near foothills leave open foreground water');
});

test('touring alpine draws its luminous contour and geological spectrum massif', () => {
  const manager = painter();
  const ridge = canvasRecorder(), massif = canvasRecorder();
  manager._drawHorizonEQ(ridge, stage, 0, profile, profile, 0);
  manager._drawSpectrumMassif(massif, stage, 0, profile, profile, 0);
  assert.ok(ridge.calls.some(([op]) => op === 'stroke'), 'the musical horizon must paint');
  assert.ok(massif.calls.some(([op]) => op === 'fill'), 'the slow massif must paint');
  manager.touringTrio = false;
  const geographic = canvasRecorder();
  manager._drawSpectrumMassif(geographic, stage, 0, profile, profile, 0);
  assert.equal(geographic.calls.length, 0, 'geographic mode keeps its present art policy');
});

test('touring ground retains soil strata, roots and ore at the deepest quality', () => {
  const manager = painter();
  const dressing = [];
  Object.assign(manager, {
    _perf: { level: 6, phenomenaFull: false }, _strata: [],
    _terrainTopPath: () => ({}),
    _drawRoots: () => dressing.push('roots'),
    _drawOreFlecks: () => dressing.push('ore'),
  });
  manager._drawGroundInterior(canvasRecorder(), stage, {},
    [{ x: 0, y: 650, width: 1280 }], '#446677', 1000);
  assert.deepEqual(dressing, ['roots', 'ore']);
});

test('touring strips never adopt a geographic profile even if an async source arrives', () => {
  const manager = painter();
  manager.terrainProfiles = { L2: { heights: [1, 2, 3] } };
  manager.songTerrain = { byBiome: new Map([['TEST', { profiles: manager.terrainProfiles }]]) };
  assert.equal(manager._terrainFor('TEST'), null);
});

test('touring leaves legacy weaver idle while its dedicated sky keeps the constellation art', () => {
  const manager = painter();
  manager.rangeNarrative = { spaceAuthority: 0 };
  manager._rangeSky = { showWeaver: false };
  manager._perf = { phenomenaFull: false, constellationsEnabled: false };
  assert.equal(manager.optionalEffectsActive().weaver, false);
});

test('crystalline SpaceRidge restores its orbital nodes and tumbling polyhedron', () => {
  const ridge = new SpaceRidge(315);
  ridge.update(20000, 1 / 60, new Array(7).fill(.45));
  const ctx = canvasRecorder();
  assert.equal(typeof ridge.drawCrystalline, 'function');
  ridge.drawCrystalline(ctx, stage, '#bbddff', 20);
  assert.ok(ctx.calls.filter(([op]) => op === 'arc').length >= 60, 'thirty layered star stations');
  assert.ok(ctx.calls.filter(([op]) => op === 'stroke').length >= 30, 'ridge and polyhedron strokes');
});

test('Midasus atlas renders permanent sky art even while she is back on stage', () => {
  const manager = painter();
  const ctx = canvasRecorder();
  assert.equal(typeof manager.drawDeepSky, 'function');
  manager.drawDeepSky(ctx, { depth: 0, atlasPulse: 0,
    atlas: [{ hue: 210, stars: [{ x: 100, y: 80, phase: 0 }, { x: 110, y: 85, phase: 1 }] }],
    novae: [], constellations: [], afterglows: [] }, stage);
  assert.equal(ctx.calls.filter(([op]) => op === 'arc').length, 2);
});
