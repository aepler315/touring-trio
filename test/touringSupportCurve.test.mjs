import test from 'node:test';
import assert from 'node:assert/strict';
import { TouringGroundField } from '../src/world/TouringGroundField.js';
import { GroundField } from '../src/world/GroundField.js';
import { Conductor } from '../src/core/Conductor.js';
import { ParamBus } from '../src/core/ParamBus.js';
import { Simulation } from '../src/sim/Simulation.js';
import { TrioPerformance } from '../src/sim/TrioPerformance.js';

function ground(Type = TouringGroundField) {
  const g = new Type(600, { durationMs: 0 });
  g.slices = [-90, 0, 90, 180].map((worldXStart, i) => ({ worldXStart, offset: [-10, -30, 0, 20][i] }));
  return g;
}

test('Touring contacts cross former slice boundaries continuously without changing legacy bars', () => {
  const g = ground(), legacy = ground(GroundField);
  assert.equal(g.heightAt(90), 585);
  assert.ok(Math.abs(g.heightAt(90 + 1e-5) - g.heightAt(90 - 1e-5)) < 1e-4);
  assert.equal(legacy.heightAt(90 - 1e-5), 570);
  assert.equal(legacy.heightAt(90 + 1e-5), 600);
  assert.equal(g.heightAt(45), 570);
  assert.equal(g.heightAt(135), 600);
});

test('exact support knots reconstruct every physical contact with no render-only slope', () => {
  const g = ground(), points = g.supportPoints(-130, 280);
  assert.equal(points[0].x, -130); assert.equal(points.at(-1).x, 280);
  assert.ok(points.length <= g.slices.length + 2);
  for (let x = -130; x < 280; x += .37) {
    const i = points.findIndex((p, index) => index < points.length - 1 && p.x <= x && points[index + 1].x > x);
    const a = points[i], b = points[i + 1], u = (x - a.x) / (b.x - a.x);
    assert.ok(Math.abs(a.y + (b.y - a.y) * u - g.heightAt(x)) < 1e-9);
  }
});

test('support clamps to available samples and remains bounded without overshooting live slice offsets', () => {
  const g = ground();
  assert.equal(g.heightAt(-10000), 590); assert.equal(g.heightAt(10000), 620);
  for (let x = -500; x < 500; x += .3) assert.ok(g.heightAt(x) >= 570 && g.heightAt(x) <= 620);
  g.slices = [];
  assert.equal(g.heightAt(100), 600);
  assert.deepEqual(g.supportPoints(0, 120), [{ x: 0, y: 600 }, { x: 120, y: 600 }]);
});

test('the current live slice springs drive the same continuous support without cached stale geometry', () => {
  const g = ground();
  assert.equal(g.heightAt(90), 585);
  g.slices[1].offset = -10;
  assert.equal(g.heightAt(90), 595);
  assert.deepEqual(g.supportPoints(80, 100), [{ x: 80, y: g.heightAt(80) }, { x: 100, y: g.heightAt(100) }]);
});

test('only Touring adopts continuous support, including standalone performer replay', () => {
  const conductor = new Conductor(); conductor.load({ timeline: [], durationMs: 10000, bpm: 120, barGrid: [] });
  for (const enabled of [true, false]) {
    const sim = new Simulation(conductor, new ParamBus(), { touringScene: enabled });
    try {
      assert.equal(sim.groundField instanceof TouringGroundField, enabled);
      if (enabled) assert.equal(sim.trio.ground, sim.groundField);
    } finally { sim.dispose(); }
  }
  const trio = new TrioPerformance({ timeline: [], durationMs: 10000, seed: 315, paramBus: new ParamBus() });
  try { assert.ok(trio.ground instanceof TouringGroundField); } finally { trio.dispose(); }
});
