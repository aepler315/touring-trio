import test from 'node:test';
import assert from 'node:assert/strict';
import { touringDancingRidgeGeometry } from '../src/world/TouringDancingRidge.js';
const layer = await import('../src/render/TouringRidgeLayer.js').catch(() => null);

function recorder() {
  const calls = [];
  const ctx = new Proxy({ canvas: { width: 1920, height: 1080 },
    globalAlpha: 1, globalCompositeOperation: 'source-over',
    createLinearGradient: () => ({ addColorStop() {} }),
  }, {
    get: (o, k) => k in o ? o[k] : (...args) => calls.push([k, ...args]),
    set: (o, k, value) => { calls.push(['set', k, value]); o[k] = value; return true; },
  });
  return { ctx, calls };
}
const viewport = { width: 1408, height: 848 }, stage = { width: 1280, height: 720 };
const geom = { pts: [{ x: 0, y: 240 }, { x: 704, y: 280 }, { x: 1408, y: 250 }],
  shoreline: [{ x: 0, y: 500 }, { x: 704, y: 520 }, { x: 1408, y: 500 }] };
const music = { timeMs: 64000, worldX: 14080, seed: 315, groove: .7, kick: .8,
  bands: [.2, .8, .4], baseColor: '#405766', airColor: '#718c9c' };
function prepare() {
  assert.ok(layer?.prepareTouringRidgeLayer, 'Dancing Ridge has a separate output-resolution layer');
  return layer.prepareTouringRidgeLayer(viewport, stage, geom, music, .3125);
}

test('the retained ridge freezes resolved geometry without retaining mutable live music arrays', () => {
  const frame = prepare(), before = structuredClone(frame);
  music.bands[0] = .95;
  try {
    assert.deepEqual(frame, before);
    assert.ok(Object.isFrozen(frame));
    assert.ok(Object.isFrozen(frame.pts));
    assert.equal(frame.timeMs, 64000);
    assert.equal(frame.pts.length, 161);
    assert.equal(frame.baseFill.length, 7);
  } finally { music.bands[0] = .2; }
});

test('native terrain opens a generous transparent window, leaving its near features to paint over it', () => {
  const frame = prepare(), { ctx, calls } = recorder();
  layer.cutTouringRidgeWindow(ctx, frame);
  assert.ok(calls.some(c => c[0] === 'set' && c[1] === 'globalCompositeOperation' && c[2] === 'destination-out'));
  assert.equal(calls.filter(c => c[0] === 'fill').length, 1);
  assert.equal(calls.filter(c => c[0] === 'stroke').length, 0, 'native frame contains no duplicate ridge crest');
  frame.window.forEach(p => assert.ok(p.y < Math.max(...frame.pts.map(q => q.y)) && p.y > 240, 'cut is below the distant crest'));
});

test('output painting uses the actual fit and overscan crop, with no bitmap or readback', () => {
  const frame = prepare();
  for (const scale of [1, 1.5]) {
    const { ctx, calls } = recorder();
    const fit = { x: 12, y: 24, width: 1280 * scale, height: 720 * scale };
    const result = layer.drawTouringRidgeLayer(ctx, fit, frame);
    assert.equal(result.resolution, 'output');
    assert.equal(result.extraCanvasBytes, 0);
    assert.equal(result.outputWidth, fit.width);
    assert.ok(calls.some(c => c[0] === 'setTransform' && c[1] === scale && c[4] === scale
      && c[5] === fit.x - 64 * scale && c[6] === fit.y - 64 * scale));
    assert.equal(calls.filter(c => c[0] === 'fill').length, 3, 'matching far base, ridge body, then its snow caps');
    // (A frame prepared from a snowpack-bearing geometry adds one far-snow underpaint.)
    assert.equal(calls.filter(c => c[0] === 'stroke').length, 1);
    assert.ok(!calls.some(c => ['drawImage', 'getImageData', 'putImageData'].includes(c[0])));
  }
});

test('the output layer preserves the same heard-time musical contour as the native implementation', () => {
  const frame = prepare();
  const shoreAt = u => {
    const pos = u * 2, i = Math.floor(pos), f = pos - i;
    return geom.shoreline[i].y * (1 - f) + geom.shoreline[Math.min(i + 1, 2)].y * f;
  };
  assert.deepEqual(frame.pts, touringDancingRidgeGeometry(viewport,
    { ...music, sourceCrest: geom.pts, shorelineYAt: shoreAt }).pts);
  assert.equal(layer.drawTouringRidgeLayer(recorder().ctx, { width: 0, height: 0 }, frame), false);
});

test('dense distant skyline notches stay outside the native window and its underpaint', () => {
  const frame = prepare();
  const notched = { ...geom, pts: Array.from({ length: 353 }, (_, i) => ({ x: i * 4,
    y: 340 + 60 * Math.sin(i * 1.9) })) };
  const dense = layer.prepareTouringRidgeLayer(viewport, stage, notched, music, .25);
  assert.equal(dense.window.length, notched.pts.length);
  dense.window.forEach((p, i) => assert.ok(p.y - dense.nativeCellY >= notched.pts[i].y + dense.nativeCellY - 1e-8,
    'matching base and native cut cannot replace the outer pixel skyline'));
  assert.equal(frame.timeMs, dense.timeMs);
});
