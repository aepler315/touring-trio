import test from 'node:test';
import assert from 'node:assert/strict';
import { drawTouringForeground, touringStageContour } from '../src/render/TouringForeground.js';
import { createPresentingRenderer } from '../src/render/PresentingRenderer.js';

function fixture() {
  const calls = [];
  const ctx = new Proxy({ canvas: { width: 1920, height: 1080 },
    createLinearGradient: () => ({ addColorStop() {} }) }, {
    get: (o, k) => k in o ? o[k] : (...args) => calls.push([k, ...args]),
  });
  const sim = { touringTrio: true, trio: { groundAt: x => 600 + x / 100 },
    stageW: 1280, stageH: 720, stageAnchor: { groundY: 610 },
    heardTimeMs: 64000, perf: { level: 0 }, lerpState: () => ({ worldX: 14080 }) };
  return { ctx, sim, calls };
}

test('foreground draws cast in output pixels with the same physical support transform', () => {
  const { ctx, sim, calls } = fixture(); let count = 0;
  const cast = { draw(target, state, particles) {
    assert.equal(target, ctx); assert.equal(state, sim); assert.equal(particles, .5); count++;
    assert.deepEqual(calls.filter(c => c[0] === 'setTransform').at(-1),
      ['setTransform', 1.5, 0, 0, 1.5, 0, (720 * .84 - 610) * 1.5]);
  } };
  assert.equal(drawTouringForeground(ctx, { x: 0, y: 0, width: 1920, height: 1080 }, sim, cast, .5), true);
  assert.equal(count, 1);
  assert.ok(calls.filter(c => c[0] === 'lineTo').length < 600, 'bounded batched mesh');
  assert.equal(calls.filter(c => c[0] === 'drawImage').length, 0, 'no pixelated cast intermediate');
});

test('the trail paints a continuous tread below the exact support before drawing the cast', () => {
  const { ctx, sim } = fixture();
  const fills = [];
  let path;
  ctx.beginPath = () => { path = []; };
  ctx.moveTo = (x, y) => path.push([x, y]);
  ctx.lineTo = (x, y) => path.push([x, y]);
  ctx.fill = () => fills.push(path);
  const fit = { x: 0, y: 0, width: 1280, height: 720 };
  for (const level of [0, 6]) {
    sim.perf.level = level;
    fills.length = 0;
    drawTouringForeground(ctx, fit, sim, { draw() {
      const [body, tread, bevel] = fills;
      assert.ok(tread && bevel, 'the tread and its bevel must be visible before the performers');
      assert.deepEqual(tread.slice(0, 2), body.slice(0, 2));
      for (const [far, near] of [[tread[0], tread[3]], [tread[1], tread[2]]]) {
        assert.equal(far[0], near[0]);
        assert.ok(near[1] - far[1] >= 20 && near[1] - far[1] <= 32, 'the tread has visible depth');
      }
      assert.deepEqual(bevel.slice(0, 2), tread.slice(2).reverse());
      assert.ok(bevel[2][1] > bevel[1][1], 'the bevel falls away from the tread');
    } }, 0);
  }
});

test('capture scales foreground to its own fit and repeated seeks draw identical geometry', () => {
  const a = fixture(), b = fixture(); const cast = { draw() {} };
  const fit = { x: 20, y: 10, width: 640, height: 360 };
  drawTouringForeground(a.ctx, fit, a.sim, cast);
  drawTouringForeground(b.ctx, fit, b.sim, cast);
  assert.deepEqual(a.calls, b.calls);
  assert.deepEqual(a.calls.filter(c => c[0] === 'setTransform').at(-1),
    ['setTransform', .5, 0, 0, .5, 20, 10 + (720 * .84 - 610) * .5]);
});

test('the separate Midio Pixel presentation gains no foreground ownership', () => {
  const { ctx, sim, calls } = fixture(); sim.touringTrio = false;
  assert.equal(drawTouringForeground(ctx, {}, sim, { draw() { assert.fail(); } }), false);
  assert.deepEqual(calls, []);
});

test('the physical contour uses exact ground boundaries, without invented support slopes', () => {
  const ground = { slices: [{ worldXStart: 0 }, { worldXStart: 90 }, { worldXStart: 180 }] };
  const trio = { worldX: 50, originX: 20, ground, groundAt: x => x < 60 ? 600 : 630 };
  const points = touringStageContour(trio, 0, 120);
  assert.deepEqual(points, [{ x: 0, y: 600 }, { x: 60, y: 600 }, { x: 60, y: 630 }, { x: 120, y: 630 }]);
  for (const x of [15, 59.9, 60, 89, 111]) {
    const segment = points.findLast((p, i) => p.x <= x && points[i + 1]?.x > x);
    assert.equal(segment.y, trio.groundAt(x));
  }
});

test('the presenter defers the cast until after pixel scenery and replays it in capture', () => {
  const { sim } = fixture(); const draws = [], presentations = [];
  let travel = 100;
  sim.lerpState = alpha => ({ worldX: travel + alpha * 8 });
  function surface(width = 1280, height = 720) {
    const canvas = { width, height };
    const ctx = new Proxy({ canvas, createLinearGradient: () => ({ addColorStop() {} }) },
      { get: (o, k) => k in o ? o[k] : () => {} });
    canvas.getContext = type => type === '2d' ? ctx : null;
    canvas.ownerDocument = { createElement: () => surface(0, 0) };
    return canvas;
  }
  for (const [width, height] of [[1280, 720], [320, 180]]) {
  draws.length = presentations.length = 0; travel = 100;
  const output = surface(width, height);
  const scene = { trioCast: { draw(ctx, _sim, _particles, presentation) {
    draws.push([ctx.canvas.width, ctx.canvas.height]); presentations.push(presentation);
  } },
    draw() { assert.equal(this.deferTrioForeground, true); assert.equal(this.canvas.width, 320); }, dispose() {} };
  const renderer = createPresentingRenderer({ canvas: output, mode: 'canvas',
    presentation: { pixelated: true, grid: { width: 320, height: 180 }, scaling: 'fit' },
    rendererFactory: () => scene });
  try {
    assert.equal(renderer.draw(sim, .25).presented, true);
    assert.deepEqual(draws, [[width, height]], 'one output-resolution draw');
    assert.equal(presentations[0].worldX, 102, 'the foreground receives the same interpolated travel as scenery');
    const capture = renderer.getCaptureSource();
    assert.equal(capture.pixelated, false);
    assert.notEqual(capture.pixelCanvas, output, 'capture backdrop never already contains the cast');
    const target = surface(1920, 1080);
    travel = 900;
    assert.equal(capture.drawCaptureFrame(target.getContext('2d'), 1920, 1080), true);
    assert.deepEqual(draws, [[width, height], [1920, 1080]], 'export receives a newly stroked full-resolution cast');
    assert.equal(presentations[1].worldX, 102, 'capture retains the completed frame travel rather than a later clock');
  } finally { renderer.dispose(); }
  }
});
