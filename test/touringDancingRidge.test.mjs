import test from 'node:test';
import assert from 'node:assert/strict';
import { touringDancingRidgeGeometry, drawTouringDancingRidge } from '../src/world/TouringDancingRidge.js';
import { OrbitalDebris } from '../src/sim/OrbitalDebris.js';

const viewport = { width: 1280, height: 720 };
const music = { timeMs: 42000, worldX: 9240, groove: .7, sustain: .55, kick: .8,
  bands: [.2, .7, .5, .1, .8, .3, .2] };

test('the dancing ridge is a bounded continuous body beside the water, not another high skyline', () => {
  const geom = touringDancingRidgeGeometry(viewport, music);
  assert.ok(geom.pts.length > 48 && geom.pts.length <= 161);
  for (const p of geom.pts) {
    assert.ok(Number.isFinite(p.y));
    assert.ok(p.y > viewport.height * .46 && p.y < viewport.height * .55);
    assert.ok(p.y < p.shoreY);
  }
  assert.ok(Math.max(...geom.pts.map(p => p.y)) - Math.min(...geom.pts.map(p => p.y)) > 12);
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
  assert.ok(Math.max(...displacements) - Math.min(...displacements) > 1);
});

test('measured skyline notches survive as a supporting ridge without covering the actual range', () => {
  const sourceCrest = Array.from({ length: 161 }, (_, i) => ({ x: i * 8,
    y: 720 * (.408 + .095 * Math.sin(i * .13) + .012 * Math.sin(i * 1.7)) }));
  const geom = touringDancingRidgeGeometry(viewport, { ...music, sourceCrest });
  for (const [i, p] of geom.pts.entries()) assert.ok(p.y >= sourceCrest[i].y + 7.2 - 1e-9);
  const range = Math.max(...geom.pts.map(p => p.y)) - Math.min(...geom.pts.map(p => p.y));
  assert.ok(range > viewport.height * .075, `expected deeply notched relief, got ${range}`);
  let corners = 0;
  for (let i = 1; i < geom.pts.length - 1; i++) {
    if ((geom.pts[i].y - geom.pts[i - 1].y) * (geom.pts[i + 1].y - geom.pts[i].y) < 0) corners++;
  }
  assert.ok(corners > 20, `source serrations should not turn into broad sine humps (${corners})`);
});

test('ridge drawing uses one filled volume and a restrained crest, without bitmap or triangle work', () => {
  const calls = [];
  const ctx = new Proxy({ globalAlpha: 1, createLinearGradient: () => ({ addColorStop() {} }) },
    { get: (o, k) => k in o ? o[k] : (...args) => calls.push([k, ...args]) });
  const drawn = drawTouringDancingRidge(ctx, viewport, music);
  assert.ok(drawn.samples <= 161);
  assert.equal(calls.filter(c => c[0] === 'fill').length, 1);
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
