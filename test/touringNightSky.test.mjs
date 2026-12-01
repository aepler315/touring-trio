import test from 'node:test';
import assert from 'node:assert/strict';
import { BiomeManager } from '../src/world/BiomeManager.js';
import { Simulation } from '../src/sim/Simulation.js';
import { Conductor } from '../src/core/Conductor.js';
import { ParamBus } from '../src/core/ParamBus.js';
import { drawTouringScenery } from '../src/render/TouringScenery.js';
import { createTouringStarAtlas } from '../src/world/TouringStarAtlas.js';

test('Touring owns one dense catalogue without constructing duplicate legacy astronomy', () => {
  const conductor = new Conductor();
  conductor.load({ timeline: [], durationMs: 60000, bpm: 120, barGrid: [] });
  const sim = new Simulation(conductor, new ParamBus(), { touringScene: true });
  try {
    const m = sim.biomes;
    assert.equal(m.touringStars.stars.length, 3200);
    for (const key of ['stars', 'dustLanes', 'deepSky', 'planets']) assert.deepEqual(m[key], []);
    assert.equal(m.touringSkyMessages.figures.length, 3);
  } finally { sim.dispose(); }
});

test('Touring sky forwards heard time, night, opening and quality once to the output painters', () => {
  const manager = Object.create(BiomeManager.prototype), calls = [];
  Object.assign(manager, { touringTrio: true, world: { kind: 'alpine' }, tSec: 64,
    _danceWorldX: 14080, openingGain: .75, _perf: { level: 6 },
    touringStars: { draw(...args) { calls.push(['stars', ...args]); return { stars: 3200 }; } },
    touringSkyMessages: { draw(...args) { calls.push(['messages', ...args]); return { constellations: 3 }; } },
    _eqSmoothed: [.2, .3, .4, .5, .6, .7, .8],
    _blitStarBuckets() { assert.fail('legacy raster must not paint the same sky twice'); },
  });
  const ctx = {}, canvas = { width: 1408, height: 848 };
  manager._drawStarfield(ctx, canvas, {}, {}, 0, 1);
  assert.deepEqual(calls.map(c => c[0]), ['stars', 'messages']);
  for (const [, target, viewport, options] of calls) {
    assert.equal(target, ctx); assert.equal(viewport, canvas);
    assert.equal(options.timeMs, 64000); assert.equal(options.night, 1);
    assert.equal(options.opacity, .75);
  }
  assert.equal(calls[0][3].quality, 6);
  assert.equal(manager.touringStarDraw.stars, 3200);
  assert.equal(manager.touringMessageDraw.constellations, 3);
});

test('natural alpine sky retains the seeded atlas and messages without duplicate stars', () => {
  const manager = Object.create(BiomeManager.prototype), calls = [];
  Object.assign(manager, { touringTrio: true, tSec: 64, songSeed: 315, _perf: { level: 6 },
    lerpCache: { get: a => a },
    _drawStarfield(...args) { calls.push(args); },
  });
  const ctx = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    fillRect() { calls.push('sky'); },
  }, { get: (object, key) => key in object ? object[key] : () => {} });
  const canvas = { width: 1280, height: 720 }, profile = { sky: ['#245487', '#6094b8', '#bdccd3'] };
  manager._drawSky(ctx, canvas, profile, profile, 0, .6);
  assert.equal(calls.filter(c => c === 'sky').length, 1, 'no second sparse-star painter');
  const starCalls = calls.filter(Array.isArray);
  assert.equal(starCalls.length, 1);
  assert.equal(starCalls[0][5], .6);
  calls.length = 0;
  manager._drawSky(ctx, canvas, profile, profile, 0, .6, { astronomical: false });
  assert.equal(calls.filter(Array.isArray).length, 0);
});

test('the wireframe star field stays behind the scenery across the full stage', () => {
  const stage = { width: 1280, height: 720 };
  const manager = { touringStars: createTouringStarAtlas(315), durationMs: 60000 };
  const draw = (quality, worldX) => {
    const stars = [], order = [];
    const ctx = new Proxy({
      createLinearGradient: () => ({ addColorStop() {} }),
      arc(x, y, radius) { if (radius < 2) { stars.push([x, y]); order.push('star'); } },
      stroke() { order.push('scenery'); },
    }, { get: (object, key) => key in object ? object[key] : () => {} });
    manager.drawDeepSky = (_ctx, _voyage, _stage, { layer }) => order.push(layer);
    drawTouringScenery(ctx, stage, { biomes: manager, heardTimeMs: 15000, perf: { level: quality } }, worldX, stage);
    assert.ok(order.indexOf('atlas') > order.lastIndexOf('star'));
    assert.ok(order.indexOf('scenery') > order.indexOf('atlas'));
    assert.ok(order.indexOf('effects') > order.lastIndexOf('scenery'));
    return stars;
  };
  const full = draw(0, 0), reduced = draw(6, 0);
  for (const stars of [full, reduced]) {
    const coverage = new Uint16Array(16);
    for (const [x, y] of stars) coverage[Math.floor(4 * y / stage.height) * 4 + Math.floor(4 * x / stage.width)]++;
    assert.ok(coverage.every(count => count >= 8), `stars cover every stage tile: ${coverage}`);
  }
  assert.deepEqual(draw(0, 5000), full);
});
