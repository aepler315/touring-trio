import test from 'node:test';
import assert from 'node:assert/strict';
import { TouringGroundField } from '../src/world/TouringGroundField.js';
import { drawTouringForeground } from '../src/render/TouringForeground.js';

const W = 1280, H = 720, BASE = H * .84, ORIGIN = W * .34;
const steadyBands = { sample: band => band % 2 * 2 / 3, globalEnergy: () => .5 };

function fixture() {
  const ground = new TouringGroundField(BASE, { durationMs: 0, songSeed: 315 });
  for (let i = 0; i < 1440; i++) ground.update(i * 1000 / 120, 1 / 120, 0, steadyBands);
  const trio = { worldX: 0, originX: ORIGIN, ground,
    groundAt(x) { return ground.heightAt(this.worldX + x - this.originX); } };
  const sim = { touringTrio: true, trio, stageW: W, stageH: H,
    groundField: ground, stageAnchor: { groundY: BASE }, perf: { level: 0 } };
  const strokes = []; let path = [], transform;
  const ctx = new Proxy({ canvas: { width: W, height: H },
    createLinearGradient: () => ({ addColorStop() {} }),
    setTransform(...args) { transform = args; },
    beginPath() { path = []; }, moveTo(x, y) { path.push(['M', x, y]); },
    lineTo(x, y) { path.push(['L', x, y]); }, stroke() { strokes.push(path); } },
  { get: (o, k) => o[k] || (() => {}) });
  const draw = () => {
    strokes.length = 0;
    drawTouringForeground(ctx, { x: 0, y: 0, width: W, height: H }, sim, { draw() {} });
    return { transform, strokes };
  };
  return { ground, trio, sim, draw };
}

test('travelling across a 90px support boundary cannot jerk the entire foreground', () => {
  const { ground, trio, sim, draw } = fixture();
  let previous = null, maxSupportStep = 0, maxWholeFloorStep = 0;
  for (let frame = 0; frame < 240; frame++) {
    const timeMs = frame * 1000 / 60;
    trio.worldX = timeMs * .22;
    ground.update(12000 + timeMs, 1 / 60, trio.worldX, steadyBands);
    // A live actor's current support is allowed to vary. It cannot serve as
    // the origin of the fixed presentation camera or translate every point.
    sim.stageAnchor.groundY = ground.heightAt(trio.worldX);
    const { transform } = draw();
    const row = { support: trio.groundAt(ORIGIN), worldFloor: ground.heightAt(1300) + transform[5] };
    if (previous) {
      maxSupportStep = Math.max(maxSupportStep, Math.abs(row.support - previous.support));
      maxWholeFloorStep = Math.max(maxWholeFloorStep, Math.abs(row.worldFloor - previous.worldFloor));
    }
    previous = row;
  }
  assert.ok(maxSupportStep < 1, `20px slice contrasts must become a slope, got ${maxSupportStep}px/frame`);
  assert.ok(maxWholeFloorStep < 1e-6, `fixed world terrain jumped ${maxWholeFloorStep}px as the anchor crossed a slice`);
});

test('48px lattice wrapping retains the same travelling world columns', () => {
  const { trio, draw } = fixture();
  const visibleColumns = worldX => {
    trio.worldX = worldX;
    const { strokes } = draw();
    const columns = [];
    for (const path of strokes) for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      if (a[0] === 'M' && b[0] === 'L' && a[1] === b[1] && a[2] < H && b[2] === H) columns.push(a[1]);
    }
    return columns;
  };
  const before = visibleColumns(47.99), after = visibleColumns(48.01);
  for (let index = 2; index < 26; index++) {
    const a = 48 * index - 47.99, b = 48 * index - 48.01;
    assert.ok(before.some(x => Math.abs(x - a) < 1e-8), `missing column ${index} before wrap`);
    assert.ok(after.some(x => Math.abs(x - b) < 1e-8), `missing column ${index} after wrap`);
    assert.ok(Math.abs((b - a) + .02) < 1e-8);
  }
});

test('slate joints stay at their world positions when the lattice wraps', () => {
  const { trio, sim, draw } = fixture();
  const visibleJoints = worldX => {
    trio.worldX = worldX;
    const joints = new Map();
    for (const path of draw().strokes) for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      if (a[0] === 'M' && b[0] === 'L' && a[1] > 16 && b[1] < W - 16
        && b[1] - a[1] === 12 && b[2] > a[2]) joints.set(Math.round(a[1] + worldX), a[1]);
    }
    return joints;
  };
  for (const level of [0, 6]) {
    sim.perf.level = level;
    const before = visibleJoints(191.99), after = visibleJoints(192.01);
    assert.ok(before.size >= 5, 'the tread retains visible joints at both quality levels');
    assert.deepEqual([...after.keys()], [...before.keys()]);
    for (const [key, x] of before) assert.ok(Math.abs(after.get(key) - x + .02) < 1e-8);
  }
});

test('support is continuous immediately on either side of every retained source node', () => {
  const { ground } = fixture();
  for (const slice of ground.slices.slice(1, -1)) {
    for (const x of [slice.worldXStart, slice.worldXStart + ground.sliceWidth / 2]) {
      assert.ok(Math.abs(ground.heightAt(x - 1e-6) - ground.heightAt(x + 1e-6)) < 1e-5);
    }
  }
});
