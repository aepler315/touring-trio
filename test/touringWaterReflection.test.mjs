import test from 'node:test';
import assert from 'node:assert/strict';
import { drawTouringWaterReflection } from '../src/render/TouringWaterReflection.js';
import { drawTouringForeground } from '../src/render/TouringForeground.js';

function fixture() {
  const calls = [];
  const ctx = new Proxy({ canvas: { width: 1920, height: 1080 },
    createLinearGradient: (...args) => ({ addColorStop: (...stop) => calls.push(['stop', ...args, ...stop]) }) }, {
    get: (o, k) => k in o ? o[k] : (...args) => calls.push([k, ...args]),
  });
  return { ctx, calls };
}
const fit = { x: 24, y: 12, width: 1280, height: 720 };
const options = { timeMs: 64000, quality: 0, stage: { width: 1280, height: 720 },
  viewport: { width: 1408, height: 848 },
  shoreline: [{ x: 0, y: 490 }, { x: 600, y: 525 }, { x: 1408, y: 500 }] };

test('reflection reads only current scenery above the water, without a scratch canvas or feedback', () => {
  const { ctx, calls } = fixture();
  const result = drawTouringWaterReflection(ctx, fit, options);
  assert.equal(result.extraCanvasBytes, 0);
  assert.ok(result.slices > 0 && result.slices <= 8);
  const images = calls.filter(c => c[0] === 'drawImage');
  assert.equal(images.length, result.slices);
  const axis = fit.y + (848 * .56 - 64) / 720 * fit.height;
  assert.equal(result.waterY, axis);
  for (const [, source, sx, sy, sw, sh, dx, dy, dw, dh] of images) {
    assert.equal(source, ctx.canvas, 'source is completed composite, never a cast/terrain rerender');
    assert.equal(sx, fit.x); assert.equal(sw, fit.width); assert.equal(dw, fit.width);
    assert.ok(sy >= fit.y - 1e-8 && sy + sh <= axis + 1e-8, 'source stays above mirror axis');
    assert.ok(2 * axis - dy - dh >= axis - 1e-8, 'flipped destination stays below axis');
    assert.ok(Number.isFinite(dx));
  }
  assert.ok(!calls.some(c => ['getImageData', 'putImageData', 'createElement'].includes(c[0])));
});

test('the irregular shoreline clips headlands after accounting for overscan and export fit', () => {
  const { ctx, calls } = fixture();
  drawTouringWaterReflection(ctx, fit, options);
  assert.ok(calls.some(c => c[0] === 'lineTo' && Math.abs(c[1] - (fit.x + 600 - 64)) < 1e-8
    && Math.abs(c[2] - (fit.y + 525 - 64)) < 1e-8));
  const resized = fixture();
  drawTouringWaterReflection(resized.ctx, { x: 10, y: 20, width: 640, height: 360 }, options);
  assert.ok(resized.calls.some(c => c[0] === 'lineTo' && Math.abs(c[1] - (10 + (600 - 64) / 2)) < 1e-8
    && Math.abs(c[2] - (20 + (525 - 64) / 2)) < 1e-8));
});

test('paused/replayed heard time produces the same water while quality only sheds ripple sampling', () => {
  const a = fixture(), b = fixture(), c = fixture();
  const first = drawTouringWaterReflection(a.ctx, fit, options);
  drawTouringWaterReflection(c.ctx, fit, { ...options, timeMs: 120000 });
  drawTouringWaterReflection(b.ctx, fit, options);
  assert.deepEqual(a.calls, b.calls);
  assert.notDeepEqual(a.calls, c.calls);
  const low = fixture();
  const shed = drawTouringWaterReflection(low.ctx, fit, { ...options, quality: 6 });
  assert.ok(shed.slices < first.slices);
  assert.equal(shed.waterY, first.waterY);
});

test('the water runs before the output-resolution bodies and physical stage', () => {
  const { ctx, calls } = fixture();
  const sim = { touringTrio: true, trio: { groundAt: () => 610, worldX: 100 },
    stageW: 1280, stageH: 720, stageAnchor: { groundY: 610 }, heardTimeMs: 64000,
    perf: { level: 0 }, biomes: { touringRangeDraw: { ...options } } };
  drawTouringForeground(ctx, fit, sim, { draw() { calls.push(['cast']); } });
  assert.ok(calls.findIndex(c => c[0] === 'drawImage') >= 0);
  assert.ok(calls.findLastIndex(c => c[0] === 'drawImage') < calls.findIndex(c => c[0] === 'cast'));
  assert.equal(sim.biomes.touringWaterDraw.extraCanvasBytes, 0);
});

test('a refused/invalid output does no drawing', () => {
  const { ctx, calls } = fixture();
  assert.equal(drawTouringWaterReflection(ctx, { ...fit, height: 0 }, options).drawn, false);
  assert.deepEqual(calls, []);
});
