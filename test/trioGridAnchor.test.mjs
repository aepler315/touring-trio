// Groove Lock M1: one song clock (SongBeatTransport -> GridAnchor) for the
// trio's ensemble, and the reactive A/B path kept bit-identical.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { SongBeatTransport } from '../src/sim/SongBeatTransport.js';
import { GridAnchor, tactusFactor, ANCHOR_MIN_CONFIDENCE } from '../src/sim/GridAnchor.js';
import { TrioPerformance } from '../src/sim/TrioPerformance.js';
import { Simulation } from '../src/sim/Simulation.js';
import { Conductor } from '../src/core/Conductor.js';
import { ParamBus } from '../src/core/ParamBus.js';
import { gridSong } from '../src/eval/TrioSyncFixtures.js';
import { trioSongInputs, trioTrajectory, scoreTrioSync, DOWNBEAT_MIN_CONFIDENCE } from '../src/eval/TrioSyncScore.js';
import { echoLeadToAndMs } from '../src/sim/Broshi.js';
import { adoptFullAnalysis } from '../src/audio/OpeningAnalysis.js';
import { mulberry32 } from '../src/utils/math.js';

const STEP = 1000 / 120;
const TWO_PI = Math.PI * 2;
const sha = s => createHash('sha256').update(s).digest('hex');

// The pre-M1 snapshotAt, verbatim in behaviour, as the reference.
function legacySnapshot(tr, tMs) {
  const idx = (items, key) => { let lo = 0, hi = items.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (items[mid][key] <= tMs) lo = mid + 1; else hi = mid; } return Math.max(0, lo - 1); };
  const s = tr.segments[idx(tr.segments, 'tMs')];
  const beat = (s.beat + (tMs - s.tMs) / s.beatPeriodMs) - tr.originBeat;
  const meter = tr.meters.length ? tr.meters[idx(tr.meters, 'ms')] : null;
  return { timeMs: tMs, periodMs: s.beatPeriodMs, beatIndex: Math.floor(beat),
    phase01: tr.freeTime ? 0 : beat - Math.floor(beat),
    anchorMs: s.tMs - (s.beat - tr.originBeat) * s.beatPeriodMs,
    confidence: tr.freeTime ? 0 : s.confidence ?? tr.confidence,
    freeTime: tr.freeTime, numerator: meter?.numerator ?? 4, denominator: meter?.denominator ?? 4 };
}

const transportFor = data => {
  const c = new Conductor(); c.load(data);
  return new SongBeatTransport({ ...c.beatMetadata, bpm: c.beatMetadata.bpm ?? data.bpm });
};

function trioFor(data, options = {}) {
  return new TrioPerformance({ ...trioSongInputs(data), paramBus: new ParamBus(), ...options });
}

/** Phase-lock magnitude of character i against the song phase over [fromMs, toMs]. */
function phaseLock(trio, transport, i, fromMs, toMs) {
  let c = 0, s = 0, n = 0;
  const snap = {};
  for (let k = 1; k * STEP <= toMs; k++) {
    trio.update(k * STEP);
    if (k * STEP < fromMs) continue;
    const a = trio.ensemble.phase(i) - TWO_PI * transport.writeSnapshot(k * STEP, snap).phase01;
    c += Math.cos(a); s += Math.sin(a); n++;
  }
  return Math.hypot(c, s) / n;
}

test('writeSnapshot fills a caller object identical to snapshotAt, without allocating per call', () => {
  const rand = mulberry32(1234);
  const fixtures = {
    'four-four': gridSong({ bpm: 120, numerator: 4, bars: 16 }),
    'three-four': gridSong({ bpm: 150, numerator: 3, kicks: 'waltz', bars: 16 }),
    drift: gridSong({ bpm: 112, drift: true, bars: 48 }),
    'free-time': gridSong({ bpm: 120, freeTime: true, bars: 16 }),
  };
  for (const [name, data] of Object.entries(fixtures)) {
    const tr = transportFor(data);
    if (name === 'drift') assert.ok(tr.segments.length >= 5, 'the drifting fixture has a tempo map');
    const out = {};
    for (let i = 0; i < 500; i++) {
      const t = rand() * data.durationMs;
      const written = tr.writeSnapshot(t, out);
      assert.equal(written, out, 'returns the caller-owned object');
      const frozen = tr.snapshotAt(t);
      assert.ok(Object.isFrozen(frozen));
      assert.deepStrictEqual({ ...written }, { ...frozen }, `${name} @ ${t}`);
      assert.deepStrictEqual({ ...frozen }, legacySnapshot(tr, t), `${name} snapshotAt unchanged @ ${t}`);
    }
  }
});

test('the trio reads the same song clock Simulation owns', () => {
  const data = gridSong({ bpm: 120, bars: 8, drift: true });
  const conductor = new Conductor(); conductor.load(data);
  const sim = new Simulation(conductor, new ParamBus(), { touringScene: true, songSeed: 315, energyCurves: data.energyCurves, bpm: 120 });
  try {
    sim.biomes.pumpStripPrewarm = () => {};
    assert.equal(sim.trio.songBeat, sim.songBeat, 'Simulation hands the trio its own transport');
    // A standalone trio builds an identical one.
    const alone = trioFor(data);
    const a = {}, b = {};
    for (let t = 0; t < data.durationMs; t += 997) {
      assert.deepStrictEqual(alone.songBeat.writeSnapshot(t, a), sim.songBeat.writeSnapshot(t, b), `@ ${t}`);
    }
  } finally { sim.dispose(); }
});

test('a confident 120 bpm 4/4 grid phase-locks the ensemble within four bars (reactive does not)', () => {
  const data = gridSong({ bpm: 120, bars: 16, confidence: .9 });
  const tr = transportFor(data);
  const groove = phaseLock(trioFor(data), tr, 0, 8000, 24000);
  const reactive = phaseLock(trioFor(data, { trioGroove: 'reactive' }), tr, 0, 8000, 24000);
  assert.ok(groove > .95, `groove R ${groove}`);
  assert.ok(reactive < .5, `reactive R ${reactive}: the pre-grid ensemble free-runs against the song`);
  for (const i of [1, 2]) assert.ok(phaseLock(trioFor(data), tr, i, 8000, 24000) > .95, `character ${i} keeps a fixed pocket`);
});

test('with kicks on 1 and 3 the ensemble runs at the grid period, not the kick spacing', () => {
  const data = gridSong({ bpm: 120, kicks: 'oneThree', bars: 16, confidence: .9 });
  const rate = (trio) => {
    let unwrapped = 0, prev = null, startTheta = null;
    for (let k = 1; k * STEP <= 24000; k++) {
      trio.update(k * STEP);
      const th = trio.ensemble.phase(0);
      if (prev !== null) { let d = th - prev; if (d < -Math.PI) d += TWO_PI; if (d > Math.PI) d -= TWO_PI; unwrapped += d; }
      prev = th;
      if (k * STEP >= 8000 && startTheta === null) startTheta = unwrapped;
    }
    return (unwrapped - startTheta) / 16;
  };
  const groove = rate(trioFor(data));
  const reactive = rate(trioFor(data, { trioGroove: 'reactive' }));
  const gridOmega = TWO_PI / .5;
  assert.ok(Math.abs(groove - gridOmega) / gridOmega < .01, `groove omega ${groove} vs grid ${gridOmega}`);
  assert.ok(Math.abs(reactive - TWO_PI / 1) < Math.abs(reactive - gridOmega), `reactive follows the 1000 ms kick spacing (${reactive})`);
});

test('a live grid sets the natural period outright, so the 1&3 kick EMA cannot drag the pocket', () => {
  // The average rate above is held by the phase pull even with a lerped
  // natural period; what the lerp costs is a standing pocket error. At conf
  // .7 the old lerp leaves 30% of the 1000 ms kick spacing in omega0, which
  // sits Midio ~23 degrees off the beat; the grid period alone keeps him
  // within ~1 degree (the companions also feel the Kuramoto pull toward
  // the group's mean, a few degrees).
  const OFFSET = [0, .55, -.42];
  const data = gridSong({ bpm: 120, kicks: 'oneThree', bars: 16, confidence: .7 });
  const trio = trioFor(data);
  const err = [0, 0, 0];
  let n = 0;
  for (let k = 1; k * STEP <= 30000; k++) {
    const t = k * STEP;
    trio.update(t);
    assert.equal(trio.ensemble.naturalPeriodMs, trio.grid.periodMs, `omega0 is the grid's own period @ ${t}`);
    if (t < 8000) continue;
    const base = trio.grid.phaseRad(t);
    for (let i = 0; i < 3; i++) {
      const e = trio.ensemble.theta[i] - base - OFFSET[i];
      err[i] += ((e + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;
    }
    n++;
  }
  const deg = err.map(e => Math.abs(e / n) * 180 / Math.PI);
  assert.ok(deg[0] < 3, `Midio's pocket error ${deg[0]} deg`);
  for (const i of [1, 2]) assert.ok(deg[i] < 6, `character ${i} pocket error ${deg[i]} deg`);
});

test('trioGroove=reactive reproduces the pre-series trio bit for bit', () => {
  // Digests of trioTrajectory over the pre-M1 TrioPerformance (origin/main
  // 0b95b77), recorded from that checkout. Every step's phases, swells,
  // poses and companion state.
  const golden = {
    'four-120-build': 'afdede3823a5f86de8aca4852b961ca096dab807113b101a130f3a3fb69e8a49',
    'one-three-96': 'cc5dee31cdcc46c08a4ad0a2dbd5efdcb4c39db0de05ace86506de13a6ae593f',
  };
  const fixtures = { 'four-120-build': { bpm: 120, bars: 24, build: true }, 'one-three-96': { bpm: 96, kicks: 'oneThree', bars: 16 } };
  for (const [name, opts] of Object.entries(fixtures)) {
    const song = trioSongInputs(gridSong(opts));
    const reactive = trioTrajectory({ TrioPerformance, song, trioOptions: { trioGroove: 'reactive' }, toMs: song.durationMs });
    assert.equal(sha(reactive), golden[name], name);
    const groove = trioTrajectory({ TrioPerformance, song, toMs: song.durationMs });
    assert.notEqual(sha(groove), golden[name], `${name}: groove does change a confident grid`);
  }
});

test('in free time groove equals reactive bit for bit', () => {
  const song = trioSongInputs(gridSong({ bpm: 120, freeTime: true, bars: 16 }));
  assert.equal(trioTrajectory({ TrioPerformance, song, toMs: song.durationMs }),
    trioTrajectory({ TrioPerformance, song, trioOptions: { trioGroove: 'reactive' }, toMs: song.durationMs }));
  // ... and at or below the live threshold.
  const weak = trioSongInputs(gridSong({ bpm: 120, confidence: ANCHOR_MIN_CONFIDENCE, bars: 8 }));
  assert.equal(trioTrajectory({ TrioPerformance, song: weak, toMs: weak.durationMs }),
    trioTrajectory({ TrioPerformance, song: weak, trioOptions: { trioGroove: 'reactive' }, toMs: weak.durationMs }));
});

test('the build-up swell breathes only on a live grid', () => {
  const data = gridSong({ bpm: 120, bars: 48, build: true });
  const peak = (trio) => {
    let max = 1;
    for (let k = 1; k * STEP <= data.durationMs; k++) {
      trio.update(k * STEP);
      for (const i of [0, 1, 2]) max = Math.max(max, trio.ensemble.swell(i));
      assert.equal(trio.broshi._swell, trio.ensemble.swell(1));
    }
    return max;
  };
  assert.ok(peak(trioFor(data)) > 1.05, 'groove: swell rises above 1 in the crescendo');
  assert.equal(peak(trioFor(data, { trioGroove: 'reactive' })), 1, 'reactive: swell stays 1, as before');
});

test('the swell never snaps at a tempo-segment confidence step or when the grid stops being live', () => {
  // Segment confidence is piecewise-constant. A build crosses a segment
  // boundary at 60 s where confidence drops to .12 (gate 1 -> .47) or to
  // .04 (grid no longer live). The raw gate stepped there in one tick
  // (0.03 and 0.055 of scale); the slewed gate moves at most 1/s.
  for (const low of [.12, .04]) {
    const data = gridSong({ bpm: 120, bars: 48, build: true });
    data.localTempo = [{ tMs: 0, beatPeriodMs: 500, confidence: .9, firstBeatMs: 0, phaseConfidence: .9 },
      { tMs: 60000, beatPeriodMs: 500, confidence: low, firstBeatMs: 60000, phaseConfidence: .9 }];
    const trio = trioFor(data);
    let prev = null, maxStep = 0, buildAt = 0;
    for (let k = 1; k * STEP <= 63000; k++) {
      const t = k * STEP;
      trio.update(t);
      const sw = [0, 1, 2].map(i => trio.ensemble.swell(i));
      if (t >= 59000 && prev) for (const i of [0, 1, 2]) maxStep = Math.max(maxStep, Math.abs(sw[i] - prev[i]));
      if (Math.abs(t - 59990) < STEP) buildAt = trio.hype.buildUp;
      prev = sw;
    }
    assert.ok(buildAt > .05, `the boundary falls inside a build (buildUp ${buildAt})`);
    assert.ok(maxStep < .01, `conf .9 -> ${low}: largest per-step swell change ${maxStep}`);
    if (low < ANCHOR_MIN_CONFIDENCE) {
      // Once the gate has slewed out, the call is exactly the reactive one.
      assert.equal(trio.grid.live, false);
      assert.equal(trio._swellGate, 0);
      assert.equal(trio.ensemble._buildUp, 0);
      for (const i of [0, 1, 2]) assert.equal(trio.ensemble.swell(i), 1);
    }
  }
});

test('a partial analysis cut at 40% tapers confidence to 0 at analyzedThroughMs with no NaN', () => {
  const data = gridSong({ bpm: 120, bars: 24, confidence: .9 });
  const cut = Math.round(data.durationMs * .4);
  const trio = trioFor(data, { analyzedThroughMs: cut });
  for (let k = 1; k * STEP <= data.durationMs; k++) {
    const t = k * STEP;
    trio.update(t);
    for (const i of [0, 1, 2]) assert.ok(Number.isFinite(trio.ensemble.phase(i)) && Number.isFinite(trio.ensemble.swell(i)), `finite @ ${t}`);
    assert.ok(Number.isFinite(trio.midio.y) && Number.isFinite(trio.broshi.hopY) && Number.isFinite(trio.midasus.p.y), `finite pose @ ${t}`);
    if (t >= cut) assert.equal(trio.grid.confidence, 0, `no grid past the opening @ ${t}`);
    if (t >= cut) assert.equal(trio.grid.live, false);
  }
  const g = new GridAnchor(transportFor(data), { analyzedThroughMs: cut });
  assert.ok(Math.abs(g.update(cut - 1000).confidence - .45) < 1e-9, 'halfway down the 2 s taper');
  assert.equal(g.update(cut).confidence, 0);
  assert.ok(g.update(cut - 2500).confidence > .89);
  // Simulation passes the cut only for a partial analysis.
  const conductor = new Conductor(); conductor.load(data);
  const partial = new Simulation(conductor, new ParamBus(), { touringScene: true, songSeed: 315, energyCurves: data.energyCurves, bpm: 120, analyzedThroughMs: cut });
  const whole = new Simulation(conductor, new ParamBus(), { touringScene: true, songSeed: 315, energyCurves: data.energyCurves, bpm: 120, analyzedThroughMs: data.durationMs });
  try {
    assert.equal(partial.trio.analyzedThroughMs, cut);
    assert.equal(whole.trio.analyzedThroughMs, null);
  } finally { partial.dispose(); whole.dispose(); }
});

test('Broshi answers a landing on the "and" of the felt beat, and surges for one bar', () => {
  const onBeat = gridSong({ bpm: 120, bars: 16, confidence: .9 });
  // Kicks (and so landings) on the off-beat: the echo must still land on
  // the "and", not half a beat after the landing (which would be the beat).
  // A closed hat stays on every beat: with no on-beat pulse at all, Midio's
  // jump grammar (M2) rightly keeps him on the floor and there is no landing
  // to answer.
  const offBeat = gridSong({ bpm: 120, bars: 16, confidence: .9 });
  for (const e of offBeat.timeline.filter(e => e.kick)) {
    offBeat.timeline.push({ tMs: e.tMs, durMs: 30, pitch: 42, vel: .4, role: 'RHYTHM', kick: false, src: 'audio' });
    e.tMs += 250;
  }
  offBeat.timeline.sort((a, b) => a.tMs - b.tMs);
  for (const [name, data] of [['on-beat', onBeat], ['off-beat', offBeat]]) for (const mode of ['groove', 'reactive']) {
    if (name === 'off-beat' && mode === 'reactive') continue;
    const trio = trioFor(data, { trioGroove: mode });
    const felt = new GridAnchor(trio.songBeat);
    let landings = 0;
    for (let k = 1; k * STEP <= data.durationMs; k++) {
      const t = k * STEP;
      trio.update(t);
      if (!trio.jump.pendingLanding) continue;
      landings++;
      const anchor = trio.broshi._echoHopAnchorMs;
      const lead = anchor - t;
      if (mode === 'groove') {
        const period = trio.grid.beat.periodMs;
        assert.ok(Math.abs(lead - echoLeadToAndMs(trio.grid.beat)) < 1e-9);
        const ph = felt.update(anchor).beat.phase01;
        assert.ok(Math.abs(ph - .5) * period <= 1e-6, `${name}: echo on the "and" (phase ${ph}, lead ${lead})`);
        assert.ok(lead >= 70 && lead < period + 70, `${name}: lead ${lead} clears the hop's rise, within one beat`);
        if (name === 'on-beat') assert.ok(Math.abs(lead - period / 2) <= STEP, `a landing on the beat answers half a beat later (${lead})`);
        else assert.ok(lead > period * .75, `an off-beat landing answers on the next "and" (${lead})`);
        assert.equal(trio.broshi._lastBarPeriodMs, period * 4);
      } else {
        assert.ok(Math.abs(lead - 120) < 1e-6, `reactive keeps the 120 ms flam (${lead})`);
        assert.equal(trio.broshi._lastBarPeriodMs, 500);
      }
    }
    assert.ok(landings > 10, `${name} ${mode}: ${landings} landings`);
  }
});

test('echoLeadToAndMs is the closed-form time to the next half-beat, at least a hop rise away', () => {
  const beat = (phase01) => ({ phase01, periodMs: 500 });
  assert.equal(echoLeadToAndMs(beat(0)), 250);
  assert.equal(echoLeadToAndMs(beat(.25)), 125);
  assert.equal(echoLeadToAndMs(beat(.5)), 500, 'on the "and": the next one');
  assert.equal(echoLeadToAndMs(beat(.75)), 375);
  assert.ok(Math.abs(echoLeadToAndMs(beat(.45)) - 525) < 1e-9, '25 ms would start inside the landing: one beat on');
});

test('every energetic bar gets its own pounce when grid surges run back to back', () => {
  // A grid surge lasts one felt bar (2000 ms at 120 bpm), the bar spacing,
  // so a trigger on every bar arrives while he is still surging. Each one
  // must still coil him, as each did with the reactive 500 ms surge.
  const data = gridSong({ bpm: 120, bars: 24, confidence: .9 });
  for (const mode of ['groove', 'reactive']) {
    const trio = trioFor(data, { trioGroove: mode });
    const b = trio.broshi;
    const onBar = b._onBar.bind(b);
    let bars = 0;
    b._onBar = (bar) => { onBar(bar); if (bar.ms >= 4000) { bars++; b._triggerSurge(bar.ms); } };
    let lastPounce = b._pounceStartMs, pounces = 0, surgeSteps = 0;
    for (let k = 1; k * STEP <= data.durationMs - 1000; k++) {
      trio.update(k * STEP);
      assert.equal(trio.broshi, b, 'no reseek replaced him');
      if (b._pounceStartMs !== lastPounce) { lastPounce = b._pounceStartMs; if (k * STEP >= 4000) pounces++; }
      if (b.state === 'SURGE') surgeSteps++;
    }
    assert.ok(bars >= 15, `${mode}: ${bars} triggered bars`);
    assert.equal(pounces, bars, `${mode}: one pounce per energetic bar`);
    if (mode === 'groove') assert.ok(surgeSteps * STEP > bars * 1900, 'grid surges really do run back to back');
  }
});

test('cold seek deep-equals continuous play for phases, swell and Broshi', () => {
  const data = gridSong({ bpm: 120, bars: 32, build: true, drift: true });
  const rand = mulberry32(99);
  const times = Array.from({ length: 20 }, () => Math.round(rand() * (data.durationMs - 1000)) + 500).sort((a, b) => a - b);
  const state = (trio) => ({ theta: [...trio.ensemble.theta], swell: [0, 1, 2].map(i => trio.ensemble.swell(i)),
    buildUp: trio.ensemble._buildUp, gate: trio._swellGate, grid: { ...trio.grid.beat }, conf: trio.grid.confidence,
    broshi: { x: trio.broshi.renderX, hop: trio.broshi.hopY, sq: trio.broshi.squashY, swell: trio.broshi._swell,
      bar: trio.broshi._lastBarPeriodMs, echo: trio.broshi._echoHopAnchorMs, surge: trio.broshi.surgeUntilMs, st: trio.broshi.state,
      pounce: trio.broshi._pounceStartMs, beatLive: trio.broshi._beatLive, retrigger: trio.broshi._surgeRetrigger },
    midio: trio.pose(), midasus: { ...trio.midasus.p } });
  const live = trioFor(data);
  let i = 0;
  for (let t = 0; i < times.length; t += 1000 / 60) {
    if (t >= times[i]) {
      live.update(times[i]);
      const cold = trioFor(data); cold.seek(times[i]);
      assert.deepStrictEqual(state(cold), state(live), `@ ${times[i]}`);
      i++;
    } else live.update(t);
  }
});

test('the tactus fold keeps the grid phase and moves periods by one song-level octave', () => {
  assert.equal(tactusFactor(500), 1);
  assert.equal(tactusFactor(245.99), 2, 'a double-time grid (244 bpm) is danced at 122');
  assert.equal(tactusFactor(234.4), 2, 'a 256 bpm grid is danced at 128');
  assert.equal(tactusFactor(1000.02), .5, 'a half-time grid (60 bpm) is danced at 120');
  assert.equal(tactusFactor(999.89), .5);
  assert.equal(tactusFactor(800), 1);
  const data = gridSong({ bpm: 244, bars: 32, confidence: .6 });
  const g = new GridAnchor(transportFor(data));
  g.update(10000);
  assert.ok(Math.abs(g.periodMs - 2 * 60000 / 244) < 1e-9);
  // The folded beat lands on the grid's even beats.
  const snap = transportFor(data).snapshotAt(10000);
  assert.equal(g.beat.beatIndex, Math.floor(snap.beatIndex / 2));
  // One factor per song: a tempo map straddling an octave edge never flips.
  const edge = gridSong({ bpm: 60000 / 795, drift: true, bars: 48, confidence: .8 });
  const ge = new GridAnchor(transportFor(edge));
  assert.ok(ge.transport.segments.some(s => s.beatPeriodMs > 800) && ge.transport.segments.some(s => s.beatPeriodMs < 800), 'the fixture straddles 800 ms');
  const factors = new Set();
  for (let t = 0; t < edge.durationMs; t += 500) factors.add(ge.update(t).periodMs / ge.beat.gridPeriodMs);
  assert.equal(factors.size, 1, `one fold factor for the song (${[...factors]})`);
});

test('adopting the whole-song analysis rebuilds the Simulation, so the opening grid cannot go stale', () => {
  const data = { opening: { analyzedMs: 30000 }, timeline: [] };
  adoptFullAnalysis(data, { timeline: [{ tMs: 1 }], durationMs: 9e4 });
  assert.equal(data.opening, undefined, 'the whole analysis clears the opening marker');
  const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const adopt = main.slice(main.indexOf('function adoptFullAnalysisLive('), main.indexOf('function seekSong('));
  assert.match(adopt, /startTimeline\(data,/, 'adoption starts the timeline again (a new Simulation)');
  const start = main.slice(main.indexOf('function startTimeline('), main.indexOf('function startTimeline(') + 12000);
  assert.match(start, /sim = new Simulation\(conductor, paramBus, \{/);
  assert.match(start, /analyzedThroughMs: timelineData\.opening \? timelineData\.opening\.analyzedMs : null/);
  assert.match(start, /trioGroove: settings\.get\('trioGroove'\)/);
});

test('the sync score trusts the analysis bar phase only at a confident downbeat, and ground truth over both', () => {
  const data = gridSong({ bpm: 120, bars: 16, confidence: .9 });
  const confident = scoreTrioSync({ TrioPerformance, song: trioSongInputs(data) });
  assert.equal(confident.downbeatSource, 'analysis');
  assert.ok(Number.isFinite(confident.characters.midio.downbeatRatio));
  const weak = scoreTrioSync({ TrioPerformance, song: trioSongInputs({ ...data, downbeatConfidence: DOWNBEAT_MIN_CONFIDENCE - .3 }) });
  assert.equal(weak.downbeatSource, 'unreliable');
  assert.equal(weak.characters.midio.downbeatRatio, null, 'a doubtful bar phase scores no downbeat ratio');
  // The raw number is kept for reference. (Not equal to the confident run's:
  // since M3 the per-beat dip is weighted by the downbeat-tempered metre.)
  assert.ok(Number.isFinite(weak.characters.midio.downbeatRatioRaw), 'the raw number is kept for reference');
  // Ground truth: the fixture's own beats (from 0, four per bar).
  const truth = scoreTrioSync({ TrioPerformance, song: trioSongInputs(data), truth: { bpm: 120 } });
  assert.equal(truth.downbeatSource, 'truth');
  assert.deepStrictEqual(truth.truthBarPhase.histogram.slice(1).filter(Boolean), [], 'every true downbeat is on the felt one');
  assert.equal(truth.truthBarPhase.onOne, 1);
  assert.ok(truth.characters.midio.truthR > .95, `Midio locks to the true beat (${truth.characters.midio.truthR})`);
  assert.ok(Math.abs(truth.characters.midio.truthOffsetMs) < 10, `Midio's pocket is on the true beat (${truth.characters.midio.truthOffsetMs} ms)`);
  // A bar phase one beat late is visible against truth.
  const late = { ...data, firstBarMs: 500, barGrid: data.barGrid.map(b => ({ ...b, ms: b.ms + 500 })) };
  const shifted = scoreTrioSync({ TrioPerformance, song: trioSongInputs(late), truth: { bpm: 120 } });
  assert.ok(shifted.truthBarPhase.onOne < .2, `a late bar grid puts the true downbeats off the felt one (${shifted.truthBarPhase.histogram})`);
});
