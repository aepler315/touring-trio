import test from 'node:test';
import assert from 'node:assert/strict';
import { drawTouringForeground } from '../src/render/TouringForeground.js';

const fit = { x: 0, y: 0, width: 1280, height: 720 };

function render({ crossing = null, worldX = 200, quality = 0 } = {}) {
  const fills = [], calls = [];
  let path;
  const ctx = new Proxy({
    beginPath() { path = []; },
    moveTo(x, y) { path.push({ x, y }); },
    lineTo(x, y) { path.push({ x, y }); },
    fill() { fills.push({ style: this.fillStyle.stops ?? this.fillStyle, path }); },
    createLinearGradient() {
      return { stops: [], addColorStop(at, color) { this.stops.push([at, color]); } };
    },
  }, { get: (o, k) => k in o ? o[k] : (...args) => calls.push([k, ...args]) });
  const heightAt = x => x === 750 ? 569 : 600;
  const ground = { baseGroundY: 600, heightAt,
    supportPoints: (left, right) => [{ x: left, y: heightAt(left) },
      ...[725, 750, 775].filter(x => x > left && x < right).map(x => ({ x, y: heightAt(x) })),
      { x: right, y: heightAt(right) }],
    valleyFeatures(left, right) {
      assert.ok(left < 300 && right > 900);
      return {
        creeks: [{ start: 300, end: 520, center: 410, width: 220, kind: 'raft' }],
        ridges: [{ start: 600, end: 900, center: 750, height: 60,
          obstacles: [{ x: 750, width: 50, height: 31 }] }],
      };
    },
  };
  const sim = { touringTrio: true, stageW: fit.width, stageH: fit.height, groundField: ground,
    heardTimeMs: 6500, perf: { level: quality },
    trio: { ground, originX: 250, worldX: 222, valleyCrossing(x, time) {
      assert.equal(x, worldX);
      assert.equal(time, 6500);
      return crossing;
    } } };
  const cast = { draw() { calls.push(['cast', fills.length]); } };
  drawTouringForeground(ctx, fit, sim, cast, 0, { worldX });
  return { fills, calls };
}

test('the creek cuts through the physical bank while the dry lanes keep exact world support', () => {
  for (const quality of [0, 6]) {
    const { fills } = render({ quality });
    const bankSections = fills.filter(({ style }) => style?.[0]?.[1] === '#43554a');
    assert.equal(bankSections.length, 2, 'the creek must leave two banks');
    const dryLeft = bankSections[0].path, dryRight = bankSections[1].path;
    assert.ok(dryLeft.every(({ x }) => x <= 350));
    assert.ok(dryRight.every(({ x }) => x >= 570));
    assert.deepEqual(dryLeft[1], { x: 350, y: 600 });
    assert.deepEqual(dryRight[0], { x: 570, y: 600 });
    assert.ok(dryRight.some(({ x, y }) => x === 800 && y === 569));
    assert.ok(fills.some(({ path }) => path.some(({ x, y }) => x === 800 && y === 569)
      && path.some(({ x, y }) => x === 775 && y === 600)
      && path.some(({ x, y }) => x === 825 && y === 600)), 'the obstacle uses the contact curve');
  }
});

test('wooden raft and houseboat render at the same deck as their riders and only the houseboat has a cabin', () => {
  const crossing = { x: 457, deckY: 634, waterY: 646, width: 128, progress: .46 };
  const raft = render({ crossing: { ...crossing, kind: 'raft' } });
  const houseboat = render({ crossing: { ...crossing, kind: 'houseboat' } });
  for (const { fills, calls } of [raft, houseboat]) {
    assert.ok(fills.some(({ path }) => path.some(({ x, y }) => x > 380 && x < 540 && y === 634)),
      'the deck reaches the rider support');
    assert.ok(calls.some(([method, x, y]) => method === 'translate' && x === 457 && y === 646),
      'the vessel reflects around its local water line');
    assert.equal(calls.find(([name]) => name === 'cast')?.[1], fills.length, 'the cast draws over the vessel');
  }
  assert.equal(raft.fills.some(({ path }) => path.some(({ x, y }) => x > 380 && x < 540 && y < 606)), false);
  assert.ok(houseboat.fills.some(({ path }) => path.some(({ x, y }) => x > 380 && x < 540 && y < 606)),
    'the cabin is visibly taller than the raft');
  assert.deepEqual(render({ crossing: { ...crossing, kind: 'houseboat' } }), houseboat);
});
