import test from 'node:test';
import assert from 'node:assert/strict';
import { createTouringRange, loadTouringRange, rangePanAt, rangeGeometry, drawTouringRange, snowpackGeometry } from '../src/world/TouringRangeBackdrop.js';
import { TOURING_RANGES } from '../src/world/TouringRangeCatalog.js';
import { BiomeManager } from '../src/world/BiomeManager.js';
import { Simulation } from '../src/sim/Simulation.js';
import { Conductor } from '../src/core/Conductor.js';
import { ParamBus } from '../src/core/ParamBus.js';
import { prepareTouringTerrain } from '../src/world/TouringScene.js';
import { evenExportSize } from '../src/render/BulkExport.js';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { hexToRgb } from '../src/utils/color.js';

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

test('heard-time relief grows massive about fixed water, independent of frame order and size', () => {
  const range = createTouringRange(raw);
  const held = { ...range, route: { spanFrac: .8, fromFrac: .5, toFrac: .5 } };
  const a = rangeGeometry(held, 0, 100000, { width: 1408, height: 848 });
  const b = rangeGeometry(held, 75000, 100000, { width: 1408, height: 848 });
  assert.ok(b.reliefPx >= a.reliefPx * 1.9, 'at least nearly double the opening relief');
  assert.equal(a.bottomY, b.bottomY);
  assert.ok(b.pts.every((p, i) => p.y <= a.pts[i].y), 'same measured stations rise, not a new skyline');
  assert.ok(Math.min(...b.pts.map(p => p.y)) < 848 * .13, 'summits become massive behind the trio');
  assert.ok(a.pts.length <= 513); assert.ok(b.pts.length <= 513);
  assert.deepEqual(rangeGeometry(held, 0, 100000, { width: 1408, height: 848 }).pts, a.pts);
  const resized = rangeGeometry(held, 0, 100000, { width: 2816, height: 1696 });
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

test('spurs stay on the measured peaks while nearer feet travel faster through pan, seek and resize', async () => {
  const range = await loadTouringRange(), view = { width: 1408, height: 848 };
  const a = rangeGeometry(range, 64000, 514000, view);
  const b = rangeGeometry(range, 65000, 514000, view);
  const sa = a.spurs.find(s => b.spurs.some(other => other.station === s.station));
  assert.ok(sa);
  const sb = b.spurs.find(s => s.station === sa.station);
  assert.equal(sa.points[0].y, a.yAt(sa.station));
  assert.equal(sb.points[0].y, b.yAt(sb.station));
  const travel = (b.pan.start - a.pan.start) / a.pan.span * view.width;
  assert.ok(Math.abs(sa.points[0].x - sb.points[0].x - travel) < 1e-8, 'far anchor follows measured pan');
  assert.ok((sa.points.at(-1).x - sb.points.at(-1).x) / travel > 1.2, 'near tip has visible parallax');
  assert.equal(sa.points.at(-1).y, sb.points.at(-1).y, 'foot remains planted at the fixed water edge');
  assert.deepEqual(rangeGeometry(range, 64000, 514000, view).spurs, a.spurs);
  const resized = rangeGeometry(range, 64000, 514000, { width: 2816, height: 1696 });
  const sr = resized.spurs.find(s => s.station === sa.station);
  assert.equal(sr.points[0].x, sa.points[0].x * 2);
  assert.equal(sr.points.at(-1).y, sa.points.at(-1).y * 2);
});

test('growth clamps bad clocks and is smooth at its opening and fully grown handoff', async () => {
  const range = await loadTouringRange(), view = { width: 1408, height: 848 };
  const geom = t => rangeGeometry(range, t, 100000, view);
  assert.equal(geom(NaN).reliefPx, geom(0).reliefPx);
  assert.equal(geom(-1).reliefPx, geom(0).reliefPx);
  assert.equal(rangeGeometry(range, 100, 0, view).reliefPx, geom(0).reliefPx);
  assert.equal(geom(100001).reliefPx, geom(100000).reliefPx);
  assert.ok(geom(42000).reliefPx > geom(0).reliefPx);
  assert.equal(geom(42000).reliefPx, geom(100000).reliefPx);
  for (const t of [0, 41999, 42000, 99999]) assert.ok(Math.abs(geom(t + 1).reliefPx - geom(t).reliefPx) < .0001);
});

test('both traversal directions retain faster near motion, covered edges and finite bounded geometry', async () => {
  const base = await loadTouringRange(), view = { width: 1408, height: 848 };
  for (const [fromFrac, toFrac] of [[0, 1], [1, 0]]) {
    const range = { ...base, route: { spanFrac: .36, fromFrac, toFrac } };
    for (const t of [0, 20000, 50000, 80000, 99900]) {
      const a = rangeGeometry(range, t, 100000, view), b = rangeGeometry(range, t + 16, 100000, view);
      assert.equal(a.shoreline[0].x, 0); assert.equal(a.shoreline.at(-1).x, view.width);
      for (const layer of a.foothills) {
        assert.equal(layer[0].x, 0); assert.equal(layer.at(-1).x, view.width);
      }
      const s = a.spurs.find(s => b.spurs.some(p => p.station === s.station));
      assert.ok(s);
      const next = b.spurs.find(p => p.station === s.station);
      const far = next.points[0].x - s.points[0].x, near = next.points.at(-1).x - s.points.at(-1).x;
      assert.ok(near / far > 1.2 && near / far < 1.5);
      assert.ok(Math.sign(far) === Math.sign(fromFrac - toFrac));
      assert.ok(a.spurs.length <= 24);
      for (const p of [...a.pts, ...a.shoreline, ...a.foothills.flat(), ...a.spurs.flatMap(s => s.points.concat(...s.branches))]) {
        assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
      }
    }
  }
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
    conductor: { durationMs: 60000 }, activeCameraSchedule: null,
    identityProvisional: data => !!(data?.opening || data?.identityPending) });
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

test('snowpack is one continuous body per tone, never summit-to-floor facet shards', async () => {
  const range = await loadTouringRange();
  const viewport = { width: 1408, height: 848 };
  const options = { timeMs: 64000, durationMs: 520000, lightX: .8 };
  for (const quality of [0, 4, 6]) {
    const paths = []; let points = [];
    const ctx = new Proxy({ globalAlpha: 1,
      createLinearGradient: () => ({ addColorStop() {} }),
      beginPath() { points = []; },
      moveTo(x, y) { points.push([x, y]); },
      lineTo(x, y) { points.push([x, y]); },
      fill() { paths.push(points); },
    }, { get: (object, key) => key in object ? object[key] : () => {} });
    drawTouringRange(ctx, viewport, range, { ...options, quality });
    const geom = rangeGeometry(range, options.timeMs, options.durationMs, viewport);
    assert.ok(paths.some(p => p.length === geom.pts.length * 2), 'one crest-following snow body');
    assert.ok(!paths.some(p => p.length === 4 || p.length === 5), 'no per-station facet or snow wedge fills');
  }
});

test('snow covers the upper flanks heavily but leaves the forested feet dark', async () => {
  const range = await loadTouringRange();
  const viewport = { width: 1280, height: 720 };
  const geom = rangeGeometry(range, 240000, 520000, viewport);
  const line = snowpackGeometry(geom);
  const covered = line.filter(p => p.y - p.top > 2).length / line.length;
  assert.ok(covered > .6, `most of the crest carries snow (${covered.toFixed(2)})`);
  const deep = line.filter(p => p.y - p.top > geom.reliefPx * .2).length / line.length;
  assert.ok(deep > .3, 'substantial snow depth, not a rime line');
  assert.ok(line.every(p => p.y === p.top || p.y <= geom.bottomY - geom.reliefPx * .29), 'snow never reaches the feet');
  assert.deepEqual(snowpackGeometry(rangeGeometry(range, 240000, 520000, viewport)), line, 'seek-repeatable');
});

test('painted crest has no needles: flank slope is capped for every catalog range', async () => {
  for (const descriptor of TOURING_RANGES) {
    const range = createTouringRange((await descriptor.load()).default, descriptor);
    const r = range.relief, n = r.length;
    let worst = 0;
    for (let i = 1; i < n; i++) worst = Math.max(worst, Math.abs(r[i] - r[i - 1]));
    // Stage flank slope at full growth on a 16:9 stage with the narrowest pan.
    const stationPx = 1280 / ((n - 1) * .32), reliefPx = 720 * .46;
    assert.ok(worst * reliefPx / stationPx < 2.2, `${descriptor.id}: steepest flank ${worst * reliefPx / stationPx}`);
    assert.equal(Math.max(...r), 1); assert.equal(Math.min(...r), 0);
  }
});

test('snow precedes the musical ridge, no ghost divides are painted; reflection belongs to the completed scenery', async () => {
  const paths = [], transforms = [], stack = []; let points = [];
  const ctx = new Proxy({ globalAlpha: .7, globalCompositeOperation: 'screen',
    createLinearGradient: () => ({ addColorStop() {} }),
    save() { stack.push([this.globalAlpha, this.globalCompositeOperation]); },
    restore() { [this.globalAlpha, this.globalCompositeOperation] = stack.pop(); },
    translate(...args) { transforms.push(['translate', ...args]); },
    scale(...args) { transforms.push(['scale', ...args]); },
    beginPath() { points = []; },
    moveTo(x, y) { points.push([x, y]); },
    lineTo(x, y) { points.push([x, y]); },
    fill() { paths.push(points); },
  }, { get: (object, key) => key in object ? object[key] : () => {} });
  let ridgeAt = -1, ridgeCalls = 0;
  drawTouringRange(ctx, { width: 1280, height: 720 }, await loadTouringRange(),
    { timeMs: 64000, durationMs: 520000, quality: 0,
      drawDancingRidge() { ridgeAt = paths.length; ridgeCalls++; } });
  assert.equal(ridgeCalls, 1);
  assert.ok(paths.slice(0, ridgeAt).some(p => p.length > 100), 'snow is behind the musical ridge');
  assert.ok(!paths.some(p => p.length === 22), 'no translucent divide wedge is painted');
  assert.deepEqual(transforms, [], 'no partial mountain reflection before the completed-scenery reflection');
  assert.equal(ctx.globalAlpha, .7);
  assert.equal(ctx.globalCompositeOperation, 'screen');
  assert.equal(stack.length, 0);
});

test('adjacent noon light positions cannot flip whole-range material lighting', async () => {
  const range = await loadTouringRange();
  const colorsAt = lightX => {
    const colors = [];
    const ctx = new Proxy({ globalAlpha: 1,
      createLinearGradient: () => ({ addColorStop() {} }),
      fill() { colors.push(hexToRgb(this.fillStyle)); shaded.push([this.globalAlpha.toFixed(3), Math.round(points)]); },
      beginPath() { points = 0; }, moveTo(x, y) { points += x * 3 + y; }, lineTo(x, y) { points += x * 7 + y; },
    }, { get: (object, key) => key in object ? object[key] : () => {} });
    let points = 0; const shaded = [];
    drawTouringRange(ctx, { width: 1280, height: 720 }, range,
      { timeMs: 64000, durationMs: 520000, lightX });
    return lightX === .1 || lightX === .9 ? shaded : colors;
  };
  const left = colorsAt(.499999), right = colorsAt(.500001);
  assert.equal(left.length, right.length);
  left.forEach((color, i) => {
    for (const channel of ['r', 'g', 'b']) assert.ok(Math.abs(color[channel] - right[i][channel]) <= 1);
  });
  assert.notDeepEqual(colorsAt(.1), colorsAt(.9), 'lighting still follows the sun over the day');
});

test('snow shade falls on flanks facing away from the sun', async () => {
  const range = await loadTouringRange();
  const viewport = { width: 1280, height: 720 };
  const shadeTops = lightX => {
    const fills = []; let pts = [];
    const ctx = new Proxy({ globalAlpha: 1, createLinearGradient: () => ({ addColorStop() {} }),
      beginPath() { pts = []; }, moveTo(x, y) { pts.push([x, y, 'm']); }, lineTo(x, y) { pts.push([x, y, 'l']); },
      fill() { fills.push(pts); } }, { get: (o, k) => k in o ? o[k] : () => {} });
    drawTouringRange(ctx, viewport, range, { timeMs: 240000, durationMs: 520000, lightX });
    const geom = rangeGeometry(range, 240000, 520000, viewport);
    const crest = new Map(geom.pts.map(p => [p.x, p.y]));
    // The shade path is the compound path whose subpaths start on crest points.
    const shade = fills.find(f => f.filter(p => p[2] === 'm').length > 1 && crest.has(f[0][0]));
    let rise = 0;
    for (let i = 1; i < shade.length; i++) {
      if (shade[i][2] === 'l' && crest.get(shade[i][0]) === shade[i][1] && crest.get(shade[i - 1][0]) === shade[i - 1][1]
        && shade[i][0] > shade[i - 1][0]) rise += shade[i - 1][1] - shade[i][1];
    }
    return rise;
  };
  assert.ok(shadeTops(.85) > 0, 'sun on the right: shaded crests climb rightward (left-facing flanks)');
  assert.ok(shadeTops(.15) < 0, 'sun on the left: shaded crests fall rightward (right-facing flanks)');
});
