import test from 'node:test';
import assert from 'node:assert/strict';
import { paintTouringEdgeFoliage } from '../src/render/TouringEdgeFoliage.js';

const stage = { width: 1280, height: 720 };
const cover = { x: -160, y: 0, scale: 1 };

function render({ fit = cover, timeMs = 8000, worldX = 2240, quality = 0 } = {}) {
  const fills = [];
  let path = [];
  const ctx = { beginPath() { path = []; }, moveTo(x, y) { path.push({ x, y }); },
    lineTo(x, y) { path.push({ x, y }); }, closePath() {}, save() {}, restore() {}, stroke() {},
    fill() { fills.push(path); } };
  paintTouringEdgeFoliage(ctx, stage, fit, { timeMs, worldX, hue: 196, seed: 315, quality });
  return fills;
}

test('cover-cropped scenery puts leafy silhouettes at the visible edges and clears the center', () => {
  const points = render().flat();
  assert.ok(points.some(p => p.x < 160) && points.some(p => p.x > 1120));
  assert.ok(points.some(p => p.x > 270 && p.x < 380));
  assert.ok(points.some(p => p.x < 1010 && p.x > 900));
  assert.ok(points.every(p => p.x < 380 || p.x > 900));
});

test('foliage reconstructs the same shapes on seek and sheds leaves at low quality', () => {
  const first = render();
  const moved = render({ timeMs: 12400, worldX: 3472 });
  assert.notDeepEqual(moved, first);
  assert.deepEqual(render(), first);
  const reduced = render({ quality: 6 });
  assert.ok(reduced.flat().length < first.flat().length);
  assert.deepEqual(reduced[0], first[0], 'branches stay stable as detail changes');
});
