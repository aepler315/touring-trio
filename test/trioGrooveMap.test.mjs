// Groove Lock M3: kit-to-body mapping, swing and the Broshi touchdown A/B
// (GrooveMap part 2, GrooveKit). While the grid is live the bodies groove
// between the hits: Midio sways across the bar and nods on the backbeat,
// Broshi's tail, trot and roll ride the beat, Midasus banks on it and her
// tips twinkle on the hats. Off the grid every term is today's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TrioPerformance } from '../src/sim/TrioPerformance.js';
import { swingPhase, swingRatio, SWING_STRAIGHT_BELOW } from '../src/sim/GrooveMap.js';
import { MidioPerformer } from '../src/sim/MidioPerformer.js';
import { broshiHopHeightMul, TOUCHDOWN_MAX_RISE_MS } from '../src/sim/Broshi.js';
import { ParamBus } from '../src/core/ParamBus.js';
import { Lane } from '../src/core/Casting.js';
import { gridSong } from '../src/eval/TrioSyncFixtures.js';
import { trioSongInputs } from '../src/eval/TrioSyncScore.js';
import { mulberry32 } from '../src/utils/math.js';

const STEP = 1000 / 120;
const TWO_PI = Math.PI * 2;
const trioFor = (song, options = {}) => new TrioPerformance({ ...song, paramBus: new ParamBus(), ...options });

/** Everything M3 moves, plus the ensemble clock, for one step. */
function m3State(trio) {
  const m = trio.midio, p = trio.performer, b = trio.broshi, f = trio.midasus, en = trio.ensemble;
  return [m.leanDeg, m.scaleX, m.scaleY, m.y, p.nodEnv, p.squint, trio.gaze.openness,
    b.tailAngle, b.bodyRoll, b.hopY, b.neckAngle, b.jawOpen, b.squashY, b._hop ? b._hop.anchorMs : null,
    f.bank, f.bankBeat, f._hatIdx, f.p.x, f.p.y,
    en.theta[0], en.theta[1], en.theta[2], en.naturalPeriodMs, trio.grid ? trio.grid.pullConfidence : null];
}

function m3Trajectory(song, options = {}, toMs = song.durationMs) {
  const trio = trioFor(song, options);
  const rows = [];
  // Without the grid's own pull confidence: reactive builds no grid at all.
  for (let k = 1; k * STEP <= toMs + 1e-6; k++) { trio.update(k * STEP); rows.push(m3State(trio).slice(0, -1)); }
  trio.dispose();
  return JSON.stringify(rows);
}

test('swing: a shuffle at .66 reads r = .66 +- .02; straight eighths and no hats read exactly .5', () => {
  const liveSwing = (song) => {
    const kit = trioFor(song).kit;
    return [...kit.beatSwing].filter((_, i) => kit.beatPos[i] >= 0);
  };
  const shuffle = liveSwing(trioSongInputs(gridSong({ bpm: 120, bars: 32, hatPhase: .66 })));
  assert.ok(shuffle.length > 100);
  const near = shuffle.filter(r => Math.abs(r - .66) <= .02).length;
  assert.ok(near / shuffle.length >= .9, `shuffle: ${near}/${shuffle.length} beats at .66 +- .02`);
  for (const r of liveSwing(trioSongInputs(gridSong({ bpm: 120, bars: 32 })))) assert.equal(r, .5, 'straight eighths');
  for (const r of liveSwing(trioSongInputs(gridSong({ bpm: 120, bars: 32, hats: false })))) assert.equal(r, .5, 'no hats');
  // The ratio itself: too few onsets, a wide spread, the clamp and the
  // straight dead band all read .5 or the bound.
  assert.equal(swingRatio(new Array(11).fill(.66)), .5, 'fewer than 12 onsets');
  assert.equal(swingRatio([...new Array(6).fill(.55), ...new Array(6).fill(.75)]), .5, 'IQR >= .08');
  assert.equal(swingRatio(new Array(12).fill(.79)), .70, 'clamped to .70');
  assert.equal(swingRatio(new Array(12).fill(.66), .6), .6, 'off-beat floor');
  assert.equal(swingRatio(new Array(12).fill(SWING_STRAIGHT_BELOW - .01)), .5, 'straight dead band');
  // swingPhase reshapes timing only: r = .5 is the identity, and the swung
  // "and" maps to half a beat.
  for (const u of [0, .1, .37, .5, .8, .99]) assert.equal(swingPhase(u, .5), u);
  assert.equal(swingPhase(.66, .66), .5);
  assert.equal(swingPhase(0, .66), 0);
});

/** Midio's lean at bar phase b with everything else held (grounded, theta
 * on the beat, calm 0, no nod): lean(b) - lean(0) is the bar sway alone. */
function swayAt(barPhase01, numerator, intensity = .5) {
  const lean = (b) => {
    const p = new MidioPerformer(4242);
    const midio = { leanDeg: 0, scaleX: 1, scaleY: 1, y: 0 };
    const jump = { airborne: false, beatPeriodMs: 500, jumpStartMs: 0, lastLaunchVel: 0, D: 600 };
    const kit = { nodTimes: new Float64Array(0), nodVel: new Float64Array(0) };
    const bar = { phase01: 0, barPhase01: b, pos: 0, posNear: 0, numerator, intensity, swing: .5, downbeatConfidence: .8 };
    p.update(10000, STEP / 1000, midio, jump, { displayM: 1 }, 0, { phase: () => 0 }, null, null, { bar, kit, nodIdx: 0 });
    return midio.leanDeg;
  };
  return lean(barPhase01) - lean(0);
}

test('the bar sway: once a bar in a waltz (down-up-up), once every two beats in 4/4', () => {
  const amp = 2 + 7 * .5;
  // 3/4: one sway per bar, peaking a quarter of the way through it.
  assert.ok(Math.abs(swayAt(.25, 3) - amp) < 1e-9 && Math.abs(swayAt(.75, 3) + amp) < 1e-9, 'waltz: one cycle per bar');
  assert.ok(Math.abs(swayAt(.5, 3)) < 1e-9 && swayAt(1 / 3, 3) > 0 && swayAt(2 / 3, 3) < 0, 'waltz: up on the 2, down on the 3');
  // 4/4: one sway per two beats.
  assert.ok(Math.abs(swayAt(.125, 4) - amp) < 1e-9 && Math.abs(swayAt(.375, 4) + amp) < 1e-9 && Math.abs(swayAt(.625, 4) - amp) < 1e-9, '4/4: two cycles per bar');
  // Its amplitude grows with the bar's intensity: 2 deg calm, 9 deg hot.
  assert.ok(Math.abs(swayAt(.125, 4, 0) - 2) < 1e-9 && Math.abs(swayAt(.125, 4, 1) - 9) < 1e-9);
  // In the trio, the bar phase it reads wraps once per waltz bar, on the 1.
  const song = trioSongInputs(gridSong({ bpm: 150, numerator: 3, kicks: 'waltz', bars: 16 }));
  const trio = trioFor(song);
  let prev = null, wraps = 0;
  for (let k = 1; k * STEP <= 20000; k++) {
    const t = k * STEP;
    trio.update(t);
    const b = trio._bar.barPhase01;
    if (prev != null && b < prev - .5) {
      wraps++;
      assert.ok(Math.abs(((t + 200) % 1200) - 200) <= STEP + 1e-6, `bar wraps on the 1 (${t.toFixed(1)} ms)`);
    }
    prev = b;
  }
  assert.ok(wraps >= 15 && wraps <= 17, `${wraps} bars in 20 s at 150 bpm 3/4`);
  trio.dispose();
});

test('the backbeat nod: snares on 2 and 4 (2 and 3 in a waltz) nod, snares on 1 and 3 do not', () => {
  const song = trioSongInputs(gridSong({ bpm: 120, bars: 16, snares: 'all' }));
  const trio = trioFor(song);
  const kit = trio.kit;
  const snares = song.timeline.filter(e => e.role === 'RHYTHM' && !e.kick && e.pitch === 38);
  assert.ok(kit.nodTimes.length > 20 && kit.nodTimes.length === snares.length / 2, `${kit.nodTimes.length} nods of ${snares.length} snares`);
  for (const t of kit.nodTimes) {
    const beat = Math.round(t / 500);
    assert.ok(beat % 4 === 1 || beat % 4 === 3, `nod at ${t} is on the 2 or the 4`);
  }
  // On the 1 and the 3 his lean carries no nod at all.
  const onStrong = new Set(snares.map(e => e.tMs).filter(t => Math.round(t / 500) % 2 === 0).map(t => Math.round((t + 10) / STEP)));
  let checked = 0;
  for (let k = 1; k * STEP <= song.durationMs; k++) {
    trio.update(k * STEP);
    if (onStrong.has(k)) { assert.equal(trio.performer.nodEnv, 0, `no nod at ${k * STEP}`); checked++; }
    if (trio.performer.nodEnv > 0) assert.ok(trio.gaze.openness < 1.17, 'the nod narrows his eye');
  }
  assert.ok(checked > 10);
  const waltz = trioFor(trioSongInputs(gridSong({ bpm: 150, numerator: 3, kicks: 'waltz', bars: 16, snares: 'all' }))).kit;
  for (const t of waltz.nodTimes) assert.ok(Math.round(t / 400) % 3 !== 0, `waltz nod at ${t} is off the 1`);
  assert.ok(waltz.nodTimes.length > 10);
});

test('the per-beat dip is deepest on the 1 and weak beats keep a visible dip', () => {
  const bodyAt = (posNear) => {
    const p = new MidioPerformer(4242);
    const midio = { leanDeg: 0, scaleX: 1, scaleY: 1, y: 0 };
    const jump = { airborne: false, beatPeriodMs: 500, jumpStartMs: 0, lastLaunchVel: 0, D: 600 };
    const kit = { nodTimes: new Float64Array(0), nodVel: new Float64Array(0) };
    const bar = { phase01: 0, barPhase01: posNear / 4, pos: posNear, posNear, numerator: 4, intensity: .5, swing: .5, downbeatConfidence: .8 };
    p.update(10000, STEP / 1000, midio, jump, { displayM: 1 }, 0, { phase: () => 0 }, null, null, { bar, kit, nodIdx: 0 });
    return 1 - midio.scaleY;
  };
  const one = bodyAt(0), two = bodyAt(1), three = bodyAt(2);
  assert.ok(one > three && three > two, `dip 1 ${one.toFixed(4)} > 3 ${three.toFixed(4)} > 2 ${two.toFixed(4)}`);
  assert.ok(two > .015, `a weak beat still dips past the visual-beat floor (${two.toFixed(4)})`);
});

test('off the grid every M3 term is today\'s: free time and confidence .05 equal reactive bit for bit', () => {
  const free = trioSongInputs(gridSong({ bpm: 120, freeTime: true, bars: 12, hatPhase: .66, snares: 'all' }));
  const weak = trioSongInputs(gridSong({ bpm: 120, bars: 12, confidence: .05, hatPhase: .66, snares: 'all' }));
  for (const [name, song] of [['free time', free], ['confidence .05', weak]]) {
    const reactive = m3Trajectory(song, { trioGroove: 'reactive' });
    assert.equal(m3Trajectory(song), reactive, `${name}: groove`);
    assert.equal(m3Trajectory(song, { broshiAccent: 'touchdown' }), reactive, `${name}: touchdown`);
  }
  // Reactive never takes the touchdown accent.
  assert.equal(trioFor(weak, { trioGroove: 'reactive', broshiAccent: 'touchdown' }).broshiAccent, 'apex');
});

/** Every hop Broshi starts, with the note that triggered it and the step at
 * which it resolved (the arc is over). */
function hops(song, options) {
  const trio = trioFor(song, options);
  const out = [];
  let cur = null;
  for (let k = 1; k * STEP <= song.durationMs; k++) {
    const t = k * STEP;
    trio.update(t);
    const h = trio.broshi._hop;
    if (h && h !== cur?.hop) {
      if (cur && cur.resolvedMs == null) cur.resolvedMs = t;
      cur = { hop: h, anchorMs: h.anchorMs, riseMs: h.riseMs, resolvedMs: null }; out.push(cur);
    } else if (!h && cur && cur.resolvedMs == null) cur.resolvedMs = t;
  }
  trio.dispose();
  return out;
}

test('touchdown accent: Broshi lands on the note (within 9 ms); apex keeps the top of the hop on it', () => {
  const song = trioSongInputs(gridSong({ bpm: 120, bars: 16 }));
  const notes = song.timeline.filter(e => e.lane === Lane.BROSHI && e.vel >= .3).map(e => e.tMs);
  const nearestNote = (t) => notes.reduce((best, n) => Math.abs(n - t) < Math.abs(best - t) ? n : best, Infinity);
  const touch = hops(song, { broshiAccent: 'touchdown' });
  const apex = hops(song, {});
  assert.ok(touch.length > 30 && apex.length === touch.length, `${touch.length} touchdown hops, ${apex.length} apex hops`);
  for (const h of touch.filter(x => x.resolvedMs != null)) {
    const note = nearestNote(h.anchorMs + h.riseMs);
    assert.ok(Math.abs(h.anchorMs + h.riseMs - note) < 1e-6, 'the arc ends on the note');
    assert.ok(Math.abs(h.resolvedMs - note) <= 9, `touchdown observed at ${h.resolvedMs.toFixed(1)}, note ${note}`);
    assert.ok(h.riseMs <= TOUCHDOWN_MAX_RISE_MS && 2 * h.riseMs <= 220, 'the hop starts after the note is delivered');
  }
  for (const h of apex) {
    assert.ok(notes.includes(h.anchorMs), `apex at ${h.anchorMs} is on a note`);
    // Today's rise, 80 / sqrt(liftMul) with liftMul in [.75, 1.35], unclamped.
    assert.ok(h.riseMs >= 80 / Math.sqrt(broshiHopHeightMul(1, 0, 1)) - 1e-9 && h.riseMs <= 80 / Math.sqrt(broshiHopHeightMul(0, 0, 1)) + 1e-9,
      `apex rise ${h.riseMs.toFixed(2)} is today's`);
  }
});

test('the ensemble clock ramps over one beat when the grid drops out and returns', () => {
  // Kicks on 1 and 3: the kick EMA reads ~1000 ms, the grid 500 ms, so the
  // natural period has a whole octave to cross at each edge.
  const data = gridSong({ bpm: 120, bars: 48, kicks: 'oneThree' });
  data.localTempo = [{ tMs: 0, beatPeriodMs: 500, confidence: .9, firstBeatMs: 0, phaseConfidence: .9 },
    { tMs: 30000, beatPeriodMs: 500, confidence: .04, firstBeatMs: 30000, phaseConfidence: .9 },
    { tMs: 50000, beatPeriodMs: 500, confidence: .9, firstBeatMs: 50000, phaseConfidence: .9 }];
  const song = trioSongInputs(data);
  const trio = trioFor(song);
  let prev = null, maxLogStep = 0, crossed = 0;
  for (let k = 1; k * STEP <= 60000; k++) {
    const t = k * STEP;
    trio.update(t);
    const p = trio.ensemble.naturalPeriodMs;
    if (prev != null) maxLogStep = Math.max(maxLogStep, Math.abs(Math.log(p / prev)));
    if (prev != null && Math.abs(Math.log(p / prev)) > .01) crossed++;
    prev = p;
    if (t > 31000 && t < 49000) assert.equal(p, trio.jump.beatPeriodMs || 500, `off the grid at ${t}: today's period exactly`);
    if ((t > 2000 && t < 30000) || t > 51000) assert.equal(p, 500, `on the grid at ${t}: the grid period exactly`);
  }
  // One beat (60 steps) to cross an octave: at most ln 2 / 60 per step.
  assert.ok(maxLogStep <= Math.log(2) / 60 + 1e-3, `largest per-step change ${maxLogStep.toFixed(4)} (log)`);
  assert.ok(crossed > 0 || maxLogStep > 0, 'the period did move');
  trio.dispose();
});

test('pulse clarity weights the pull, never the live decision', () => {
  const data = gridSong({ bpm: 120, bars: 32 });
  // Bars 12-19 (24-40 s) lose every drum onset.
  data.timeline = data.timeline.filter(e => !(e.role === 'RHYTHM' && e.tMs >= 24000 && e.tMs < 40000));
  const song = trioSongInputs(data);
  const trio = trioFor(song);
  for (const t of [10000, 30000, 36000, 50000]) {
    trio.update(t - STEP); trio.update(t);
    assert.equal(trio.grid.live, true, `live at ${t}`);
    const drumless = t > 24500 && t < 39500;
    assert.ok(Math.abs(trio.grid.pullConfidence - (drumless ? .45 : .9)) < 1e-9, `${t}: pull ${trio.grid.pullConfidence}`);
  }
  trio.dispose();
});

test('cold seek equals continuous play for every M3 term (apex and touchdown)', () => {
  const song = trioSongInputs(gridSong({ bpm: 120, bars: 24, hatPhase: .62, snares: 'all', build: true }));
  const rand = mulberry32(31);
  const times = Array.from({ length: 20 }, () => Math.floor((1000 + rand() * (song.durationMs - 2000)) / STEP) * STEP).sort((a, b) => a - b);
  for (const options of [{}, { broshiAccent: 'touchdown' }]) {
    const live = trioFor(song, options);
    let k = 1;
    for (const t of times) {
      while (k * STEP <= t + 1e-6) live.update(k++ * STEP);
      const cold = trioFor(song, options);
      cold.seek(t);
      assert.deepStrictEqual(m3State(cold), m3State(live), `${options.broshiAccent || 'apex'} @ ${t}`);
      cold.dispose();
    }
    live.dispose();
  }
});
