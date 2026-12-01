import test from 'node:test';
import assert from 'node:assert/strict';
import { Conductor } from '../src/core/Conductor.js';
import { ParamBus } from '../src/core/ParamBus.js';
import { Simulation } from '../src/sim/Simulation.js';
import { synthesizeEnergyCurves } from '../src/core/EnergyCurvesSynth.js';
import { groundPresentationOffsetY, applyFixedGroundTransform } from '../src/render/Renderer.js';

const durationMs = 30000;
function scene({ quiet = false, touringScene = true, outputLatencyMs = null } = {}) {
  const timeline = quiet ? [] : Array.from({ length: 60 }, (_, i) => [
    { tMs: i * 500, durMs: 80, pitch: 36, vel: .85, role: 'RHYTHM', kick: true },
    { tMs: i * 500 + 50, durMs: 180, pitch: 40 + i % 5, vel: .8, role: 'BASS', lane: 'BROSHI' },
    { tMs: i * 500 + 150, durMs: 250, pitch: 60 + i % 12, vel: .75, role: 'MELODY', lane: 'MIDASUS' },
  ]).flat();
  const conductor = new Conductor();
  conductor.load({ timeline, durationMs, bpm: 120, barGrid: [] });
  const sim = new Simulation(conductor, new ParamBus(), { touringScene, songSeed: 315,
    energyCurves: synthesizeEnergyCurves(timeline, durationMs), outputLatencyMs });
  sim.biomes.pumpStripPrewarm = () => {};
  return sim;
}

test('touring landscape builds the original musical performers on its shared procedural ground', () => {
  const sim = scene();
  try {
    assert.ok(sim.trio, 'the touring scene owns the three maintained performers');
    assert.equal(sim.trio.ground, sim.groundField);
    assert.equal(sim.biomes.terrainProfiles, null);
    assert.equal(sim.biomes.songTerrain, null);
    assert.equal(sim.biomes.touringTrio, true);
    assert.equal(sim.stageAnchor.groundY, 720 * .84);
    let jump = 0, hop = 0, flight = 0;
    const start = { ...sim.trio.midasus.p };
    for (let t = 0; t <= 3000; t += 50) {
      sim.step(50, t);
      jump = Math.max(jump, sim.trio.midio.y);
      hop = Math.max(hop, sim.trio.broshi.hopY);
      flight = Math.max(flight, Math.hypot(sim.trio.midasus.p.x - start.x, sim.trio.midasus.p.y - start.y));
      const pose = sim.lerpState(1);
      assert.equal(pose.midioDrawX, sim.trio.midio.screenX);
      assert.equal(pose.originX, sim.trio.originX);
      assert.equal(sim.worldX, sim.trio.worldX);
      assert.equal(sim.biomes.skyVoyage, sim.trio.midasus.voyage);
      for (const [x, ground] of [[sim.trio.midio.screenX, sim.trio.midio.groundY],
        [sim.trio.broshi.renderX, sim.trio.broshi.groundY]]) {
        assert.ok(Math.abs(ground - sim.trio.groundAt(x)) < 2);
      }
    }
    assert.ok(jump > 30 && hop > 5 && flight > 20, JSON.stringify({ jump, hop, flight }));
  } finally { sim.dispose(); }
  assert.equal(sim.trio.disposed, true);
  assert.equal(sim.trio.conductor.aheadRegs.length, 0);
});

test('quiet touring performers remain finite and seeking reconstructs heard-time choreography', () => {
  const sim = scene({ quiet: true, outputLatencyMs: () => 200 });
  try {
    assert.ok(sim.trio);
    sim.step(50, 5200);
    assert.equal(sim.trio.clockMs, 5000);
    assert.equal(sim.trio.jump.airborne, false);
    sim.trio.seek(15000);
    const first = { ...sim.trio.pose(), broshi: sim.trio.broshi.renderX, midasus: { ...sim.trio.midasus.p } };
    sim.trio.seek(23000); sim.trio.seek(2000); sim.trio.seek(15000);
    assert.deepEqual({ ...sim.trio.pose(), broshi: sim.trio.broshi.renderX, midasus: { ...sim.trio.midasus.p } }, first);
    assert.ok(Object.values(first).filter(v => typeof v === 'number').every(Number.isFinite));
  } finally { sim.dispose(); }
});

test('the original landscape can still run without a cast', () => {
  const sim = scene({ touringScene: false });
  try { assert.equal(sim.trio, null); }
  finally { sim.dispose(); }
});

test('the restored cast renderer paints the three musical meshes', async () => {
  const module = await import('../src/render/TrioCastRenderer.js').catch(() => null);
  assert.ok(module, 'the actor renderer is available');
  const sim = scene();
  try {
    sim.step(50, 1000);
    let strokes = 0;
    const gradient = { addColorStop() {} };
    const context = new Proxy({ globalAlpha: 1, canvas: { width: 1280, height: 720 },
      stroke() { strokes++; }, createRadialGradient() { return gradient; }, createLinearGradient() { return gradient; } },
    { get: (target, key) => key in target ? target[key] : () => {} });
    const renderer = new module.TrioCastRenderer();
    renderer.draw(context, sim, 1);
    assert.ok(strokes > 20, 'the actual wire meshes and glow passes reach the drawing surface');
    assert.equal(renderer.drawCount, 1);
    assert.equal(renderer.lastDraw.midio, 1);
    assert.equal(renderer.lastDraw.broshi, 1);
    assert.equal(renderer.lastDraw.midasus, 1);
  } finally { sim.dispose(); }
});

test('the touring cast follows the song hue even during brightly colored moves', async () => {
  const { TrioCastRenderer } = await import('../src/render/TrioCastRenderer.js');
  const sim = scene();
  try {
    sim.step(50, 1000);
    const { broshi, midasus, performer } = sim.trio;
    broshi.hue = 225;
    broshi.rho = 0.7;
    broshi.tongue.len = 12;
    broshi._discWings = 0.8;
    broshi.spittle.spawn({ x: 4, y: 6 });
    broshi.drool.spawn({ y: 4 });
    broshi.slashes.add(broshi.renderX, broshi.groundY - 40, 0, 20, 300);
    midasus.hue = 165;
    midasus.slashes.push({ x: midasus.p.x, y: midasus.p.y, ang: 0, len: 20, age: 0, hue: 280 });
    midasus.particles.spawn({ x: midasus.p.x, y: midasus.p.y, size: 3, age: 0, life: .3, hue: 110 });
    performer.goldFlash = 1;
    const colors = [];
    const ctx = new Proxy({ globalAlpha: 1,
      createRadialGradient: () => ({ addColorStop(_offset, color) { colors.push(color); } }),
    }, {
      get: (target, key) => key in target ? target[key] : () => {},
      set(target, key, value) {
        if (typeof value === 'string' && (key === 'strokeStyle' || key === 'fillStyle')) colors.push(value);
        target[key] = value;
        return true;
      },
    });
    new TrioCastRenderer().draw(ctx, sim, 1, { worldX: sim.trio.worldX, hue: 0 });
    const hues = colors.map(color => /^hsla?\((-?\d+(?:\.\d+)?)/.exec(color)?.[1]).filter(h => h != null).map(Number);
    assert.ok(hues.length > 20, 'the body strokes and effects reach the canvas');
    assert.ok(hues.every(h => Math.abs(((h + 540) % 360) - 180) <= 18), `song hue should own the cast: ${[...new Set(hues)]}`);
    assert.equal(broshi.hue, 225, 'drawing cannot change tracked bass hue');
    assert.equal(midasus.hue, 165, 'drawing cannot change tracked note hue');
  } finally { sim.dispose(); }
});

test('touring ground and cast share the visible bottom support after overscan and output scaling', () => {
  for (const [scale, wantX, wantY] of [[1, 435.2, 604.8], [1.5, 652.8, 907.2]]) {
    let tx = 0, ty = 0;
    const ctx = { setTransform(_a, _b, _c, _d, e, f) { tx = e; ty = f; },
      translate(x, y) { tx += x * scale; ty += y * scale; }, rotate() {} };
    const offsetY = groundPresentationOffsetY(null, { touringTrio: true }, 720, 650);
    applyFixedGroundTransform(ctx, { sx: scale, sy: scale, width: 1280, height: 720,
      camera: { shakeX: 0, shakeY: 0, roll: 0 }, offsetY, offsetX: 64 });
    assert.ok(Math.abs(435.2 * scale + tx - wantX) < 1e-9);
    assert.ok(Math.abs(650 * scale + ty - wantY) < 1e-9);
  }
});

test('direct and backward seeks retain the voyages and completed atlas from continuous playback', async () => {
  const { TrioPerformance } = await import('../src/sim/TrioPerformance.js');
  const timeline = Array.from({ length: 1200 }, (_, i) => ({ tMs: i * 100, durMs: 100,
    role: 'MELODY', lane: 'MIDASUS', pitch: 36 + i % 61, vel: .9 }));
  const energyCurves = { globalEnergyNorm: () => 1, globalEnergy: () => 1,
    sample: () => 1, sampleAll: () => Array(7).fill(1) };
  const make = () => new TrioPerformance({ timeline, durationMs: 120000, seed: 315,
    paramBus: new ParamBus(), energyCurves });
  const live = make(), sought = make();
  const snapshot = tr => structuredClone({ phase: tr.midasus.voyage.phase,
    phaseStartMs: tr.midasus.voyage.phaseStartMs, atlas: tr.midasus.voyage.atlas,
    constellations: tr.midasus.voyage.constellations, voyageCount: tr.excursions._voyageCount });
  const expected = new Map();
  try {
    for (let tick = 0; tick <= 6000; tick++) {
      const timeMs = tick * 1000 / 120;
      live.update(timeMs);
      if (tick === 2400 || tick === 6000) expected.set(timeMs, snapshot(live));
    }
    assert.equal(expected.get(20000).phase, 'DEEP_SPACE');
    assert.ok(expected.get(50000).atlas.length > 0, 'completed sky writing persists after the voyage');
    for (const timeMs of [20000, 50000, 20000, 50000]) {
      sought.seek(timeMs);
      assert.deepEqual(snapshot(sought), expected.get(timeMs), `persistent performance at ${timeMs} ms`);
    }
  } finally { live.dispose(); sought.dispose(); }
});

test('Broshi keeps his tumbling body above the narrow stage support', () => {
  const sim = scene({ quiet: true });
  try {
    const broshi = sim.trio.broshi;
    broshi.groundY = 658.8; broshi.hopY = 0; broshi.renderX = 800;
    broshi.neckAngle = 0; broshi._discRoll = 0; broshi._discWings = 0;
    broshi.squashX = 1; broshi.squashY = 2; broshi._swell = 1;
    broshi._discScaleX = broshi._discScaleY = 1;
    broshi._nowMs = 0; broshi._melt = 0;
    for (const rotation of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
      broshi.bodyRoll = rotation;
      const vertices = [];
      const ctx = new Proxy({ globalAlpha: 1, moveTo(_x, y) { vertices.push(y); }, lineTo(_x, y) { vertices.push(y); },
        createRadialGradient: () => ({ addColorStop() {} }) },
      { get: (target, key) => key in target ? target[key] : () => {} });
      broshi.draw(ctx, sim.trio.pose());
      assert.ok(vertices.length > 20);
      assert.ok(Math.max(...vertices) <= 659, `rotating body remains above its ground at ${rotation}`);
    }
  } finally { sim.dispose(); }
});

test('seek replays the song section and drop schedule instead of the final live context', async () => {
  const { TrioPerformance } = await import('../src/sim/TrioPerformance.js');
  const timeline = Array.from({ length: 1200 }, (_, i) => ({ tMs: i * 100, durMs: 100,
    role: 'MELODY', lane: 'MIDASUS', pitch: 36 + i % 61, vel: .9 }));
  const energyCurves = { globalEnergyNorm: () => 1, globalEnergy: () => 1,
    sample: () => 1, sampleAll: () => Array(7).fill(1) };
  const make = () => new TrioPerformance({ timeline, durationMs: 120000, seed: 315,
    sections: [{ startMs: 0, kind: 'chorus', lyricText: 'FIRST' },
      { startMs: 30000, kind: 'chorus', lyricText: 'LATER' }],
    dropCues: [{ tMs: 30000, value: 1 }], paramBus: new ParamBus(), energyCurves });
  const live = make(), sought = make();
  const context = t => ({ hype: { dropAtMs: t < 30000 ? -Infinity : 30000 },
    chorusText: t < 30000 ? 'FIRST' : 'LATER' });
  const snapshot = tr => structuredClone({ phase: tr.midasus.voyage.phase,
    phaseStartMs: tr.midasus.voyage.phaseStartMs, atlas: tr.midasus.voyage.atlas });
  try {
    for (let timeMs = 0; timeMs <= 50000; timeMs += 50) live.update(timeMs, context(timeMs));
    sought.update(50000, context(50000));
    assert.ok(live.midasus.voyage.atlas.length > 0);
    assert.deepEqual(snapshot(sought), snapshot(live));
    sought.seek(20000); sought.seek(50000);
    assert.deepEqual(snapshot(sought), snapshot(live));
  } finally { live.dispose(); sought.dispose(); }
});
