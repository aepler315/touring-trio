import test from 'node:test';
import assert from 'node:assert/strict';
import { drawTouringForeground } from '../src/render/TouringForeground.js';

const fit = { x: 0, y: 0, width: 1280, height: 720 };

function render({ crossing = null, worldX = 200, quality = 0, hue, fields = [], narrows = [], peakY = 569 } = {}) {
  const strokes = [], calls = [];
  let path;
  const ctx = new Proxy({
    beginPath() { path = []; },
    moveTo(x, y) { path.push({ x, y }); },
    lineTo(x, y) { path.push({ x, y }); },
    stroke() { strokes.push({ style: this.strokeStyle, path }); },
    createLinearGradient() {
      return { stops: [], addColorStop(at, color) { this.stops.push([at, color]); } };
    },
  }, { get: (o, k) => k in o ? o[k] : (...args) => calls.push([k, ...args]) });
  const heightAt = x => x === 750 ? peakY : 600;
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
        fields, narrows,
      };
    },
  };
  const sim = { touringTrio: true, stageW: fit.width, stageH: fit.height, groundField: ground,
    heardTimeMs: 6500, perf: { level: quality },
    ...(hue === undefined ? {} : { biomes: { touringWireHue: hue } }),
    trio: { ground, originX: 250, worldX: 222, valleyCrossing(x, time) {
      assert.equal(x, worldX);
      assert.equal(time, 6500);
      return crossing;
    } } };
  const cast = { draw() { calls.push(['cast', strokes.length]); } };
  drawTouringForeground(ctx, fit, sim, cast, 0, { worldX });
  return { strokes, calls };
}

test('crop rows and river hazards draw behind the physical bank without adding support', () => {
  const plain = render();
  const decorated = render({ fields: [{ start: 10, end: 235 }], narrows: [{ start: 600, end: 900 }] });
  const contact = ({ path }) => path[0]?.x === -96 && path[1]?.x === 350 && path[1]?.y === 600;
  const bank = decorated.strokes.findIndex(contact);
  const decorations = decorated.strokes.slice(0, bank);
  assert.deepEqual(decorated.strokes.slice(bank), plain.strokes.slice(plain.strokes.findIndex(contact)));
  assert.ok(decorations.some(({ path }) => path.length >= 14 && path.every(({ x, y }) => x < 320 && y < 600)),
    'parallel crop rows sit behind the dry bank');
  assert.ok(decorations.some(({ path }) => path.length >= 8 && path.every(({ x, y }) => x > 580 && y < 590)),
    'rock or driftwood facets sit in the river');
});

test('driftwood remains out in the water along a high bank', () => {
  const { strokes } = render({ hue: 196, peakY: 458, narrows: [{ start: 660, end: 885 }] });
  const driftwood = strokes.findLast(({ style }) => /^hsl\(165 84% 79%/.test(style));
  assert.ok(driftwood?.path.length > 7);
  assert.ok(driftwood.path.every(({ y }) => y > 405 && y < 458));
});

test('the creek cuts through the physical bank while the dry lanes keep exact world support', () => {
  for (const quality of [0, 6]) {
    const { strokes } = render({ quality });
    const dryLeft = strokes.find(({ path }) => path[0]?.x === -96 && path[1]?.x === 350 && path[1]?.y === 600)?.path;
    const dryRight = strokes.find(({ path }) => path[0]?.x === 570 && path[0]?.y === 600)?.path;
    assert.ok(dryLeft && dryRight, 'the creek must leave two banks');
    assert.ok(dryLeft.every(({ x }) => x <= 350));
    assert.ok(dryRight.every(({ x }) => x >= 570));
    assert.deepEqual(dryLeft[1], { x: 350, y: 600 });
    assert.deepEqual(dryRight[0], { x: 570, y: 600 });
    assert.ok(dryRight.some(({ x, y }) => x === 800 && y === 569));
    assert.ok(strokes.some(({ path }) => path.some(({ x, y }) => x === 800 && y === 569)
      && path.some(({ x, y }) => x === 775 && y === 600)
      && path.some(({ x, y }) => x === 825 && y === 600)), 'the obstacle uses the contact curve');
  }
});

test('the raft and houseboat mesh share the exact rider deck and only the houseboat has a cabin', () => {
  const crossing = { x: 457, deckY: 634, waterY: 646, width: 128, progress: .46 };
  const raft = render({ crossing: { ...crossing, kind: 'raft' } });
  const houseboat = render({ crossing: { ...crossing, kind: 'houseboat' } });
  const deck = path => path[0]?.x === 393 && path[0]?.y === 634
    && path[1]?.x === 521 && path[1]?.y === 634;
  for (const { strokes, calls } of [raft, houseboat]) {
    assert.ok(strokes.some(({ path }) => deck(path)), 'the deck reaches the rider support');
    assert.ok(strokes.filter(({ path }) => deck(path)).every(({ path }) => path.length <= 9),
      'the vessel reads as a simple hull and cabin silhouette');
    assert.equal(calls.filter(([method]) => method === 'quadraticCurveTo').length, 1,
      'one wake marks the crossing');
    assert.ok(calls.some(([method, x, y]) => method === 'translate' && x === 457 && y === 646),
      'the vessel reflects around its local water line');
    assert.equal(calls.find(([name]) => name === 'cast')?.[1], strokes.length, 'the cast draws over the vessel');
  }
  assert.equal(raft.strokes.some(({ path }) => deck(path) && path.some(({ y }) => y < 606)), false);
  assert.ok(houseboat.strokes.some(({ path }) => deck(path) && path.some(({ y }) => y < 606)),
    'the cabin is visibly taller than the raft');
  assert.deepEqual(render({ crossing: { ...crossing, kind: 'houseboat' } }), houseboat);
});

test('a crossing vessel’s deck glow follows the scene hue', () => {
  const crossing = { kind: 'houseboat', x: 457, deckY: 634, waterY: 646, width: 128 };
  for (const hue of [42, 285]) {
    const { strokes } = render({ crossing, hue });
    const deck = strokes.filter(({ path }) => path[0]?.x === 393 && path[0]?.y === 634
      && path[1]?.x === 521 && path[1]?.y === 634);
    assert.ok(deck.filter(({ style }) => new RegExp(`^hsl\\(${hue}[ ,]`).test(style)).length >= 2);
  }
});
