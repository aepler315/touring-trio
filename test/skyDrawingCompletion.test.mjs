import test from 'node:test';
import assert from 'node:assert/strict';
import { SkyVoyage, VoyagePhase } from '../src/sim/SkyVoyage.js';
import { layoutTextPath } from '../src/world/LyricGlyph.js';

function start(recipe, hz = 120) {
  const v = new SkyVoyage(315);
  v.trigger(0, { x: 500, y: 500 }, 1280, 720);
  v._figureOrder = [recipe, { kind: 'thomas', scale: 1 }, { kind: 'thomas', scale: 1 }];
  let now = 0;
  while (v.phase !== VoyagePhase.DEEP_SPACE) { now += 1000 / hz; v.update(now, 1 / hz, .5); }
  return { v, now, hz };
}

function finish(state, onStep = () => {}) {
  let { v, now, hz } = state;
  for (let i = 0; !v.constellations.length && i < hz * 5; i++) {
    now += 1000 / hz; onStep(v, now); v.update(now, 1 / hz, .5);
  }
  assert.equal(v.constellations.length, 1, 'the first drawing finishes in its slot');
  return { v, now, figure: v.constellations[0] };
}

const recipes = [
  { kind: 'rose', rate: 1.25, k: 4, offset: .08 },
  { kind: 'lissajous', rate: 1.25, a: 9, b: 5, delta: .4, aspect: 1.2 },
  { kind: 'hypotrochoid', rate: 1.25, R: 9, r: 4, d: 4 },
  { kind: 'spiral', rate: 1.25, turns: 4, aspect: .8, dir: -1 },
  { kind: 'superformula', rate: 1.25, m: 5, n1: .5, n2: 2, n3: 11 },
  { kind: 'epicycle', rate: 1.25, terms: [{ r: 1, k: 1, s: 1 }, { r: .5, k: 7, s: -1 }] },
  { kind: 'harmonograph', rate: 1.25, a1: 2, a2: 5, b1: 3, b2: 7, mix: .4, p2: .3, p3: .8, p4: 1.7 },
];

for (const recipe of recipes) test(`${recipe.kind} finishes its full real cycle before the next figure`, () => {
  const { figure } = finish(start({ ...recipe, scale: 1, phase: .7 }));
  const stroke = figure.stroke || figure.points;
  assert.ok(stroke.length > 30 && stroke.length <= 2049);
  assert.ok(Math.hypot(stroke[0].x - stroke.at(-1).x, stroke[0].y - stroke.at(-1).y) < 1e-6,
    'completion reaches the natural endpoint instead of stamping a partial loop');
  assert.ok(figure.points.length <= 40, 'star anchors stay sparse independently of the stroke');
  for (let i = 1; i < stroke.length; i++) if (!stroke[i].gap) {
    assert.ok(Math.hypot(stroke[i].x - stroke[i - 1].x, stroke[i].y - stroke[i - 1].y) <= 28,
      'dense retained geometry has no dropped teleport-sized edges');
  }
});

test('text preserves every stroke, short pen lift and exact final endpoint', () => {
  const textPath = [{ x: -.5, y: -.5 }, { x: -.5, y: .5 },
    { x: -.45, y: -.5, gap: true }, { x: .5, y: -.5 },
    { x: .5, y: -.45, gap: true }, { x: .5, y: .5 }];
  const { v, figure } = finish(start({ kind: 'lyricText', scale: 1, textPath }));
  const stroke = figure.stroke || figure.points;
  assert.equal(stroke.filter(p => p.gap).length, 3, 'initial move plus both explicit pen lifts survive');
  assert.ok(Math.abs(stroke.at(-1).x - (v._station.x + 65)) < 1e-6);
  assert.ok(Math.abs(stroke.at(-1).y - (v._station.y + 65)) < 1e-6);
});

test('melody changes accent a drawing without replacing its geometry mid-stroke', () => {
  const recipe = { ...recipes[1], scale: 1, phase: .4 };
  const plain = finish(start(recipe)).figure;
  assert.ok(plain.stroke?.length > 30);
  const played = finish(start(recipe), (v, now) => v.onMelodyOnset({ pitch: Math.floor(now / 100) % 12 + 60, vel: 1 })).figure;
  assert.deepEqual(played.stroke, plain.stroke, 'the drawn recipe stays coherent while notes change');
});

test('return requests finish the current figure, then land without starting another', () => {
  const state = start({ ...recipes[0], scale: 1, phase: 0 });
  state.now += 1000; state.v.update(state.now, 1, .5);
  state.v.forceEnd(state.now);
  assert.equal(state.v.phase, VoyagePhase.DEEP_SPACE);
  const { v, now } = finish(state);
  assert.equal(v.phase, VoyagePhase.REENTRY);
  v.update(now + 700, .7, .5);
  assert.equal(v.phase, VoyagePhase.IDLE);
  assert.equal(v.constellations.length, 1);
});

test('a completed open attractor stays open and dense paths survive atlas handoff', () => {
  const { v, now, figure } = finish(start({ kind: 'thomas', scale: 1, attractorScale: 4.2 }));
  const stroke = figure.stroke || figure.points;
  assert.ok(Math.hypot(stroke[0].x - stroke.at(-1).x, stroke[0].y - stroke.at(-1).y) > 1);
  v.pruneConstellations(now + 15001);
  assert.deepEqual(v.atlas[0].stroke, figure.stroke);
});

test('fast figures retain their opening through low and high frame rates and repeat exactly', () => {
  const recipe = { ...recipes[2], scale: 1.18, phase: 1 };
  const a = finish(start(recipe, 30)).figure.stroke;
  const b = finish(start(recipe, 144)).figure.stroke;
  assert.ok(a?.length > 40);
  assert.deepEqual(a, b, 'frame sampling cannot drop the opening or change finished geometry');
  assert.deepEqual(finish(start(recipe, 30)).figure.stroke, a);
});

test('an over-budget text path uses an explicit complete bounded figure instead of joining skipped letters', () => {
  const { figure } = finish(start({ kind: 'lyricText', scale: 2.2, textPath: layoutTextPath('W'.repeat(500)) }));
  assert.equal(figure.fallback, 'authored-path-budget');
  assert.ok(figure.stroke.length <= 2049);
  assert.ok(Math.hypot(figure.stroke[0].x - figure.stroke.at(-1).x, figure.stroke[0].y - figure.stroke.at(-1).y) < 1e-6);
});

test('full-cycle extremes fit the station safety radius instead of clipping completed ink', () => {
  for (const seed of [17, 26, 38, 42, 100]) {
    const v = new SkyVoyage(seed);
    v.trigger(0, { x: 500, y: 500 }, 1280, 720);
    let now = 0;
    while (v.phase !== VoyagePhase.IDLE && now < 14000) {
      now += 1000 / 120; v.update(now, 1 / 120, .5);
      for (const p of v.drawingStroke || []) assert.ok(p.x >= 0 && p.x <= 1280 && p.y >= 0 && p.y <= 720,
        `seed ${seed} clips at ${p.x},${p.y}`);
    }
  }
});
