import test from 'node:test';
import assert from 'node:assert/strict';
import { Midio } from '../src/sim/Midio.js';
import { MidioPerformer } from '../src/sim/MidioPerformer.js';
import { TrioCastRenderer } from '../src/render/TrioCastRenderer.js';
import { drawMeshPart } from '../src/render/MeshDrawer.js';

test('another actor\'s larger scratch mesh cannot lift Midio off the screen', () => {
  const vertices = [];
  const context = new Proxy({ globalAlpha: 1,
    moveTo(x, y) { vertices.push({ x, y }); }, lineTo(x, y) { vertices.push({ x, y }); },
    createRadialGradient: () => ({ addColorStop() {} }) },
  { get: (target, key) => key in target ? target[key] : () => {} });
  const foreign = { vertices: Array.from({ length: 40 }, (_, i) => ({ x: i, y: 1000 })), edges: [] };
  drawMeshPart(context, foreign, [], {}, 180);
  const performer = { beatFlash: 0, goldFlash: 0, blinkScale: 1,
    modal: { energy: 1, displacementAt: () => 0 } };
  new TrioCastRenderer()._drawMidio(context, { midioDrawX: 563, midioY: 562,
    scaleX: 1, scaleY: 1, leanDeg: 0 }, performer, 12);
  assert.ok(vertices.length > 20);
  const top = Math.min(...vertices.map(p => p.y)), bottom = Math.max(...vertices.map(p => p.y));
  assert.ok(top > 300 && bottom < 562 && bottom - top > 100,
    `Midio's own vertices stay over his support: ${top}–${bottom}`);
});

// Check the rendered body throughout the move, rather than counting a draw
// call: a draw of a zero-height mesh was reporting Midio as present.
for (const type of ['backflip', 'doubleflip']) {
  test(`Midio remains a readable wireframe throughout a ${type}`, () => {
    const performer = new MidioPerformer(315);
    performer.trick = { type, jumpStartMs: 0, D: 1000 };
    performer._lastJumpStartMs = 0;
    performer._wasAirborne = true;
    const jump = { airborne: true, jumpStartMs: 0, D: 1000, lastLaunchVel: .9 };
    const renderer = new TrioCastRenderer();
    const points = [];
    const gradient = { addColorStop() {} };
    const context = new Proxy({ globalAlpha: 1,
      moveTo(x, y) { points.push({ x, y }); }, lineTo(x, y) { points.push({ x, y }); },
      createRadialGradient() { return gradient; } },
    { get: (target, key) => key in target ? target[key] : () => {} });
    for (let tick = 0; tick <= 120; tick++) {
      const timeMs = tick * 1000 / 120;
      const midio = new Midio();
      performer.update(timeMs, 1 / 120, midio, jump, { displayM: 1 });
      points.length = 0;
      renderer._drawMidio(context, { midioDrawX: 500, midioY: 450,
        scaleX: midio.scaleX, scaleY: midio.scaleY, leanDeg: midio.leanDeg },
      performer, timeMs / 1000);
      assert.ok(points.length > 20, `wire edges at ${timeMs} ms`);
      assert.ok(points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)));
      const width = Math.max(...points.map(p => p.x)) - Math.min(...points.map(p => p.x));
      const height = Math.max(...points.map(p => p.y)) - Math.min(...points.map(p => p.y));
      assert.ok(width > 20 && height > 20 && width * height > 1500,
        `readable silhouette at ${timeMs} ms: ${width.toFixed(2)} × ${height.toFixed(2)}`);
      assert.equal(midio.y, 0, 'the trick changes presentation, not physical jump height');
    }
  });
}
