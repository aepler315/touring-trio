import test from 'node:test';
import assert from 'node:assert/strict';
import { createPresentingRenderer } from '../src/render/PresentingRenderer.js';
import { prepareTouringSkyRidgeLayer } from '../src/render/TouringRidgeLayer.js';

const baseFill = '#31475b';
function ridgeFrame(timeMs = 4567, fill = baseFill) {
  const shoreline = [{ x: 0, y: 500 }, { x: 1408, y: 500 }];
  return Object.freeze({ viewport: { width: 1408, height: 848 }, stage: { width: 1280, height: 720 },
    pts: [{ x: 0, y: 400, shoreY: 500 }, { x: 704, y: 380, shoreY: 500 }, { x: 1408, y: 410, shoreY: 500 }],
    land: [{ x: 0, y: 250 }, { x: 1408, y: 250 }], shoreline,
    window: [{ x: 0, y: 370, shoreY: 500 }, { x: 1408, y: 370, shoreY: 500 }],
    nativeCellY: 4, baseFill: fill, colors: { baseColor: '#405766', airColor: '#718c9c' }, timeMs });
}

function fixture({ touring = true, sky = true, frame = ridgeFrame(), cached = false } = {}) {
  const events = [];
  function surface(width = 1280, height = 720, label = 'surface') {
    const canvas = { width, height, label };
    const ctx = new Proxy({ canvas, createLinearGradient: () => ({ addColorStop() {} }),
      fill() { events.push({ op: 'fill', label, color: this.fillStyle }); },
      fillRect() { events.push({ op: 'fill', label, color: this.fillStyle }); },
      drawImage(source) { events.push({ op: source === canvas ? 'reflection' : 'image', label, source: source.label }); },
    }, { get: (o, k) => k in o ? o[k] : () => {} });
    canvas.getContext = kind => kind === '2d' ? ctx : null;
    canvas.ownerDocument = { createElement: () => surface(0, 0, 'native-or-layer') };
    return canvas;
  }
  const manager = { rangeSkyLayer: null };
  if (sky) manager.drawHighResolutionSky = ctx => { events.push({ op: 'sky', label: ctx.canvas.label }); return true; };
  const sim = { touringTrio: touring, trio: { groundAt: () => 600 }, biomes: manager,
    stageW: 1280, stageH: 720, stageAnchor: { groundY: 610 },
    heardTimeMs: 4567, perf: { level: 0 }, lerpState: () => ({ worldX: 100 }) };
  const scene = { trioCast: { draw(ctx) { events.push({ op: 'cast', label: ctx.canvas.label }); } },
    draw() {
      events.push({ op: 'inner', enabled: manager.highResolutionTouringRidge });
      manager.rangeSkyLayer = { width: 1408, height: 848, scenicTransform: [.25, 0, 0, .25, -16, -16] };
      if (cached && manager.outputSkyLayer) {
        manager.outputSkyLayer.stageImage({ width: 1408, height: 848 });
        assert.equal(events.some(e => e.color === baseFill), false, 'early sky cache must not draw the ridge');
      }
      manager.touringRidgeFrame = frame;
    }, dispose() {} };
  const output = surface(1280, 720, 'output');
  const renderer = createPresentingRenderer({ canvas: output, mode: 'canvas',
    presentation: { pixelated: true, grid: { width: 320, height: 180 }, scaling: 'fit' },
    rendererFactory: () => scene });
  return { renderer, sim, manager, events, surface };
}

test('Touring playback captures the finished wireframe at output resolution with a measured palette on fallback', () => {
  const { surface } = fixture();
  const canvas = surface(1920, 1080, 'output');
  canvas.getContext('2d').getTransform = () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
  let print;
  const manager = { durationMs: 40000, draw() { assert.fail('Touring must bypass the legacy scenery'); } };
  const sim = { touringTrio: true, trio: { groundAt: () => 604.8 }, biomes: manager,
    stageW: 1280, stageH: 720, stageAnchor: { groundY: 604.8 }, touringPrint: () => print,
    heardTimeMs: 4567, perf: { level: 0, particleMul: 0 }, camera: {}, lerpState: () => ({ worldX: 100 }) };
  const renderer = createPresentingRenderer({ canvas,
    presentation: { pixelated: true, cinematicPixel: true, grid: { width: 320, height: 180 }, scaling: 'fit' } });
  const casts = [];
  renderer.canvasRenderer.trioCast = { draw(ctx, state, particles, { hue }) { casts.push([ctx.canvas, hue]); } };
  try {
    assert.ok(renderer.draw(sim, .5).presented);
    assert.equal(manager.touringRangeDraw, null);
    assert.equal(manager.touringWaterDraw.mode, 'wireframe');
    print = { tilt: 7, curve: -4 };
    assert.ok(renderer.draw(sim, .5).presented);
    assert.equal(manager.touringDancingDraw.outputWidth, 1920);
    assert.equal(renderer.diagnostics.effectiveLook, 'wireframe');
    assert.equal(renderer.diagnostics.ownedPixelScratchBytes, 0);
    assert.equal(casts.length, 2);
    assert.equal(casts[1][0], canvas);
    assert.notEqual(casts[0][1], casts[1][1], 'a late print colors even the procedural fallback');
    const capture = renderer.getCaptureSource();
    assert.equal(capture.canvas, canvas);
    assert.equal(capture.terrainPixelated, false);
    assert.equal(capture.drawCaptureFrame, undefined);
  } finally { renderer.dispose(); }
});

for (const cached of [false, true]) test(`full-resolution ridge draws after ${cached ? 'cached' : 'direct'} sky, before native near features and scenery reflection`, () => {
  const { renderer, sim, manager, events } = fixture({ cached });
  try {
    assert.equal(renderer.draw(sim, .5).presented, true);
    assert.equal(events.find(e => e.op === 'inner').enabled, true, 'capability is set before native scenery draws its cut');
    assert.equal(manager.touringDancingDraw?.resolution, 'output');
    assert.equal(manager.touringDancingDraw?.timeMs, 4567);
    assert.equal(manager.touringDancingDraw?.outputWidth, 1280);
    const sky = events.findIndex(e => e.op === 'sky');
    const ridge = events.findIndex(e => e.label === 'output' && e.color === baseFill);
    const native = events.findIndex((e, i) => i > ridge && e.op === 'image' && e.source === 'native-or-layer');
    const reflection = events.findIndex(e => e.op === 'reflection');
    const cast = events.findIndex(e => e.op === 'cast');
    assert.ok(sky >= 0 && ridge > sky && native > ridge && reflection > native && cast > reflection,
      JSON.stringify({ sky, ridge, native, reflection, cast }));
  } finally { renderer.dispose(); }
});

test('resized capture redraws the retained ridge frame at destination resolution', () => {
  const { renderer, sim, manager, events, surface } = fixture();
  try {
    assert.equal(renderer.draw(sim, .5).presented, true);
    const capture = renderer.getCaptureSource();
    const target = surface(1920, 1080, 'capture');
    manager.touringRidgeFrame = ridgeFrame(99999, '#ff0000');
    sim.heardTimeMs = 99999;
    events.length = 0;
    assert.equal(capture.drawCaptureFrame(target.getContext('2d'), 1920, 1080), true);
    assert.equal(manager.touringDancingDraw?.timeMs, 4567, 'capture cannot adopt a later simulation frame');
    assert.equal(manager.touringDancingDraw?.outputWidth, 1920);
    assert.equal(manager.touringDancingDraw?.outputHeight, 1080);
    assert.ok(events.some(e => e.label === 'capture' && e.color === baseFill));
    assert.equal(events.some(e => e.label === 'capture' && e.color === '#ff0000'), false);
  } finally { renderer.dispose(); }
});

test('the valley sky ridge is drawn over the pixel silhouettes before the reflection and retained for export', () => {
  const viewport = { width: 1408, height: 848 }, stage = { width: 1280, height: 720 };
  const music = { timeMs: 4567, seed: 317, kick: .8, groove: .9, baseColor: '#405766', airColor: '#718c9c' };
  const frame = prepareTouringSkyRidgeLayer(viewport, stage, music);
  assert.ok(frame.pts.every(p => p.y < p.shoreY && p.shoreY < viewport.height * .28));
  const calm = prepareTouringSkyRidgeLayer(viewport, stage, { ...music, kick: 0, groove: 0 });
  assert.notDeepEqual(calm.pts, frame.pts);
  const { renderer, sim, manager, events, surface } = fixture({ frame, cached: true });
  try {
    assert.equal(renderer.draw(sim, .5).presented, true);
    const native = events.findLastIndex(e => e.op === 'image' && e.source === 'native-or-layer');
    const ridge = events.findIndex((e, i) => i > native && e.label === 'output' && e.op === 'fill');
    const reflection = events.findIndex(e => e.op === 'reflection');
    assert.ok(native >= 0 && ridge > native && reflection > ridge);
    assert.equal(manager.touringDancingDraw?.placement, 'sky');
    assert.equal(manager.touringDancingDraw?.resolution, 'output');
    const capture = renderer.getCaptureSource();
    manager.touringRidgeFrame = prepareTouringSkyRidgeLayer(viewport, stage, { ...music, timeMs: 65000 });
    const target = surface(1920, 1080, 'capture');
    assert.equal(capture.drawCaptureFrame(target.getContext('2d'), 1920, 1080), true);
    assert.equal(manager.touringDancingDraw?.timeMs, music.timeMs);
    assert.equal(manager.touringDancingDraw?.outputWidth, 1920);
  } finally { renderer.dispose(); }
});

test('native fallback and non-Touring presentation never request a deferred cut or draw a stale ridge frame', () => {
  for (const options of [{ touring: false }, { sky: false }]) {
    const { renderer, sim, manager, events } = fixture(options);
    manager.highResolutionTouringRidge = true;
    try {
      assert.equal(renderer.draw(sim, .5).presented, true);
      assert.equal(events.find(e => e.op === 'inner').enabled, false);
      assert.equal(events.some(e => e.color === baseFill), false);
      assert.equal(manager.touringDancingDraw, undefined);
    } finally { renderer.dispose(); }
  }
});

test('a missing current ridge frame keeps the ordinary sky composite intact', () => {
  const { renderer, sim, manager, events } = fixture({ frame: null });
  try {
    assert.equal(renderer.draw(sim, .5).presented, true);
    assert.equal(events.filter(e => e.op === 'sky').length, 1);
    assert.equal(events.some(e => e.color === baseFill), false);
    assert.equal(manager.touringDancingDraw, undefined);
  } finally { renderer.dispose(); }
});

test('the direct terrain comparison resets a prior hybrid ridge capability', () => {
  const { renderer, sim, manager, events } = fixture();
  manager.world = { kind: 'alpine' };
  manager.highResolutionTouringRidge = true;
  renderer.rangePresentation = { enabled: true };
  renderer._requestedPresentation = { ...renderer._requestedPresentation, directTerrain: true };
  try {
    assert.equal(renderer.draw(sim, .5).presented, true);
    assert.equal(events.find(e => e.op === 'inner').enabled, false);
    assert.equal(events.some(e => e.color === baseFill), false);
  } finally { renderer.dispose(); }
});
