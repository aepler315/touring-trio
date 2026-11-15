import test from 'node:test';
import assert from 'node:assert/strict';
import { BiomeManager } from '../src/world/BiomeManager.js';
import { Simulation } from '../src/sim/Simulation.js';
import { Conductor } from '../src/core/Conductor.js';
import { ParamBus } from '../src/core/ParamBus.js';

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
