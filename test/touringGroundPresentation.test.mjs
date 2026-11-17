import test from 'node:test';
import assert from 'node:assert/strict';
import { drawTouringForeground, touringStageContour } from '../src/render/TouringForeground.js';
import { TrioCastRenderer } from '../src/render/TrioCastRenderer.js';
import { TouringGroundField } from '../src/world/TouringGroundField.js';

test('the visible support uses the same exact curve at the interpolated travel coordinate', () => {
  const ground = new TouringGroundField(610);
  ground.slices = [{ worldXStart: 0, offset: 0 }, { worldXStart: 90, offset: 20 },
    { worldXStart: 180, offset: -10 }, { worldXStart: 270, offset: 0 }];
  const trio = { ground, worldX: 100, originX: 30,
    groundAt: x => ground.heightAt(100 + x - 30) };
  const worldX = 98.5;
  const contour = touringStageContour(trio, 0, 260, worldX);
  for (let x = 0; x <= 260; x += .5) {
    const i = Math.max(0, contour.findLastIndex(p => p.x <= x));
    const a = contour[i], b = contour[Math.min(i + 1, contour.length - 1)];
    const y = a.y + (b.x > a.x ? (b.y - a.y) * (x - a.x) / (b.x - a.x) : 0);
    assert.ok(Math.abs(y - ground.heightAt(worldX + x - trio.originX)) < 1e-9,
      `the drawn line is the physical support at screen ${x}`);
  }
});

test('presentation forwards interpolated travel without changing physics or recentering the stage', () => {
  const ground = new TouringGroundField(610), options = [], matrices = [];
  ground.slices = [{ worldXStart: 0, offset: 0 }, { worldXStart: 90, offset: 20 }];
  const trio = { worldX: 100, originX: 30, ground,
    groundAt: x => ground.heightAt(100 + x - 30) };
  const sim = { touringTrio: true, trio, groundField: ground,
    stageW: 1280, stageH: 720, stageAnchor: { groundY: 630 }, perf: { level: 0 } };
  const ctx = new Proxy({ setTransform(...args) { matrices.push(args); },
    createLinearGradient: () => ({ addColorStop() {} }) },
  { get: (target, key) => key in target ? target[key] : () => {} });
  const cast = { draw(_ctx, _sim, _particles, presentation) { options.push(presentation); } };
  const fit = { x: 0, y: 0, width: 1280, height: 720 };
  drawTouringForeground(ctx, fit, sim, cast, 1, { worldX: 98.5 });
  assert.equal(options[0].worldX, 98.5);
  const first = matrices.at(-1);
  sim.stageAnchor.groundY = 615;
  drawTouringForeground(ctx, fit, sim, cast, 1, { worldX: 99 });
  assert.deepEqual(matrices.at(-1), first, 'local support cannot translate the whole floor');
  assert.equal(first[5], 720 * .84 - ground.baseGroundY);
  assert.equal(trio.worldX, 100, 'drawing cannot advance fixed-tick physics');
});

test('rendered bodies and contact shadows follow the same interpolated support without pose mutation', () => {
  const heightAt = x => 600 + x * .1 + x * x * .0001;
  const ground = { heightAt }, worldX = 100, renderWorldX = 98.5, originX = 30;
  const support = (at, x) => heightAt(at + x - originX);
  const draws = [], shadows = [];
  let dy = 0; const stack = [];
  const ctx = { save() { stack.push(dy); }, restore() { dy = stack.pop(); }, translate(_x, y) { dy += y; } };
  const midio = { screenX: 400, groundY: support(worldX, 400), y: 18, halfWidth: 23 };
  const broshi = { renderX: 700, groundY: support(worldX, 700), hopY: 6, shadowWidthPx: 60,
    burrow: { depth: 0 }, draw() { draws.push(['broshi', this.groundY - this.hopY + dy]); } };
  const midasus = { p: { x: 900, y: 450 }, yFloor: 610, shadowWidthPx: 30,
    voyage: { depth: 0, phase: 'IDLE', active: false }, draw() { draws.push(['midasus', this.p.y + dy]); } };
  const trio = { worldX, originX, ground, midio, broshi, midasus, clockMs: 1000,
    pose: () => ({ worldX, originX, midioDrawX: midio.screenX, midioY: midio.groundY - midio.y }),
    groundAt: x => support(worldX, x) };
  const sim = { trio, touringTrio: true, heardTimeMs: 1000,
    perf: { rimLightEnabled: false, contactShadowsEnabled: true }, songBeat: { snapshotAt: () => ({ freeTime: true }) } };
  const renderer = new TrioCastRenderer();
  renderer._drawMidio = (_ctx, pose) => draws.push(['midio', pose.midioY + dy]);
  renderer._drawContactShadow = (_ctx, shadow) => shadows.push({ x: shadow.cx, y: shadow.cy + dy });
  const before = { midio: { ...midio }, broshiY: broshi.groundY, midasus: { ...midasus.p }, worldX };
  renderer.draw(ctx, sim, 1, { worldX: renderWorldX });
  for (const [name, x, lift] of [['midio', midio.screenX, midio.y], ['broshi', broshi.renderX, broshi.hopY]]) {
    assert.ok(Math.abs(draws.find(d => d[0] === name)[1] - (support(renderWorldX, x) - lift)) < 1e-9);
    assert.ok(Math.abs(shadows.find(s => s.x === x).y - support(renderWorldX, x)) < 1e-9);
  }
  assert.equal(draws.find(d => d[0] === 'midasus')[1], midasus.p.y, 'free flight stays in its own sky coordinates');
  assert.ok(Math.abs(shadows.find(s => s.x === midasus.p.x).y - support(renderWorldX, midasus.p.x)) < 1e-9);
  assert.deepEqual({ midio: { ...midio }, broshiY: broshi.groundY, midasus: { ...midasus.p }, worldX: trio.worldX }, before);
  assert.equal(dy, 0);
});
