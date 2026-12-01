import test from 'node:test';
import assert from 'node:assert/strict';
import { touringDancingRidgeGeometry, touringDancingRidgeWireframe, drawTouringDancingRidge } from '../src/world/TouringDancingRidge.js';
import { OrbitalDebris } from '../src/sim/OrbitalDebris.js';
import { drawTouringScenery } from '../src/render/TouringScenery.js';

const viewport = { width: 1280, height: 720 };
const music = { timeMs: 42000, worldX: 9240, groove: .7, sustain: .55, kick: .8,
  bands: [.2, .7, .5, .1, .8, .3, .2] };

test('the dancing ridge is a tall bounded body beside the water, below the far skyline band', () => {
  const geom = touringDancingRidgeGeometry(viewport, music);
  assert.ok(geom.pts.length > 48 && geom.pts.length <= 161);
  for (const p of geom.pts) {
    assert.ok(Number.isFinite(p.y));
    assert.ok(p.y > viewport.height * .32 && p.y < viewport.height * .57);
    assert.ok(p.y < p.shoreY);
  }
  assert.ok(Math.max(...geom.pts.map(p => p.y)) - Math.min(...geom.pts.map(p => p.y)) > 60, 'real summits, not a flat band');
});

test('heard-time deformation is deterministic across seek order and scales with output size', () => {
  const first = touringDancingRidgeGeometry(viewport, music);
  touringDancingRidgeGeometry(viewport, { ...music, timeMs: 90000, worldX: 19800 });
  assert.deepEqual(touringDancingRidgeGeometry(viewport, music), first);
  const twice = touringDancingRidgeGeometry({ width: 2560, height: 1440 }, { ...music, worldX: music.worldX * 2 });
  assert.equal(twice.pts.length, first.pts.length);
  twice.pts.forEach((p, i) => {
    assert.ok(Math.abs(p.y - first.pts[i].y * 2) < 1e-9);
    assert.ok(Math.abs(p.x - first.pts[i].x * 2) < 1e-9);
  });
});

test('kick and groove deform the same local ridge while the shore remains fixed', () => {
  const shore = u => 720 * (.58 + .02 * Math.sin(u * 8));
  const calm = touringDancingRidgeGeometry(viewport, { ...music, kick: 0, groove: 0, sustain: 0, shorelineYAt: shore });
  const driven = touringDancingRidgeGeometry(viewport, { ...music, shorelineYAt: shore });
  assert.deepEqual(calm.pts.map(p => p.shoreY), driven.pts.map(p => p.shoreY));
  const displacements = calm.pts.map((p, i) => p.y - driven.pts[i].y);
  assert.ok(Math.max(...displacements) - Math.min(...displacements) > 12, 'the dance is visible at 720p');
});

test('the sky ridge pleats compress and flop below an edge-to-edge crest on heard time', () => {
  const first = touringDancingRidgeWireframe(viewport, music);
  const later = touringDancingRidgeWireframe(viewport, { ...music, timeMs: music.timeMs + 900 });
  const calm = touringDancingRidgeWireframe(viewport, { ...music, groove: 0, kick: 0 });
  for (const { crest, pleats } of [first, later, calm]) {
    assert.deepEqual([crest[0].x, crest.at(-1).x], [0, viewport.width]);
    assert.ok(crest[0].shoreY - crest[0].y >= 14 && crest.at(-1).shoreY - crest.at(-1).y >= 14);
    assert.ok(pleats[0].every(p => p.x === 0) && pleats.at(-1).every(p => p.x === viewport.width));
    for (const rib of pleats) {
      assert.ok(rib.every((p, i) => i === 0 || p.y > rib[i - 1].y), 'each pleat hangs from the crest');
    }
    const widths = pleats.slice(1).map((rib, i) => rib[0].x - pleats[i][0].x);
    assert.ok(Math.max(...widths) > Math.min(...widths) * 2 || pleats === calm.pleats);
  }
  assert.ok(first.pleats.slice(1, -1).some((rib, i) => Math.abs(rib[0].x - later.pleats[i + 1][0].x) > 12));
  assert.ok(first.pleats.some(([a, b, c]) => (b.x - a.x) * (c.x - b.x) < 0), 'folds hinge back on themselves');
  assert.deepEqual(touringDancingRidgeWireframe(viewport, music), first);
});

test('the musical crest reaches near the frame top with pleats in the upper third', () => {
  const { crest, pleats } = touringDancingRidgeWireframe(viewport, music);
  assert.ok(Math.min(...crest.map(p => p.y)) < viewport.height * .1);
  assert.ok(crest.every(p => p.y > 0));
  assert.ok(pleats.flat().every(p => p.y < viewport.height / 3));
});

test('the lifted musical crest still reflects between the waterline and the flat walking bank', () => {
  const { timeMs, worldX, groove } = music;
  const seed = 315;
  const first = touringDancingRidgeWireframe(viewport, { timeMs, worldX, groove, seed }).crest[0];
  const reflected = [], stack = [];
  let offset = 0, scale = 1;
  const ctx = new Proxy({
    save() { stack.push([offset, scale]); }, restore() { [offset, scale] = stack.pop(); },
    translate(_x, y) { offset += y * scale; }, scale(_x, y) { scale *= y; },
    createLinearGradient: () => ({ addColorStop() {} }),
    moveTo(x, y) {
      if (scale < 0 && x === first.x && Math.abs(y - first.y) < 1e-9) reflected.push(offset + y * scale);
    },
  }, { get: (object, key) => object[key] ?? (() => {}) });
  const biomes = { durationMs: 60_000, _danceGroove: groove };
  drawTouringScenery(ctx, viewport, { biomes, heardTimeMs: timeMs, songSeed: seed }, worldX, viewport);
  assert.ok(reflected.some(y => y > viewport.height * .56 && y < viewport.height * .84));
});

test('supporting ridge has its own shape instead of a reduced duplicate of the distant skyline', () => {
  const crestA = Array.from({ length: 161 }, (_, i) => ({ x: i * 8, y: 720 * (.22 + .04 * Math.sin(i * .13)) }));
  const crestB = Array.from({ length: 161 }, (_, i) => ({ x: i * 8, y: 720 * (.18 + .05 * Math.sin(i * .37 + 1)) }));
  const a = touringDancingRidgeGeometry(viewport, { ...music, seed: 315, sourceCrest: crestA });
  const b = touringDancingRidgeGeometry(viewport, { ...music, seed: 315, sourceCrest: crestB });
  assert.deepEqual(a, b, 'a far skyline that clears the near ridge cannot clone its peaks into it');
  const otherSong = touringDancingRidgeGeometry(viewport, { ...music, seed: 95324, sourceCrest: crestA });
  assert.notDeepEqual(a.pts.map(p => p.y), otherSong.pts.map(p => p.y));
  assert.ok(Math.max(...a.pts.map(p => p.y)) - Math.min(...a.pts.map(p => p.y)) > 30);
});

test('near musical ridge respects the distant crest visibility ceiling and the shared shore', () => {
  const sourceCrest = Array.from({ length: 161 }, (_, i) => ({ x: i * 8, y: 720 * (.44 + .07 * Math.sin(i * .13)) }));
  const geom = touringDancingRidgeGeometry(viewport, { ...music, sourceCrest });
  for (const [i, p] of geom.pts.entries()) {
    assert.ok(p.y >= sourceCrest[i].y + 7.2 - 1e-9);
    assert.ok(p.y < p.shoreY);
  }
});

test('ridge drawing uses one filled volume, one snow-cap body and one crest, without bitmap or triangle work', () => {
  const calls = [];
  const ctx = new Proxy({ globalAlpha: 1, createLinearGradient: () => ({ addColorStop() {} }) },
    { get: (o, k) => k in o ? o[k] : (...args) => calls.push([k, ...args]) });
  const drawn = drawTouringDancingRidge(ctx, viewport, music);
  assert.ok(drawn.samples <= 161);
  assert.equal(calls.filter(c => c[0] === 'fill').length, 2);
  assert.equal(calls.filter(c => c[0] === 'stroke').length, 1);
  assert.ok(!calls.some(c => ['drawImage', 'getImageData', 'setTransform'].includes(c[0])));
});

test('orbital debris paints tiny glints and motes instead of thirteen repeated triangle outlines', () => {
  const debris = new OrbitalDebris(315);
  const calls = [];
  const ctx = new Proxy({}, { get: (o, k) => k in o ? o[k] : (...args) => calls.push([k, ...args]) });
  debris.draw(ctx, 205, 0, 1);
  assert.equal(calls.filter(c => c[0] === 'lineTo').length, Math.ceil(debris.shards.length / 3));
  assert.equal(calls.filter(c => c[0] === 'arc').length, debris.shards.length - Math.ceil(debris.shards.length / 3));
  assert.equal(calls.filter(c => c[0] === 'closePath').length, 0);
  calls.length = 0;
  debris.draw(ctx, 205, 0, 0);
  assert.equal(calls.filter(c => c[0] === 'stroke' || c[0] === 'fill').length, 0);
});

test('ridge snow caps dim at night and stay below the far snowpack', () => {
  const capsAt = night01 => {
    const styles = [];
    const ctx = new Proxy({ globalAlpha: 1, createLinearGradient: () => ({ addColorStop() {} }),
      fill() { styles.push(this.fillStyle); } }, { get: (o, k) => k in o ? o[k] : () => {} });
    drawTouringDancingRidge(ctx, viewport, { ...music, night01, airColor: '#91a8b8' });
    return styles.at(-1);
  };
  const lum = hex => { const n = parseInt(hex.slice(1, 7), 16); return (n >> 16) + ((n >> 8) & 255) + (n & 255); };
  assert.ok(lum(capsAt(1)) < lum(capsAt(0)) - 40, 'caps respond to night');
  assert.ok(lum(capsAt(1)) < lum('#c3d3e1'), 'near caps never outshine the far night snow');
});
