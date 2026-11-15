import test from 'node:test';
import assert from 'node:assert/strict';
import { createTouringRange, loadTouringRange, rangePanAt, rangeGeometry, drawTouringRange } from '../src/world/TouringRangeBackdrop.js';
import { BiomeManager } from '../src/world/BiomeManager.js';
import { Simulation } from '../src/sim/Simulation.js';
import { Conductor } from '../src/core/Conductor.js';
import { ParamBus } from '../src/core/ParamBus.js';
import { prepareTouringTerrain } from '../src/world/TouringScene.js';
import { evenExportSize } from '../src/render/BulkExport.js';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const raw = { version: 1, meta: { source: 'test scan', sourceChecksum: 'a'.repeat(64) },
  layers: { L2: { spacingM: 30, angleMin: 0, angleMax: 1, angles: [0, .25, 1, .5, 0] } } };

test('the selected backdrop is the real Teton scan with retained provenance', async () => {
  const range = await loadTouringRange();
  assert.equal(range.id, 'tetons'); assert.equal(range.name, 'Teton Range');
  assert.equal(range.units.length, 1455); assert.equal(range.lengthM, 43620);
  assert.equal(range.sourceChecksum, '410a076df6025bb165b14afa7983e962ddf46e681b82162041f01ec1bc83443c');
  assert.equal(range.units.byteLength, 5820);
});

test('finite pan advances steadily by heard time, clamps endpoints, and seeks exactly', () => {
  const range = createTouringRange(raw);
  const start = rangePanAt(range, 0, 100000), mid = rangePanAt(range, 50000, 100000);
  const end = rangePanAt(range, 100000, 100000);
  assert.equal(start.start, 0); assert.equal(mid.start, end.start / 2);
  assert.equal(end.end, range.units.length - 1);
  assert.deepEqual(rangePanAt(range, 999999, 100000), end);
  assert.deepEqual(rangePanAt(range, -100, 100000), start);
  assert.deepEqual(rangePanAt(range, NaN, 100000), start);
  rangePanAt(range, 80000, 100000);
  assert.deepEqual(rangePanAt(range, 50000, 100000), mid);
});

test('global relief is independent of viewport and frame order, with bounded geometry', () => {
  const range = createTouringRange(raw);
  const a = rangeGeometry(range, 0, 100000, { width: 1408, height: 848 });
  const b = rangeGeometry(range, 75000, 100000, { width: 1408, height: 848 });
  assert.equal(a.reliefPx, b.reliefPx); assert.equal(a.bottomY, b.bottomY);
  assert.ok(a.pts.length <= 513); assert.ok(b.pts.length <= 513);
  assert.deepEqual(rangeGeometry(range, 0, 100000, { width: 1408, height: 848 }).pts, a.pts);
  const resized = rangeGeometry(range, 0, 100000, { width: 2816, height: 1696 });
  assert.equal(resized.reliefPx, a.reliefPx * 2);
  assert.deepEqual(resized.pan, a.pan);
});

test('headlands break the straight far shore and branching spurs project toward the water', async () => {
  const range = await loadTouringRange();
  const view = { width: 1408, height: 848 };
  for (const time of [0, 64000, 340000, 500000]) {
    const geom = rangeGeometry(range, time, 514000, view);
    const ys = geom.shoreline.map(p => p.y);
    assert.ok(Math.max(...ys) - Math.min(...ys) > view.height * .025, 'visible coves and headlands');
    assert.ok(Math.min(...ys) >= geom.bottomY, 'land never uncovers a gap above the water axis');
    assert.ok(Math.max(...ys) < view.height * .65, 'open water stays behind the performers');
    assert.ok(geom.spurs.length >= 3 && geom.spurs.length <= 20);
    assert.ok(geom.spurs.some(s => s.branches.length >= 2), 'lateral branches, not a repeated triangular face');
    for (const s of geom.spurs) {
      assert.ok(s.points.length >= 7);
      assert.ok(s.points.at(-1).y > s.points[0].y, 'ridge descends toward camera');
      assert.ok(s.points.some(p => Math.abs(p.x - s.points[0].x) > 4), 'winding divides');
    }
  }
});

test('interpretive spurs remain anchored to the real source through pan, seek and resize', async () => {
  const range = await loadTouringRange(), view = { width: 1408, height: 848 };
  const a = rangeGeometry(range, 64000, 514000, view);
  const b = rangeGeometry(range, 65000, 514000, view);
  const sa = a.spurs.find(s => b.spurs.some(other => other.station === s.station));
  assert.ok(sa);
  const sb = b.spurs.find(s => s.station === sa.station);
  assert.equal(sa.points[0].y, sb.points[0].y);
  const travel = (b.pan.start - a.pan.start) / a.pan.span * view.width;
  for (let i = 0; i < sa.points.length; i++) {
    assert.ok(Math.abs(sa.points[i].x - sb.points[i].x - travel) < 1e-8);
    assert.equal(sa.points[i].y, sb.points[i].y);
  }
  assert.deepEqual(rangeGeometry(range, 64000, 514000, view).spurs, a.spurs);
  const resized = rangeGeometry(range, 64000, 514000, { width: 2816, height: 1696 });
  const sr = resized.spurs.find(s => s.station === sa.station);
  assert.equal(sr.points[0].x, sa.points[0].x * 2);
  assert.equal(sr.points.at(-1).y, sa.points.at(-1).y * 2);
});

test('real backdrop bypasses procedural strip preparation and keeps the trio physical scene', async () => {
  const range = await loadTouringRange();
  const conductor = new Conductor(); conductor.load({ timeline: [], durationMs: 60000, bpm: 120, barGrid: [] });
  const sim = new Simulation(conductor, new ParamBus(), { touringScene: true, touringBackdrop: range });
  try {
    assert.equal(sim.biomes.touringBackdrop, range);
    assert.ok(sim.trio); assert.equal(sim.stageAnchor.groundY, 720 * .84);
    sim.biomes.stripsFor = () => assert.fail('real background needs no procedural strip bitmap');
    sim.biomes.preparePlaybackStrips(); sim.biomes.pumpStripPrewarm();
    assert.equal(sim.biomes.strips.entries.size, 0);
    sim.startAt(30000);
    assert.equal(sim.biomes.touringBackdrop, range, 'seeking does not replace the source');
  } finally { sim.dispose(); }
});

test('the geographic comparison ignores a touring-only backdrop', () => {
  const manager = Object.create(BiomeManager.prototype);
  manager.touringTrio = false; manager.touringBackdrop = createTouringRange(raw);
  manager._visibleStripNames = () => [];
  manager._blend = () => null; manager.tSec = 0; manager.sections = [];
  manager.preparePlaybackStrips();
});

test('a prepared skyline passes the actual production export readiness guard', async () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const start = main.indexOf('function beginBulkExport('), end = main.indexOf('\n}\n', start) + 3;
  const terrain = await prepareTouringTerrain(() => assert.fail('no terrain GPU loader'));
  let adopted;
  const context = vm.createContext({ continuousPlayback: { cancel() {} }, evenExportSize,
    lastTimelineData: { terrain }, lastAudioBuffer: null, cameraStudioSettings: {}, cameraRun: null,
    currentCameraTourMode: () => 'off', normalizeCameraStudioSettings: v => v, effectivePresentation: () => ({}),
    perfGovernor: null, perfStartLevel: 0, lastFitDiagnostic: null, lastSongSeed: null,
    startTimeline(data, extra) { adopted = { data, extra }; }, bulkExportArmed: true,
    sim: { songSeed: 315, worldId: 'alpine' }, canvas: { width: 1280, height: 720 },
    conductor: { durationMs: 60000 }, activeCameraSchedule: null });
  vm.runInContext(main.slice(start, end), context);
  const result = context.beginBulkExport({ width: 1280, height: 720 });
  assert.equal(result.durationMs, 60000); assert.equal(adopted.data.terrain, terrain);
  assert.equal(adopted.extra.exportMode, true);
  context.lastTimelineData = { terrain: { touringBackdrop: terrain.touringBackdrop } };
  assert.throws(() => context.beginBulkExport({ width: 1280, height: 720 }), /Still loading/);
});

test('malformed or denied source data leaves a usable procedural fallback', async () => {
  for (const angles of [[], [0, NaN], [0, Infinity], Array(17000).fill(0)]) {
    assert.throws(() => createTouringRange({ ...raw, layers: { L2: { ...raw.layers.L2, angles } } }));
  }
  assert.equal(await loadTouringRange(async () => { throw Error('denied'); }), null);
  assert.equal(await loadTouringRange(async () => ({ default: {} })), null);
});

test('the pixel painter never touches bodies, support, camera or image buffers', () => {
  const calls = []; const ctx = new Proxy({ globalAlpha: 1,
    createLinearGradient: () => ({ addColorStop() {} }) },
    { get: (o, k) => k in o ? o[k] : (...args) => calls.push([k, ...args]) });
  const drawn = drawTouringRange(ctx, { width: 1408, height: 848 }, createTouringRange(raw),
    { timeMs: 40000, durationMs: 100000, airColor: '#718c9c', quality: 6 });
  assert.equal(drawn.id, 'tetons');
  assert.ok(calls.some(c => c[0] === 'fill'));
  assert.ok(calls.filter(c => c[0] === 'fill').length < 170);
  assert.ok(!calls.some(c => ['drawImage', 'getImageData', 'setTransform'].includes(c[0])));
});
