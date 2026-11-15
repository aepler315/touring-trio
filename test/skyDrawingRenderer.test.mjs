import test from 'node:test';
import assert from 'node:assert/strict';
import { BiomeManager } from '../src/world/BiomeManager.js';

function record() {
  const strokes = [], dots = [];
  let path = [];
  let tx = 0, ty = 0;
  const ctx = new Proxy({
    beginPath() { path = []; },
    translate(x, y) { tx += x; ty += y; },
    moveTo(x, y) { path.push(['moveTo', x + tx, y + ty]); },
    lineTo(x, y) { path.push(['lineTo', x + tx, y + ty]); },
    closePath() { path.push(['closePath']); },
    stroke() { strokes.push(path.map(p => [...p])); },
    arc(x, y, radius) { dots.push({ x: x + tx, y: y + ty, radius }); },
  }, { get: (target, key) => key in target ? target[key] : () => {} });
  return { ctx, strokes, dots };
}

function draw(voyage, canvas = { width: 1280, height: 720 }, { touringTrio = false, cropX = 0, cropY = 0 } = {}) {
  const result = record();
  result.ctx.translate(-cropX, -cropY);
  const manager = Object.assign(Object.create(BiomeManager.prototype), {
    w: 1280, h: 720, world: { kind: 'alpine' }, tSec: 20, touringTrio,
  });
  manager.drawDeepSky(result.ctx, { depth: 0, atlasPulse: 0,
    atlas: [], constellations: [], afterglows: [], novae: [],
    trail: [], sparkles: [], microSlashes: [], ...voyage }, canvas);
  return result;
}

const separateStrokes = [
  { x: 20, y: 20 }, { x: 40, y: 20 },
  { x: 100, y: 90, gap: true }, { x: 120, y: 90 },
];
const sparseStars = [{ x: 20, y: 20, phase: 0 }, { x: 120, y: 90, phase: 1 }];

test('a finished constellation keeps the full curve independently of sparse star spacing', () => {
  const stroke = Array.from({ length: 13 }, (_, i) => ({ x: 10 + i * 10, y: 30 }));
  const result = draw({ constellations: [{ hue: 210, bornMs: 20000,
    points: [stroke[0], stroke.at(-1)], stroke }] });
  assert.equal(result.strokes.length, 1, 'one batched completed curve survives while Midasus is home');
  assert.equal(result.strokes[0].filter(p => p[0] === 'lineTo').length, 12);
  assert.deepEqual(result.strokes[0].at(-1), ['lineTo', 130, 30]);
  assert.equal(result.dots.length, 2, 'dense curve samples do not become a crowd of star dots');
});

test('completed pen lifts start new subpaths without teleport joins or an invented closing edge', () => {
  const result = draw({ constellations: [{ hue: 210, bornMs: 20000,
    points: sparseStars, stroke: separateStrokes }] });
  assert.deepEqual(result.strokes, [[
    ['moveTo', 20, 20], ['lineTo', 40, 20],
    ['moveTo', 100, 90], ['lineTo', 120, 90],
  ]]);
});

test('the permanent atlas retains completed strokes at home and rescales their geometry with the viewport', () => {
  const entry = { hue: 210, stars: sparseStars, stroke: separateStrokes };
  const before = structuredClone(entry);
  const result = draw({ atlas: [entry] }, { width: 2560, height: 360 });
  assert.deepEqual(result.strokes, [[
    ['moveTo', 40, 10], ['lineTo', 80, 10],
    ['moveTo', 200, 45], ['lineTo', 240, 45],
  ]]);
  assert.equal(result.dots.length, 2);
  assert.deepEqual(entry, before, 'rendering cannot mutate retained drawing data');
});

test('the constellation-to-atlas handoff preserves every authored segment and pen lift', () => {
  const bright = draw({ constellations: [{ hue: 210, bornMs: 20000,
    points: sparseStars, stroke: separateStrokes }] });
  const permanent = draw({ atlas: [{ hue: 210, stars: sparseStars, stroke: separateStrokes }] });
  assert.equal(bright.strokes.length, 1);
  assert.deepEqual(permanent.strokes, bright.strokes);
});

test('legacy entries without a retained stroke keep short links and reject sparse teleport chords', () => {
  const points = [{ x: 10, y: 10 }, { x: 20, y: 10 }, { x: 200, y: 10 }];
  const bright = draw({ constellations: [{ hue: 210, bornMs: 20000, points }] });
  const permanent = draw({ atlas: [{ hue: 210, stars: points.map(p => ({ ...p, phase: 0 })) }] });
  const expected = [[['moveTo', 10, 10], ['lineTo', 20, 10]]];
  assert.deepEqual(bright.strokes, expected);
  assert.deepEqual(permanent.strokes, expected);
});

test('active sky-writing draws only the heard-time prefix with two batched ink passes', () => {
  const voyage = { depth: 1, phase: 'DEEP_SPACE', p: { x: 50, y: 50 }, hue: 210,
    drawingStroke: separateStrokes, drawingPointCount: 3 };
  const result = draw(voyage);
  const prefix = [['moveTo', 20, 20], ['lineTo', 40, 20], ['moveTo', 100, 90]];
  assert.deepEqual(result.strokes, [prefix, prefix], 'glow and core contain the same revealed subpaths');
  for (const drawingPointCount of [0, 1]) {
    assert.equal(draw({ ...voyage, drawingPointCount }).strokes.length, 0, 'future ink is not shown');
  }
  assert.equal(voyage.drawingPointCount, 3, 'rendering does not advance the drawing');
});

test('full active ink retains more than the decorative trail limit on the existing canvas', () => {
  const drawingStroke = Array.from({ length: 1600 }, (_, i) => ({ x: i * .5, y: 80 + Math.sin(i * .01) }));
  const descriptors = Object.fromEntries(['document', 'OffscreenCanvas'].map(key => [key,
    Object.getOwnPropertyDescriptor(globalThis, key)]));
  const forbidden = () => { throw Error('sky-writing must not allocate a canvas'); };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: forbidden } });
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: forbidden });
  try {
    const result = draw({ depth: 1, phase: 'DEEP_SPACE', p: drawingStroke.at(-1), hue: 210,
      drawingStroke, drawingPointCount: drawingStroke.length });
    assert.equal(result.strokes.length, 2, 'submission count stays independent of revealed sample count');
    for (const stroke of result.strokes) {
      assert.equal(stroke.length, 1600);
      assert.deepEqual(stroke[0], ['moveTo', drawingStroke[0].x, drawingStroke[0].y]);
      assert.deepEqual(stroke.at(-1), ['lineTo', drawingStroke.at(-1).x, drawingStroke.at(-1).y]);
    }
  } finally {
    for (const key of Object.keys(descriptors)) {
      if (descriptors[key]) Object.defineProperty(globalThis, key, descriptors[key]);
      else delete globalThis[key];
    }
  }
});

test('completed ink owns reentry without the active prefix being drawn again', () => {
  const result = draw({ depth: .7, phase: 'REENTRY', hue: 210,
    drawingStroke: separateStrokes, drawingPointCount: 0,
    constellations: [{ hue: 210, bornMs: 20000, points: sparseStars, stroke: separateStrokes }] });
  assert.equal(result.strokes.length, 1);
  assert.equal(result.strokes[0].length, separateStrokes.length);
});

test('Touring active and atlas ink remain inside the visible stage after overscan is cropped', () => {
  const stroke = [{ x: 8, y: 8 }, { x: 1272, y: 8 }, { x: 1272, y: 712 }, { x: 8, y: 712 }];
  const stars = stroke.map(p => ({ ...p, phase: 0 }));
  const padded = { width: 1408, height: 848 };
  const expected = [['moveTo', 8, 8], ['lineTo', 1272, 8], ['lineTo', 1272, 712], ['lineTo', 8, 712]];
  for (const active of [false, true]) {
    const voyage = active
      ? { depth: 1, phase: 'DEEP_SPACE', p: stroke.at(-1), hue: 210, drawingStroke: stroke, drawingPointCount: stroke.length }
      : { atlas: [{ hue: 210, stroke, stars }] };
    const result = draw(voyage, padded, { touringTrio: true, cropX: 64, cropY: 64 });
    assert.equal(result.strokes.length, active ? 2 : 1);
    for (const path of result.strokes) assert.deepEqual(path, expected,
      'the nominal stage is centered in overscan, not stretched into pixels the compositor crops away');
    for (const dot of result.dots) assert.ok(dot.x >= 8 && dot.x <= 1272 && dot.y >= 8 && dot.y <= 712);
  }
});
