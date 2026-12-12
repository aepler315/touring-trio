// The touring backdrop is read off the song's Songprint: range, framing and
// light are continuous functions of the audio, with no hash. Checked on
// synthesised songs where "same recording", "same song, other recording" and
// "other song" are known exactly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { synthSong, CHARTS, TAKES } from './helpers/songprintSynth.js';
import { resample } from '../src/audio/songprint/dsp.js';
import { songprintDepthPalette, TOURING_WIRE_HUE } from '../src/render/TouringWireframe.js';
import {
  backdropPrint, isBackdropPrint, snapshotBackdropPrint, BACKDROP_PRINT_VERSION,
} from '../src/audio/songprint/backdropPrint.js';
import {
  TOURING_RANGES, RUGGED_ORDER, PRINT_CUTS, selectTouringRangeForPrint, touringRangeRouteForPrint,
} from '../src/world/TouringRangeCatalog.js';
import {
  createTouringRange, loadTouringRangeForPrint, rangePanAt,
} from '../src/world/TouringRangeBackdrop.js';
import { touringToneCast, touringScenicProfile, touringWaterPalette, TONE_CAST_MAX } from '../src/world/TouringAtmosphere.js';
import { prepareTouringTerrain } from '../src/world/TouringScene.js';
import { packBundle, unpackBundle } from '../src/audio/AnalysisBundle.js';
import { attachSongprint, songprintOf, songprintOffThread, monoMix } from '../src/audio/SongprintWorkerClient.js';
import { adoptAudioSessionAnalysis } from '../src/audio/AudioSessionIdentity.js';
import { EnergyCurves } from '../src/audio/EnergyCurves.js';

const RATE = 22050;
const SHAPE = ['focus', 'even', 'odd', 'motion'];
const audio = {
  lantern: synthSong(CHARTS.lantern, TAKES.studio, RATE),
  lanternBright: synthSong(CHARTS.lantern, { ...TAKES.studio, harmonics: 14, rolloff: 0.7 }, RATE),
  lanternUp3: synthSong(CHARTS.lantern, { ...TAKES.studio, transpose: 3 }, RATE),
  ember: synthSong(CHARTS.ember, TAKES.studio, RATE),
};
const print = Object.fromEntries(Object.entries(audio).map(([k, v]) => [k, backdropPrint([v], RATE)]));
const shapeGap = (a, b) => Math.max(...SHAPE.map(k => Math.abs(a[k] - b[k])));
const routeGap = (a, b) => {
  const r = touringRangeRouteForPrint(a), s = touringRangeRouteForPrint(b);
  return Math.max(Math.abs(r.spanFrac - s.spanFrac), Math.abs(r.fromFrac - s.fromFrac), Math.abs(r.toFrac - s.toFrac));
};
const castGap = (a, b) => {
  const c = touringToneCast(a), d = touringToneCast(b);
  return Math.hypot(c.da - d.da, c.db - d.db);
};
const hueGap = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

test('the same recording always gives the same backdrop print, Float32-exact', () => {
  const again = backdropPrint([audio.lantern], RATE);
  assert.deepEqual(again, print.lantern);
  assert.ok(Object.isFrozen(again));
  assert.equal(again.version, BACKDROP_PRINT_VERSION);
  for (const value of Object.values(again)) assert.equal(Math.fround(value), value);
  assert.ok(isBackdropPrint(again));
});

test('volume, sample rate and lead-in silence do not move range, framing or light', () => {
  const variants = {
    quiet: backdropPrint([audio.lantern.map(v => v * 0.2)], RATE),
    rate48k: backdropPrint([resample(audio.lantern, RATE, 48000)], 48000),
    leadIn: (() => { const padded = new Float32Array(audio.lantern.length + 7777); padded.set(audio.lantern, 7777); return backdropPrint([padded], RATE); })(),
  };
  for (const [name, p] of Object.entries(variants)) {
    assert.equal(selectTouringRangeForPrint(p).id, selectTouringRangeForPrint(print.lantern).id, name);
    assert.ok(shapeGap(p, print.lantern) < 0.02, `${name}: shape moved ${shapeGap(p, print.lantern)}`);
    assert.ok(routeGap(p, print.lantern) < 2e-3, `${name}: route moved ${routeGap(p, print.lantern)}`);
    assert.ok(castGap(p, print.lantern) < 2e-3, `${name}: light moved ${castGap(p, print.lantern)}`);
  }
});

test('another recording of a song keeps its range and changes its light', () => {
  // Same chart, other instrument tone (brighter, more harmonics).
  assert.equal(selectTouringRangeForPrint(print.lanternBright).id, selectTouringRangeForPrint(print.lantern).id);
  assert.ok(shapeGap(print.lanternBright, print.lantern) < 0.5);
  // A dark take warms the light, a bright one cools it: well past the visible step.
  assert.ok(touringToneCast(print.lantern).db > 0 && touringToneCast(print.lanternBright).db < 0);
  assert.ok(castGap(print.lanternBright, print.lantern) > 0.03);
});

test('Songprint changes the color of each depth band while keeping the bands distinct', () => {
  const studio = songprintDepthPalette(print.lantern);
  const bright = songprintDepthPalette(print.lanternBright);
  assert.deepEqual(songprintDepthPalette(snapshotBackdropPrint(print.lantern)), studio);
  for (const palette of [studio, bright]) {
    assert.ok(hueGap(palette.far.crestHue, palette.near.crestHue) >= 24);
    assert.ok(hueGap(palette.near.crestHue, palette.foothills.crestHue) >= 24);
    assert.ok(palette.far.saturation < palette.near.saturation);
    assert.ok(palette.far.crestLight < palette.near.crestLight);
  }
  for (const layer of ['far', 'near', 'foothills', 'ridge']) {
    assert.ok(hueGap(studio[layer].crestHue, bright[layer].crestHue) > 12);
    assert.ok(hueGap(studio[layer].crestHue, studio[layer].bodyHue) >= 5);
    assert.ok(studio[layer].webLight < studio[layer].crestLight);
  }
});

test('unavailable Songprint keeps a separated cyan-based depth palette', () => {
  const fallback = songprintDepthPalette(null);
  assert.equal(fallback.hue, TOURING_WIRE_HUE);
  assert.deepEqual(songprintDepthPalette({ tilt: Infinity, curve: 0 }), fallback);
  assert.ok(hueGap(fallback.far.crestHue, fallback.near.crestHue) >= 24);
  assert.ok(hueGap(fallback.near.crestHue, fallback.foothills.crestHue) >= 24);
});

test('transposing a song keeps its range: the outline is turned by its own tonal centre', () => {
  assert.equal(selectTouringRangeForPrint(print.lanternUp3).id, selectTouringRangeForPrint(print.lantern).id);
  assert.ok(shapeGap(print.lanternUp3, print.lantern) < 0.5);
});

test('a song with different harmony gets a different range', () => {
  assert.notEqual(selectTouringRangeForPrint(print.ember).id, selectTouringRangeForPrint(print.lantern).id);
  assert.ok(Math.abs(print.ember.focus - print.lantern.focus) > 1);
});

test('the range order is measured ruggedness of each painted crest, broad to jagged', async () => {
  assert.deepEqual([...RUGGED_ORDER].sort(), TOURING_RANGES.map(r => r.id).sort());
  const rugged = [];
  for (const id of RUGGED_ORDER) {
    const descriptor = TOURING_RANGES.find(r => r.id === id);
    const { relief } = createTouringRange((await descriptor.load()).default, descriptor);
    let tv = 0;
    for (let i = 1; i < relief.length; i++) tv += Math.abs(relief[i] - relief[i - 1]);
    rugged.push(tv / relief.length);
  }
  for (let i = 1; i < rugged.length; i++) assert.ok(rugged[i] > rugged[i - 1], `${RUGGED_ORDER[i]} is more rugged than ${RUGGED_ORDER[i - 1]}`);
});

test('firm harmony gets a broad massif, wandering harmony jagged peaks, and all six are reachable', () => {
  const seen = new Set();
  for (const focus of [-2, -.5, 0, .3, .6, 2]) for (const even of [-1, 1]) {
    seen.add(selectTouringRangeForPrint({ focus, even }).id);
  }
  assert.equal(seen.size, 6);
  assert.equal(selectTouringRangeForPrint({ focus: 2, even: -1 }).id, 'alaska-range');
  assert.equal(selectTouringRangeForPrint({ focus: -2, even: 1 }).id, 'tetons');
  // The cuts are the only places the pick can change.
  const at = (focus, even) => selectTouringRangeForPrint({ focus, even }).id;
  assert.equal(at(PRINT_CUTS.focus[0] - 1e-6, 0), at(-1.5, 0));
  assert.equal(at(PRINT_CUTS.focus[1] + 1e-6, 0), at(1.5, 0));
});

test('the print route is bounded, always forward and continuous in the print', () => {
  let previous = null;
  for (let z = -4; z <= 4; z += 0.01) {
    const route = touringRangeRouteForPrint({ focus: 0, even: z, odd: -z, motion: z / 2 });
    assert.ok(Object.isFrozen(route));
    assert.equal(route.direction, 'forward');
    assert.ok(route.spanFrac >= .32 && route.spanFrac <= .4);
    assert.ok(route.fromFrac >= 0 && route.fromFrac <= .15);
    assert.ok(route.toFrac >= .85 && route.toFrac <= 1);
    if (previous) {
      for (const k of ['spanFrac', 'fromFrac', 'toFrac']) assert.ok(Math.abs(route[k] - previous[k]) < 2e-3, `${k} jumps at ${z}`);
    }
    previous = route;
    const range = { units: new Float32Array(1500), route };
    let last = -Infinity;
    for (let t = 0; t <= 100000; t += 10000) {
      const { start } = rangePanAt(range, t, 100000);
      assert.ok(start > last); last = start;
    }
  }
});

test('the light cast is small, bounded and reaches sky, rock, water and nothing without a print', () => {
  for (const tilt of [-40, -5, 2.9, 10, 40]) for (const curve of [-40, -1.7, 30]) {
    const cast = touringToneCast({ tilt, curve });
    assert.ok(Math.abs(cast.db) <= TONE_CAST_MAX.warm + 1e-12);
    assert.ok(Math.abs(cast.da) <= TONE_CAST_MAX.rose + TONE_CAST_MAX.warm * .25 + 1e-12);
  }
  assert.deepEqual(touringToneCast({ tilt: 2.729, curve: -2.490 }), { da: 0, db: 0 });
  assert.equal(touringToneCast(null), null);
  const cast = touringToneCast(print.lantern);
  const plain = touringScenicProfile({}, .3), lit = touringScenicProfile({}, .3, cast);
  assert.notDeepEqual(lit.sky, plain.sky);
  assert.notEqual(lit.silhouette, plain.silhouette);
  assert.notDeepEqual(touringWaterPalette(.3, cast), touringWaterPalette(.3));
  assert.deepEqual(touringScenicProfile({}, .3, null), plain);
  // Memoised per cast: repeated frames reuse the shifted palette.
  assert.deepEqual(touringScenicProfile({}, .3, cast).sky, lit.sky);
});

test('the print loader takes its chosen range and carries route, light and credit', async () => {
  const chosen = selectTouringRangeForPrint(print.lantern), module = await chosen.load(), calls = [];
  const range = await loadTouringRangeForPrint(print.lantern, async descriptor => { calls.push(descriptor.id); return module; });
  assert.deepEqual(calls, [chosen.id]);
  assert.equal(range.id, chosen.id);
  assert.deepEqual(range.route, touringRangeRouteForPrint(print.lantern));
  assert.deepEqual(range.tone, touringToneCast(print.lantern));
  assert.match(range.caption.stats, /Songprint/);
  assert.equal(range.caption.credit, createTouringRange(module.default, chosen).caption.credit);
  assert.equal(await loadTouringRangeForPrint(null), null);
  assert.equal(await loadTouringRangeForPrint({ ...print.lantern, focus: NaN }), null);
  assert.equal(await loadTouringRangeForPrint(print.lantern, async () => { throw Error('denied'); }), null);
});

test('terrain preparation uses the print, falls back to the seed, and bounds a slow print only when live', async () => {
  const fromPrint = await prepareTouringTerrain(() => null, true, undefined, 7, print.ember);
  assert.equal(fromPrint.touringBackdrop.id, selectTouringRangeForPrint(print.ember).id);
  assert.ok(fromPrint.touringBackdrop.tone);
  const viaPromise = await prepareTouringTerrain(() => null, true, undefined, 7, Promise.resolve(print.ember));
  assert.equal(viaPromise.touringBackdrop.id, fromPrint.touringBackdrop.id);
  const seeded = await prepareTouringTerrain(() => null, true, undefined, 7, null);
  assert.equal(seeded.touringBackdrop.tone, undefined, 'no print: the seeded pick, natural light');
  const unmeasurable = await prepareTouringTerrain(() => null, true, undefined, 7, Promise.resolve(null));
  assert.equal(unmeasurable.touringBackdrop.id, seeded.touringBackdrop.id);
  const slow = new Promise(resolve => setTimeout(() => resolve(print.ember), 60));
  const live = await prepareTouringTerrain(() => null, true, undefined, 7, slow, { printWaitMs: 5 });
  assert.equal(live.touringBackdrop.id, seeded.touringBackdrop.id);
  const exported = await prepareTouringTerrain(() => null, true, undefined, 7, slow, { printWaitMs: Infinity });
  assert.equal(exported.touringBackdrop.id, fromPrint.touringBackdrop.id);
});

test('a song restored from the analysis cache keeps the exact print', () => {
  const durationMs = 4000;
  const data = {
    durationMs, bpm: 120, beatPeriodMs: 500, confidence: .9, freeTime: false,
    energyCurves: new EnergyCurves(durationMs), timeline: [], barGrid: null, structure: null,
    analysis: null, songprint: print.lantern,
  };
  const restored = unpackBundle(packBundle(data, { fingerprint: null, name: 'song' }));
  assert.ok(restored, 'bundle round-trips');
  assert.deepEqual(restored.songprint, snapshotBackdropPrint(print.lantern));
  assert.equal(selectTouringRangeForPrint(restored.songprint).id, selectTouringRangeForPrint(print.lantern).id);
  assert.deepEqual(touringRangeRouteForPrint(restored.songprint), touringRangeRouteForPrint(print.lantern));
  const without = unpackBundle(packBundle({ ...data, songprint: { nonsense: true } }, { fingerprint: null, name: 'song' }));
  assert.equal('songprint' in without, false, 'an invalid print is omitted, never written over a measured one');
});

test('a measured print lands on the song and survives the whole-song hand-off', async () => {
  const data = {};
  attachSongprint(data, Promise.resolve(print.ember));
  assert.equal(data.songprint, null);
  assert.ok(songprintOf(data) instanceof Promise);
  assert.deepEqual(await data.songprintReady, print.ember);
  assert.equal(songprintOf(data), data.songprint);
  const cached = { songprint: print.lantern };
  attachSongprint(cached, Promise.resolve(print.ember));
  assert.deepEqual(await cached.songprintReady, print.lantern, 'a cached print wins over a re-measurement');
  const failed = {};
  attachSongprint(failed, Promise.reject(Error('worker died')));
  assert.equal(await failed.songprintReady, null);
  const full = { durationMs: 1000, timeline: [], energyCurves: new EnergyCurves(1000) };
  adoptAudioSessionAnalysis(data, full);
  assert.deepEqual(data.songprint, print.ember);
});

test('the off-thread client equals backdropPrint, and never rejects', async () => {
  const left = audio.ember, right = audio.ember.map(v => -0.5 * v);
  const buffer = { length: left.length, numberOfChannels: 2, sampleRate: RATE, getChannelData: c => (c ? right : left) };
  const mono = monoMix(buffer);
  assert.deepEqual(await songprintOffThread(buffer), backdropPrint([mono], RATE));
  assert.equal(await songprintOffThread({ length: 0, numberOfChannels: 0 }), null);
  const controller = new AbortController(); controller.abort();
  assert.equal(await songprintOffThread(buffer, { signal: controller.signal }), null);
  const silent = new Float32Array(RATE * 4);
  assert.equal(await songprintOffThread({ length: silent.length, numberOfChannels: 1, sampleRate: RATE, getChannelData: () => silent }), null);
});
