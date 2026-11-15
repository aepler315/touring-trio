import test from 'node:test';
import assert from 'node:assert/strict';
import { createTouringStarAtlas, touringStarFlux } from '../src/world/TouringStarAtlas.js';

function context() {
  const calls = [];
  const ctx = new Proxy({ globalAlpha: 1, getTransform: () => ({ a: 1, b: 0, c: 0, d: 1 }),
    createLinearGradient: () => ({ addColorStop() {} }) },
  { get: (o, k) => k in o ? o[k] : (...args) => calls.push([k, o.globalAlpha, ...args]) });
  return { ctx, calls };
}

test('the permanent sky is seeded, faint-dominated, and spans the full open sky', () => {
  const a = createTouringStarAtlas(315), b = createTouringStarAtlas(315), other = createTouringStarAtlas(316);
  assert.deepEqual(a.stars, b.stars);
  assert.notDeepEqual(a.stars.slice(0, 16), other.stars.slice(0, 16));
  assert.equal(a.stars.length, 3200);
  assert.equal(a.dust.length, 2048);
  assert.equal(a.stars.filter(s => s.hero).length, 32);
  assert.ok(a.stars.filter(s => s.level < 3).length > a.stars.length * .7);
  for (let q = 0; q < 4; q++) {
    assert.ok(a.stars.filter(s => s.x >= q / 4 && s.x < (q + 1) / 4).length > 600);
  }
  assert.ok(a.stars.some(s => s.y < .05));
  assert.ok(a.stars.some(s => s.y > .95));
});

test('twinkle preserves positive flux and changes continuously without jittering catalogue positions', () => {
  const atlas = createTouringStarAtlas(315), before = structuredClone(atlas.stars);
  let moving = 0;
  for (const star of atlas.stars) {
    const a = touringStarFlux(star, 42000), b = touringStarFlux(star, 42000.01);
    assert.ok(a > .4 && a < 1.6);
    assert.ok(Math.abs(b - a) < .001);
    if (Math.abs(touringStarFlux(star, 43000) - a) > .01) moving++;
  }
  assert.ok(moving > 2500);
  assert.deepEqual(atlas.stars, before);
});

test('the bright stars span the sky even when Poisson insertion begins in one corner', () => {
  for (const seed of [1, 42, 315, 316]) {
    const heroes = createTouringStarAtlas(seed).stars.filter(s => s.hero);
    assert.ok(Math.max(...heroes.map(s => s.x)) - Math.min(...heroes.map(s => s.x)) > .7);
    for (let q = 0; q < 4; q++) assert.ok(heroes.filter(s => s.x >= q / 4 && s.x < (q + 1) / 4).length >= 2, `seed ${seed}, quartile ${q}`);
  }
});

test('subpixel rectangles retain fractional positions and bounded batched paint work', () => {
  const atlas = createTouringStarAtlas(315), { ctx, calls } = context();
  const result = atlas.draw(ctx, { width: 1280, height: 720 }, { timeMs: 42000, night: 1, worldX: 9240 });
  const rects = calls.filter(c => c[0] === 'rect');
  assert.ok(rects.length >= 5200);
  assert.ok(rects.filter(c => c[4] * c[5] > 0 && c[4] * c[5] < 1).length > 4000);
  assert.ok(rects.some(c => c[3] % 1 !== 0));
  assert.ok(result.fills <= 528, `bounded batches: ${result.fills}`);
  assert.ok(!calls.some(c => ['drawImage', 'getImageData', 'putImageData', 'filter'].includes(c[0])));
});

test('quality shedding retains every primary star and repeated heard-time renders are exact', () => {
  const atlas = createTouringStarAtlas(315), first = context(), repeat = context(), shed = context();
  const options = { timeMs: 42000, night: 1, worldX: 9240 };
  const full = atlas.draw(first.ctx, { width: 1280, height: 720 }, options);
  atlas.draw(context().ctx, { width: 1280, height: 720 }, { ...options, timeMs: 90000 });
  atlas.draw(repeat.ctx, { width: 1280, height: 720 }, options);
  const reduced = atlas.draw(shed.ctx, { width: 1280, height: 720 }, { ...options, quality: 6 });
  assert.deepEqual(first.calls, repeat.calls);
  assert.equal(full.stars, 3200);
  assert.equal(reduced.stars, full.stars);
  assert.equal(reduced.dust, full.dust / 2);
});

test('display-scale compensation preserves physical subpixel core size under a 2x output transform', () => {
  const atlas = createTouringStarAtlas(315), a = context(), b = context();
  b.ctx.getTransform = () => ({ a: 2, b: 0, c: 0, d: 2 });
  atlas.draw(a.ctx, { width: 1280, height: 720 }, { timeMs: 12000, night: 1 });
  atlas.draw(b.ctx, { width: 1280, height: 720 }, { timeMs: 12000, night: 1 });
  const aRect = a.calls.find(c => c[0] === 'rect' && c[4] < 1);
  const bRect = b.calls.find(c => c[0] === 'rect' && c[4] < 1);
  assert.ok(Math.abs(aRect[4] - bRect[4] * 2) < 1e-12);
});

test('the shared opening opacity scales every luminous batch without dropping catalogue members', () => {
  const atlas = createTouringStarAtlas(315), full = context(), half = context();
  atlas.draw(full.ctx, { width: 1280, height: 720 }, { timeMs: 12000, night: 1 });
  const result = atlas.draw(half.ctx, { width: 1280, height: 720 }, { timeMs: 12000, night: 1, opacity: .5 });
  assert.equal(result.nightGain, .5);
  assert.equal(result.stars, 3200);
  const a = full.calls.filter(c => c[0] === 'fill'), b = half.calls.filter(c => c[0] === 'fill');
  assert.ok(Math.max(...b.map(c => c[1])) <= .5 + 1 / 127);
  assert.ok(Math.max(...a.map(c => c[1])) > Math.max(...b.map(c => c[1])));
});
