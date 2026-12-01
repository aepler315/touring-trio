import test from 'node:test';
import assert from 'node:assert/strict';
import { drawTouringLandmarkTags } from '../src/render/TouringLandmarkTags.js';
import { SongBeatTransport } from '../src/sim/SongBeatTransport.js';

const tempoChange = new SongBeatTransport({ firstBarMs: 100, beatPeriodMs: 500,
  localTempo: [{ tMs: 1200, beatPeriodMs: 250 }] });
const creek = { kind: 'creek', name: 'Ruby Creek', center: 117.5 };
const ridge = { kind: 'ridge', name: 'Ruby Spur', center: 119, neighbor: 'Cottonwood Ridge' };
const route = { length: 1000, durationMs: 10000, landmarks: [creek, ridge] };
const fit = { x: 0, y: 0, width: 1280, height: 720 };

function render(timeMs, { touringRoute = route, songBeat = tempoChange, outputFit = fit,
  canvas = { width: 1280, height: 720 } } = {}) {
  const text = [];
  const ctx = new Proxy({
    canvas,
    measureText: name => ({ width: name.length * 8 }),
    fillText: (...args) => text.push(args),
  }, { get: (obj, key) => obj[key] ?? (() => {}) });
  const tags = drawTouringLandmarkTags(ctx, outputFit, { route: touringRoute, songBeat, timeMs, hue: 92 });
  return { text, tags };
}

test('crossing tags land on the next heard beat across a tempo change', () => {
  assert.deepEqual(render(1399).text, []);
  const first = render(1400);
  assert.deepEqual(first.tags.map(tag => [tag.name, tag.startMs]), [['Ruby Creek', 1400], ['Ruby Spur', 1400]]);
  assert.deepEqual(first.text.map(row => row[0]), ['Ruby Creek', 'Ruby Spur', 'Connects to Cottonwood Ridge']);
  assert.deepEqual(render(4300).text, []);
  assert.deepEqual(render(1400), first, 'seeking backwards reconstructs the same tags');
});

test('free time and a beat after the song use the physical crossing instead', () => {
  const freeTime = new SongBeatTransport({ firstBarMs: 100, beatPeriodMs: 500, freeTime: true });
  assert.deepEqual(render(1174, { songBeat: freeTime }).text, []);
  assert.equal(render(1175, { songBeat: freeTime }).tags[0].startMs, 1175);
  const late = { ...route, landmarks: [{ ...creek, center: 915 }], durationMs: 1000 };
  const slow = new SongBeatTransport({ firstBarMs: 100, beatPeriodMs: 4000 });
  assert.equal(render(915, { touringRoute: late, songBeat: slow }).tags[0].startMs, 915);
  assert.deepEqual(render(1400, { touringRoute: null }).text, []);
});

test('a short route uses a nearby earlier beat or the crossing before the landmark leaves frame', () => {
  const short = { length: 34_000, durationMs: 20_000, scale: 1,
    landmarks: [{ ...ridge, center: 20_450 }, { ...creek, center: 24_820 }] };
  const slow = new SongBeatTransport({ firstBarMs: 0, beatPeriodMs: 1000 });
  const options = { touringRoute: short, songBeat: slow };
  assert.equal(render(12_000, options).tags[0]?.startMs, 12_000);
  assert.ok(Math.abs(render(14_610, options).tags[0]?.startMs - 14_600) < 1e-9);
});

test('tags stay within the visible canvas when the stage is cover-cropped', () => {
  const canvas = { width: 400, height: 720 };
  const { text } = render(1480, { outputFit: { x: -440, y: 0, width: 1280, height: 720 }, canvas });
  assert.equal(text.length, 3);
  for (const [, x, y, maxWidth] of text) {
    assert.ok(x > 0 && x + maxWidth < canvas.width);
    assert.ok(y > 0 && y < canvas.height * .42);
  }
});
