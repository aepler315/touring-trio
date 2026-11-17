import test from 'node:test';
import assert from 'node:assert/strict';
import { TouringSkyMessages } from '../src/world/TouringSkyMessages.js';

function fixture() {
  const calls = [];
  const ctx = new Proxy({}, {
    get: (target, key) => key in target ? target[key] : (...args) => calls.push([key, ...args]),
  });
  return { ctx, calls };
}

test('secret star messages appear sparsely, with recognizable figures between them', () => {
  const sky = new TouringSkyMessages(315);
  let phrases = 0, figures = 0, blank = 0;
  for (let timeMs = 0; timeMs < 600000; timeMs += 1000) {
    const state = sky.stateAt(timeMs);
    if (!state.active) blank++;
    else if (state.phrase) phrases++;
    else if (state.symbol) figures++;
  }
  assert.ok(phrases > 0 && phrases < 60, 'phrases occupy less than ten percent of the song');
  assert.ok(figures > 0 && figures < 120);
  assert.ok(blank > 420, 'the ordinary starfield owns most frames');
});

test('seeded phrase choice, placement and heard-time reveal reconstruct after arbitrary seeks', () => {
  const sky = new TouringSkyMessages(315);
  const when = sky.firstStartMs + 9000;
  const a = fixture(), b = fixture();
  const state = sky.stateAt(when);
  sky.draw(a.ctx, { width: 1280, height: 720 }, { timeMs: when, night: 1 });
  sky.stateAt(900000);
  sky.draw(b.ctx, { width: 1280, height: 720 }, { timeMs: when, night: 1 });
  assert.deepEqual(sky.stateAt(when), state);
  assert.deepEqual(a.calls, b.calls);
  assert.deepEqual(new TouringSkyMessages(315).stateAt(when), state);
  const other = new TouringSkyMessages(316);
  assert.notDeepEqual(other.stateAt(other.firstStartMs + 9000), state);
});

test('star letters reveal as dots and faint strokes above mountains, with bounded draw cost', () => {
  const sky = new TouringSkyMessages(315), target = fixture();
  const size = { width: 1280, height: 720 };
  const when = sky.firstStartMs + 10000;
  const result = sky.draw(target.ctx, size, { timeMs: when, night: 1, melody: .5 });
  assert.ok(result.active); assert.ok(result.phrase);
  assert.ok(result.points > 15 && result.points <= 160);
  assert.ok(result.segments > 10 && result.segments <= 160);
  assert.equal(result.extraCanvasBytes, 0);
  assert.ok(target.calls.filter(c => c[0] === 'fill').length <= 6);
  assert.equal(target.calls.filter(c => c[0] === 'stroke').length, 2);
  for (const call of target.calls.filter(c => ['arc', 'moveTo', 'lineTo'].includes(c[0]))) {
    assert.ok(call[1] > size.width * .05 && call[1] < size.width * .95);
    assert.ok(call[2] > size.height * .08 && call[2] < size.height * .30);
  }
  assert.equal(result.constellations, 3);
  assert.equal(result.constellationStars, 19);
  assert.ok(!target.calls.some(c => ['fillText', 'strokeText', 'drawImage', 'getImageData'].includes(c[0])));
});

test('window onset is progressive, figures persist between messages, and sizing follows output', () => {
  const sky = new TouringSkyMessages(315);
  const early = fixture(), late = fixture(), twice = fixture(), blank = fixture();
  const viewport = { width: 1280, height: 720 };
  const onset = sky.draw(early.ctx, viewport, { timeMs: sky.firstStartMs + 1000 });
  const full = sky.draw(late.ctx, viewport, { timeMs: sky.firstStartMs + 9000 });
  sky.draw(twice.ctx, { width: 2560, height: 1440 }, { timeMs: sky.firstStartMs + 9000 });
  assert.ok(onset.points < full.points);
  const a = late.calls.filter(c => c[0] === 'arc'), b = twice.calls.filter(c => c[0] === 'arc');
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i++) {
    assert.equal(b[i][1], a[i][1] * 2); assert.equal(b[i][2], a[i][2] * 2);
  }
  assert.equal(sky.draw(blank.ctx, viewport, { timeMs: sky.firstStartMs + 40000 }).active, false);
  assert.equal(blank.calls.filter(c => c[0] === 'arc').length, 19);
  assert.equal(blank.calls.filter(c => c[0] === 'stroke').length, 1);
  assert.equal(sky.stateAt(NaN).active, false);
});

test('every cached discovery fits the cropped upper sky without frame-time randomness or resource work', () => {
  const sky = new TouringSkyMessages(3764424885);
  const viewport = { width: 1408, height: 848 };
  const original = Math.random;
  Math.random = () => assert.fail('no random decisions during drawing');
  try {
    for (let index = 0; index < 12; index++) {
      const { ctx, calls } = fixture();
      const result = sky.draw(ctx, viewport, { timeMs: sky.firstStartMs + index * 96000 + 10000, night: .8 });
      assert.ok(result.active); assert.equal(result.constellations, 3);
      assert.ok(result.phrase || result.symbol);
      for (const [, x, y] of calls.filter(c => c[0] === 'arc')) {
        assert.ok(x > 64 && x < 1408 - 64, 'inside horizontal overscan crop');
        assert.ok(y > 64 && y < 848 * .30, 'visible upper sky above the skyline');
      }
      assert.ok(!calls.some(c => ['createLinearGradient', 'createRadialGradient', 'drawImage', 'getImageData'].includes(c[0])));
    }
  } finally { Math.random = original; }
});

test('one hundred song seeds keep full star circles inside the scenic overscan crop', () => {
  const viewport = { width: 1408, height: 848 }, crop = 64;
  for (let seed = 1; seed <= 100; seed++) {
    const sky = new TouringSkyMessages(seed);
    for (let index = 0; index < 12; index++) {
      const { ctx, calls } = fixture();
      const timeMs = sky.firstStartMs + index * 96000 + 10000;
      sky.draw(ctx, viewport, { timeMs, night: 1 });
      for (const [, x, y, radius] of calls.filter(c => c[0] === 'arc')) {
        const label = `seed ${seed}, discovery ${index}, star (${x}, ${y})`;
        assert.ok(x - radius > crop && x + radius < viewport.width - crop, label);
        assert.ok(y - radius > crop && y + radius < viewport.height - crop, label);
      }
      // Bound the phrase's largest possible twinkle, not merely the
      // particular sine value at this full-reveal checkpoint.
      const window = sky.windows[index];
      if (window.phrase) {
        const halfWidth = Math.min(viewport.width * .145, viewport.height * .29);
        for (const node of window.nodes) {
          const y = window.cy * viewport.height + node.y * halfWidth * 1.55;
          const maxRadius = (.75 + .6 * node.weight + .10) * viewport.height / 720;
          assert.ok(y - maxRadius > crop, `maximum twinkle: seed ${seed}, discovery ${index}`);
        }
      }
    }
  }
});
