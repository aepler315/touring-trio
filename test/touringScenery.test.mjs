import test from 'node:test';
import assert from 'node:assert/strict';
import { drawTouringScenery } from '../src/render/TouringScenery.js';
import { PEND_OREILLE_VALLEY } from '../src/world/terrain/pendOreilleValley.js';

const stage = { width: 1280, height: 720 };

function renderScenery({ valley, print, worldX = 0 } = {}) {
  const strokes = [], stack = [];
  const ctx = new Proxy({
    mirrored: false,
    save() { stack.push(this.mirrored); },
    restore() { this.mirrored = stack.pop(); },
    scale(_x, y) { this.mirrored ||= y < 0; },
    createLinearGradient() { return { addColorStop() {} }; },
    beginPath() { this.moves = []; },
    moveTo(x) { this.moves.push({ startX: x, endX: x }); },
    lineTo(x) { this.moves.at(-1).endX = x; },
    stroke() {
      strokes.push({ width: this.lineWidth, hue: Number(/^hsl\(([\d.]+)/.exec(this.strokeStyle)?.[1]),
        mirrored: this.mirrored, moves: this.moves });
    },
  }, { get: (target, key) => key in target ? target[key] : () => {} });
  drawTouringScenery(ctx, stage, {
    biomes: { durationMs: 120000, touringBackdrop: valley && { valley } },
    heardTimeMs: 18000, songSeed: 123, touringPrint: () => print,
  }, worldX, { ...stage, scale: 1 });
  return strokes;
}

function crestHues(strokes, mirrored) {
  return strokes.filter(stroke => stroke.mirrored === mirrored && [.95, 1.14].includes(stroke.width))
    .map(stroke => stroke.hue);
}

test('surveyed and fallback depth bands reflect their distinct Songprint crest colors', () => {
  const bright = { tilt: 5, curve: -1, focus: .6, motion: 1, even: .2, odd: .1 };
  const dark = { tilt: .5, curve: -4, focus: .6, motion: 1, even: .2, odd: .1 };
  for (const valley of [PEND_OREILLE_VALLEY, undefined]) {
    const strokes = renderScenery({ valley, print: bright });
    const crests = crestHues(strokes, false);
    assert.equal(new Set(crests).size, 4, 'each depth band has its own hue');
    assert.ok(crests.every(Number.isFinite));
    assert.deepEqual(crestHues(strokes, true), crests, 'the reflected layers reuse their original crest colors');
    assert.notDeepEqual(crestHues(renderScenery({ valley, print: dark }), false), crests);
  }
});

test('the water grid advances with travel and its nearer ends move faster', () => {
  const grid = strokes => strokes.find(stroke => stroke.width === .58).moves;
  const opening = grid(renderScenery());
  const later = grid(renderScenery({ worldX: 27 }));
  assert.equal(opening.length, later.length);
  const center = Math.floor(opening.length / 2);
  const farTravel = opening[center].startX - later[center].startX;
  const nearTravel = opening[center].endX - later[center].endX;
  assert.ok(farTravel > 0, 'the grid follows the direction of the landscape');
  assert.ok(nearTravel > farTravel * 1.3, 'the near end overtakes the far end');
  assert.deepEqual(grid(renderScenery({ worldX: 27 })), later);
});
