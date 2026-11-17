// Groove Lock M2: Midio's metrical jump grammar (GrooveMap). On a live grid
// he coils, takes off on the kick before a strong beat, lands on it and
// grooves on the floor until the next one, instead of riding every kick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TrioPerformance } from '../src/sim/TrioPerformance.js';
import { GrooveMap, KickRole, metricWeight, TRICK_MIN_GAP_MS, TRICK_PHRASE_BARS, HEAT_BAR_PERIOD, HEAT_OPEN_BARS } from '../src/sim/GrooveMap.js';
import { JumpController, quantizeJumpVel, H_BASE, D_MIN } from '../src/sim/JumpController.js';
import { HypeDirector } from '../src/sim/HypeDirector.js';
import { MidioPerformer } from '../src/sim/MidioPerformer.js';
import { ParamBus } from '../src/core/ParamBus.js';
import { gridSong } from '../src/eval/TrioSyncFixtures.js';
import { trioSongInputs, scoreTrioSync, trioTrajectory } from '../src/eval/TrioSyncScore.js';
import { mulberry32 } from '../src/utils/math.js';
import { Lane } from '../src/core/Casting.js';

const STEP = 1000 / 120;

const FIXTURES = {
  'four-90': { bpm: 90, bars: 32 },
  'four-120': { bpm: 120, bars: 32 },
  'four-174': { bpm: 174, bars: 48 },
  'one-three-120': { bpm: 120, kicks: 'oneThree', bars: 32 },
  'waltz-150': { bpm: 150, numerator: 3, kicks: 'waltz', bars: 48 },
};
const songs = Object.fromEntries(Object.entries(FIXTURES).map(([name, o]) => [name, trioSongInputs(gridSong(o))]));
const freeTime = trioSongInputs(gridSong({ bpm: 120, freeTime: true, bars: 24 }));

const trioFor = (song, options = {}) => new TrioPerformance({ ...song, paramBus: new ParamBus(), ...options });

/** Continuous play through the whole song, recording take-offs, landings
 * and ghosted kicks. */
function play(song, options = {}) {
  const trio = trioFor(song, options);
  const out = { trio, launches: [], landings: [], ghosts: 0, airJumps: 0 };
  let lastStart = null;
  for (let k = 1; k * STEP <= song.durationMs; k++) {
    const t = k * STEP;
    trio.update(t);
    const j = trio.jump;
    if (j.airborne && j.jumpStartMs !== lastStart) out.launches.push(j.jumpStartMs);
    lastStart = j.airborne ? j.jumpStartMs : null;
    if (j.pendingLanding) out.landings.push(t);
    if (j.pendingGhostKick) out.ghosts++;
    if (j.pendingAirJump) out.airJumps++;
  }
  return out;
}

test('the grammar keeps Midio on the floor 30-65% of kick sections (today: always airborne)', () => {
  for (const [name, song] of Object.entries(songs)) {
    const groove = scoreTrioSync({ TrioPerformance, song }).characters.midio.groundedKickPct;
    assert.ok(groove >= 30 && groove <= 65, `${name}: grounded ${groove.toFixed(1)}%`);
    const reactive = scoreTrioSync({ TrioPerformance, song, trioOptions: { trioGroove: 'reactive' } }).characters.midio.groundedKickPct;
    // At 174 bpm today's halftime ghosting already grounds every other kick.
    if (name !== 'four-174') assert.equal(reactive, 0, `${name}: reactive is airborne through every kick section`);
  }
});

test('free time has no grid: groove keeps today\'s kick path exactly', () => {
  const groove = trioFor(freeTime);
  assert.equal(groove.groove, null, 'no GrooveMap without a live grid');
  // (test/trioGridAnchor.test.mjs also checks groove === reactive bit for bit here.)
  const g = scoreTrioSync({ TrioPerformance, song: freeTime }).characters.midio;
  const r = scoreTrioSync({ TrioPerformance, song: freeTime, trioOptions: { trioGroove: 'reactive' } }).characters.midio;
  assert.equal(g.groundedKickPct, r.groundedKickPct);
  assert.equal(g.tricksPerMin, r.tricksPerMin);
});

test('every landing is on an audible kick, across the kicks the grammar skips', () => {
  for (const [name, song] of Object.entries(songs)) {
    const { trio, landings } = play(song);
    const kicks = trio.kicks.map(e => e.tMs);
    assert.ok(landings.length > 10, `${name}: ${landings.length} landings`);
    for (const t of landings) {
      const d = Math.min(...kicks.map(k => Math.abs(k - t)));
      assert.ok(d <= STEP + 1e-6, `${name}: landing at ${t.toFixed(1)} is ${d.toFixed(2)} ms from a kick`);
    }
    // ... and the skipped kicks really exist: fewer launches than kicks.
    assert.ok(trio.groove.launches < kicks.length / 1.5, `${name}: ${trio.groove.launches} launches for ${kicks.length} kicks`);
  }
});

test('every take-off is on a kick the grammar flagged, and every flagged kick takes off', () => {
  for (const [name, song] of Object.entries(songs)) {
    const { trio, launches } = play(song);
    const flagged = [...trio.groove.launchTimes];
    assert.deepEqual(launches, flagged, `${name}: take-offs equal the LAUNCH kicks`);
    for (let i = 0; i < trio.kicks.length; i++) {
      if (trio.groove.role[i] !== KickRole.LAUNCH) continue;
      const land = trio.groove.landIdx[i];
      assert.ok(trio.kicks[land].tMs - trio.kicks[i].tMs >= D_MIN, `${name}: a full jump, not a hop`);
    }
  }
});

test('a lead note air jump never swallows a grammar take-off', () => {
  const data = gridSong({ bpm: 120, bars: 64 });
  // Loud lead notes on Midio's lane, off the beat, every ~2.3 s.
  for (let t = 1130; t < data.durationMs; t += 2310) data.timeline.push({ tMs: t, durMs: 200, pitch: 72, vel: .9, role: 'MELODY', lane: Lane.MIDIO, src: 'audio', pitchConfidence: .9 });
  data.timeline.sort((a, b) => a.tMs - b.tMs);
  const song = trioSongInputs(data);
  const { trio, launches, airJumps } = play(song);
  assert.ok(trio.leads.length > 20);
  assert.deepEqual(launches.filter(t => trio.groove.launchTimes.includes(t)), [...trio.groove.launchTimes], 'every flagged take-off happens');
  // The guard leaves room for some air jumps (long gaps before a take-off)
  // or none; today's kicks keep them all (reactive).
  const reactive = play(song, { trioGroove: 'reactive' });
  assert.ok(reactive.airJumps > 0, 'the fixture does trigger air jumps today');
  assert.ok(airJumps <= reactive.airJumps);
});

test('a grid that drops out and returns: plain kicks in the gap, the grammar on either side', () => {
  for (const bpm of [120, 174]) {
    const data = gridSong({ bpm, bars: 48 });
    const p = 60000 / bpm;
    data.localTempo = [{ tMs: 0, beatPeriodMs: p, confidence: .9, firstBeatMs: 0, phaseConfidence: .9 },
      { tMs: 30000, beatPeriodMs: p, confidence: .04, firstBeatMs: 30000, phaseConfidence: .9 },
      { tMs: 50000, beatPeriodMs: p, confidence: .9, firstBeatMs: 50000, phaseConfidence: .9 }];
    const song = trioSongInputs(data);
    const calls = [];
    const onKick = JumpController.prototype.onKick;
    JumpController.prototype.onKick = function (evt, opts) { calls.push({ t: evt.tMs, opts }); return onKick.call(this, evt, opts); };
    let run;
    try { run = play(song); } finally { JumpController.prototype.onKick = onKick; }
    const { trio, launches, landings } = run;
    const g = trio.groove;
    const roles = [...g.role];
    assert.ok(roles.includes(KickRole.LEGACY) && roles.includes(KickRole.LAUNCH), `${bpm}: both paths run`);
    for (let i = 0; i < roles.length; i++) {
      const t = trio.kicks[i].tMs;
      if (t >= 30000 && t < 50000) assert.equal(roles[i], KickRole.LEGACY, `${bpm}: kick at ${t} in the gap is today's`);
    }
    // Kicks in the gap call today's onKick with no options.
    const gap = calls.filter(c => c.t >= 30000 && c.t < 50000);
    assert.ok(gap.length > 0 && gap.every(c => c.opts == null), `${bpm}: plain onKick in the gap`);
    // Every flagged take-off happens, every landing is on a kick, no NaN.
    for (const t of g.launchTimes) assert.ok(launches.includes(t), `${bpm}: flagged take-off at ${t} happens`);
    const kicks = trio.kicks.map(e => e.tMs);
    for (const t of landings) assert.ok(Math.min(...kicks.map(k => Math.abs(k - t))) <= 1200 + STEP, `${bpm}: landing near a kick`);
    for (const t of landings.filter(t => t < 30000 || t > 51400)) {
      assert.ok(Math.min(...kicks.map(k => Math.abs(k - t))) <= STEP + 1e-6, `${bpm}: grammar landing at ${t} on a kick`);
    }
    assert.ok(Number.isFinite(trio.midio.y) && Number.isFinite(trio.midio.scaleY));
    // Cold seek across both transitions.
    for (const t of [29990, 31234, 49990, 50600, 52345]) {
      const live = trioFor(song); for (let k = 1; k * STEP <= t; k++) live.update(k * STEP);
      const cold = trioFor(song); cold.seek(Math.floor(t / STEP) * STEP);
      assert.deepStrictEqual(cold.pose(), live.pose(), `${bpm}: @ ${t}`);
      assert.equal(cold.jump.jumpStartMs, live.jump.jumpStartMs);
    }
  }
});

test('at 174 bpm no flagged take-off is ghosted by the halftime rule', () => {
  const song = songs['four-174'];
  const { trio, launches, ghosts } = play(song);
  assert.ok(trio.jump.bpm > 170, `the kick EMA reads ${trio.jump.bpm.toFixed(0)} bpm, so ghosting would fire`);
  assert.equal(ghosts, 0);
  assert.equal(launches.length, trio.groove.launches);
  // The felt beat is folded to 87 bpm: each jump flies over one kick.
  const roles = [...trio.groove.role];
  assert.ok(roles.filter(r => r === KickRole.AIR).length >= trio.groove.launches - 1, 'one kick flown over per jump');
});

test('tricks come at phrase starts: at most 6 a minute, and never twice within 10 s', () => {
  for (const [name, song] of Object.entries(songs)) {
    const m = scoreTrioSync({ TrioPerformance, song }).characters.midio;
    assert.ok(m.tricksPerMin <= 6, `${name}: ${m.tricksPerMin.toFixed(1)} tricks/min`);
    assert.ok(m.tricksPerMin > 0, `${name}: still some tricks`);
    const g = trioFor(song).groove;
    const at = [];
    for (let i = 0; i < g.role.length; i++) if (g.trickOk[i]) at.push(g.times[g.landIdx[i]]);
    for (let k = 1; k < at.length; k++) assert.ok(at[k] - at[k - 1] >= TRICK_MIN_GAP_MS - 1e-6, `${name}: trick gap ${at[k] - at[k - 1]}`);
    for (let i = 0; i < g.role.length; i++) if (g.trickOk[i]) assert.equal(g.pos[g.landIdx[i]], 0, `${name}: a trick lands on the 1`);
  }
  const before = scoreTrioSync({ TrioPerformance, song: songs['four-120'], trioOptions: { trioGroove: 'reactive' } }).characters.midio;
  assert.ok(before.tricksPerMin > 20, `today spins on every loud kick (${before.tricksPerMin.toFixed(1)}/min)`);
});

test('the downbeat carries the strongest visual accent (ratio >= 1.3)', () => {
  for (const [name, song] of Object.entries(songs)) {
    const m = scoreTrioSync({ TrioPerformance, song }).characters.midio;
    assert.ok(m.downbeatRatio >= 1.3, `${name}: downbeat ratio ${m.downbeatRatio?.toFixed(2)}`);
  }
});

test('jumps land on strong beats: kicks on 1 and 3 take off on the 3 and land on the 1', () => {
  const g = trioFor(songs['one-three-120']).groove;
  let launches = 0;
  for (let i = 0; i < g.role.length; i++) {
    if (g.role[i] !== KickRole.LAUNCH) continue;
    launches++;
    assert.equal(g.pos[i], 2, 'take-off on the 3');
    assert.equal(g.pos[g.landIdx[i]], 0, 'landing on the 1');
  }
  assert.ok(launches > 20);
  // Four on the floor: landings on the 1 and the 3, never on the 2 or 4.
  const f = trioFor(songs['four-120']).groove;
  for (let i = 0; i < f.role.length; i++) if (f.role[i] === KickRole.LAUNCH) assert.ok([0, 2].includes(f.pos[f.landIdx[i]]));
  // A waltz lands on the 1 of the bar.
  const w = trioFor(songs['waltz-150']).groove;
  for (let i = 0; i < w.role.length; i++) if (w.role[i] === KickRole.LAUNCH) assert.equal(w.pos[w.landIdx[i]], 0);
});

test('metric weights follow the plan, the downbeat tempered by downbeatConfidence', () => {
  assert.equal(metricWeight(0, 4, 1), 1);
  assert.equal(metricWeight(2, 4, 1), .7);
  assert.equal(metricWeight(1, 4, 1), .35);
  assert.ok(Math.abs(metricWeight(0, 4, 0) - .7) < 1e-12, 'an unsure downbeat weighs the same as the 3');
  assert.equal(metricWeight(2, 4, 0), .7);
  assert.deepEqual([0, 1, 2].map(p => metricWeight(p, 3, 1)), [1, .4, .4]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(p => metricWeight(p, 6, 1)), [1, .3, .3, .7, .3, .3]);
});

test('every kick still reaches the hype detector, the beat flash and the voyage', () => {
  const counts = { hype: 0, performer: 0, stomp: 0 };
  const hype = HypeDirector.prototype.onKick, perf = MidioPerformer.prototype.onKick, stomp = MidioPerformer.prototype.onStomp;
  HypeDirector.prototype.onKick = function (...a) { counts.hype++; return hype.apply(this, a); };
  MidioPerformer.prototype.onKick = function (...a) { counts.performer++; return perf.apply(this, a); };
  MidioPerformer.prototype.onStomp = function (...a) { counts.stomp++; return stomp.apply(this, a); };
  try {
    const song = songs['four-120'];
    const trio = trioFor(song);
    counts.hype = counts.performer = counts.stomp = 0;
    trio.seek(0); // a full rebuild from the song's origin, counted from here
    for (let k = 1; k * STEP <= song.durationMs + STEP; k++) trio.update(k * STEP);
    const kicks = trio.kicks.length;
    assert.equal(counts.hype, kicks, 'hype.onKick on every kick');
    assert.equal(counts.performer, kicks, 'performer.onKick on every kick');
    assert.equal(counts.stomp, [...trio.groove.role].filter(r => r === KickRole.STOMP).length, 'a stomp on every grounded kick');
  } finally {
    HypeDirector.prototype.onKick = hype; MidioPerformer.prototype.onKick = perf; MidioPerformer.prototype.onStomp = stomp;
  }
});

test('he coils into each take-off, deepest at the kick, and stomps deeper on the 1', () => {
  const song = songs['four-120'];
  const trio = trioFor(song);
  const g = trio.groove;
  const launch = g.launchTimes[6];
  const coil = g.coilMs[6];
  assert.equal(coil, 120, 'min(120, period/4)');
  let prev = Infinity;
  for (let t = launch - coil + STEP; t < launch - 1e-6; t += STEP) {
    trio.seek(t);
    assert.equal(trio.jump.airborne, false);
    assert.ok(trio.midio.scaleY < prev + 1e-12, `the coil only deepens toward the kick (${trio.midio.scaleY} @ ${t})`);
    prev = trio.midio.scaleY;
  }
  assert.ok(prev < .93, `deep coil just before take-off (${prev})`);
  // Stomps: the plan's 1.4x on the 1.
  for (let i = 0; i < g.role.length; i++) {
    if (g.role[i] !== KickRole.STOMP) continue;
    assert.ok(Math.abs(g.vel[i] - Math.min(1, trio.kicks[i].vel / g.velReference)) < 1e-12, 'velocity relative to the song');
    const want = .12 * quantizeJumpVel(g.vel[i]) * (g.pos[i] === 0 ? 1.4 : 1);
    assert.ok(Math.abs(g.stompAmp[i] - want) < 1e-12);
  }
  // The pose on a grounded kick (four-120 has a few at the song's edges).
  const si = [...g.role].findIndex(r => r === KickRole.STOMP);
  assert.ok(si >= 0, 'four-120 has grounded kicks');
  trio.seek(g.times[si] + STEP);
  assert.ok(trio.midio.scaleY < 1 - .5 * g.stompAmp[si], `stomp squash on the kick (${trio.midio.scaleY})`);
});

test('cold seek equals continuous play for jump state and the grammar cursors', () => {
  const song = trioSongInputs(gridSong({ bpm: 112, drift: true, bars: 32 }));
  const rand = mulberry32(2026);
  const times = Array.from({ length: 20 }, () => Math.round(rand() * (song.durationMs - 1000)) + 500).sort((a, b) => a - b);
  const state = (trio) => {
    const j = trio.jump;
    return { j: { state: j.state, y: j.y, D: j.D, H: j.H, start: j.jumpStartMs, period: j.beatPeriodMs, idx: j._kickIdx,
      kicks: j.kickCount, last: j.lastKickMs, vel: j.lastLaunchVel, compress: j.compress },
    pose: trio.pose(), stomp: [trio.performer._stompMs, trio.performer._stompAmp], trick: trio.performer.trick,
    cursors: [trio._launchCursor, trio._stompCursor], ctx: { ...trio._grooveCtx } };
  };
  const live = trioFor(song);
  let i = 0;
  for (let t = 0; i < times.length; t += 1000 / 60) {
    if (t >= times[i]) {
      live.update(times[i]);
      const cold = trioFor(song); cold.seek(times[i]);
      assert.deepStrictEqual(state(cold), state(live), `@ ${times[i]}`);
      i++;
    } else live.update(t);
  }
});

test('reactive never builds a jump grammar', () => {
  const song = songs['four-120'];
  assert.equal(trioFor(song, { trioGroove: 'reactive' }).groove, null);
  assert.notEqual(trioTrajectory({ TrioPerformance, song, toMs: 20000 }),
    trioTrajectory({ TrioPerformance, song, trioOptions: { trioGroove: 'reactive' }, toMs: 20000 }));
});

test('JumpController: the grammar options, and onKick without them unchanged', () => {
  const kicks = [0, 300, 600, 900, 1200, 1500];
  const run = (opts, vel = .5) => {
    const j = new JumpController(new ParamBus());
    j.setKickTimes(kicks);
    j.onKick({ tMs: 0, vel }, opts);
    return j;
  };
  const plain = run(undefined), none = run(null);
  assert.equal(plain.D, 300, 'lands on the next kick');
  assert.equal(none.D, 300);
  assert.equal(plain.H, H_BASE * (0.6 + 0.8 * .5) * (300 / D_MIN) ** 2, 'a short hop, raw velocity');
  const g = run({ minLandGapMs: D_MIN, quantizeVel: true });
  assert.equal(g.D, 600, 'flies over the kick closer than D_MIN');
  assert.equal(g.H, H_BASE * (0.6 + 0.8 * quantizeJumpVel(.5)));
  // Halftime: above 170 bpm every second onKick is ghosted unless noHalftime.
  const fast = (opts) => {
    const j = new JumpController(new ParamBus());
    const ks = Array.from({ length: 40 }, (_, i) => i * 340);
    j.setKickTimes(ks);
    let ghosts = 0;
    for (const t of ks) { j.clearFrameFlags(); j.update(t); j.onKick({ tMs: t, vel: .8 }, opts); if (j.pendingGhostKick) ghosts++; }
    return ghosts;
  };
  assert.ok(fast(undefined) > 10, 'today ghosts');
  assert.equal(fast({ noHalftime: true }), 0);
});

test('GrooveMap is built once from immutable data and scores the accent at the landing', () => {
  const song = songs['four-120'];
  const trio = trioFor(song);
  const map = trio.groove;
  trio.seek(30000); trio.seek(5000);
  assert.equal(trio.groove, map, 'seek never rebuilds it');
  const atLaunch = new GrooveMap({ kicks: trio.kicks, timeline: song.timeline, transport: trio.songBeat,
    energyCurves: song.energyCurves, downbeatConfidence: song.beatMetadata.downbeatConfidence, accentAt: 'launch' });
  for (let i = 0; i < atLaunch.role.length; i++) if (atLaunch.role[i] === KickRole.LAUNCH) assert.ok([0, 2].includes(atLaunch.pos[i]), 'literal reading: take off on the 1 and 3');
  for (let i = 0; i < map.role.length; i++) {
    if (map.role[i] !== KickRole.LAUNCH) continue;
    assert.ok([0, 2].includes(map.pos[map.landIdx[i]]), 'shipped: land on the 1 and 3');
  }
});

// ---- M2 fix pass ----

/** gridSong plus loud lead notes on Midio's lane at pseudo-random times
 * (the M2 review's fixture: air jumps used to roll extra tricks and move
 * grammar landings off their kicks). */
function leadSong(o, seed) {
  const d = gridSong(o);
  const rand = mulberry32(seed);
  for (let t = 300; t < d.durationMs; t += 200 + rand() * 900) d.timeline.push({ tMs: t, durMs: 150, pitch: 72, vel: .9, role: 'MELODY', lane: Lane.MIDIO, src: 'audio', pitchConfidence: .9 });
  d.timeline.sort((a, b) => a.tMs - b.tMs);
  return trioSongInputs(d);
}

const HEAT_TRICKS = new Set(['corkscrew', 'tuckpop', 'helicopter', 'doubleflip']);

test('lead notes: tricks only on the grammar trick take-offs, landings on the scheduled kick', () => {
  for (const [name, o, seed] of [['174', { bpm: 174, bars: 64 }, 3], ['waltz', { bpm: 150, numerator: 3, kicks: 'waltz', bars: 64 }, 5], ['120', { bpm: 120, bars: 64 }, 7]]) {
    const song = leadSong(o, seed);
    const trio = trioFor(song);
    const g = trio.groove;
    assert.ok(trio.leads.length > 40, `${name}: lead notes`);
    const trickLaunch = new Map(), landAt = new Map();
    for (let i = 0; i < g.role.length; i++) {
      if (g.role[i] !== KickRole.LAUNCH) continue;
      landAt.set(g.times[i], g.times[g.landIdx[i]]);
      if (g.trickOk[i]) trickLaunch.set(g.times[i], g.heatOpen[i] === 1);
    }
    const starts = [];
    let last = null, flight = null, airJumpsInGrammarFlight = 0;
    for (let k = 1; k * STEP <= song.durationMs; k++) {
      const t = k * STEP;
      trio.update(t);
      const j = trio.jump, tr = trio.performer.trick;
      if (j.airborne && landAt.has(j.jumpStartMs)) flight = { start: j.jumpStartMs, land: landAt.get(j.jumpStartMs) };
      if (j.pendingAirJump && trio._grooveCtx.launchGrammar) airJumpsInGrammarFlight++;
      if (j.pendingLanding && flight) {
        assert.ok(Math.abs(t - flight.land) <= STEP + 1e-6, `${name}: the jump from ${flight.start} lands at ${t.toFixed(1)}, scheduled ${flight.land}`);
        flight = null;
      }
      if (tr && tr !== last) starts.push({ t, start: tr.jumpStartMs, type: tr.type });
      last = tr;
    }
    assert.equal(airJumpsInGrammarFlight, 0, `${name}: no air jump inside a grammar flight`);
    assert.equal(starts.length, trickLaunch.size, `${name}: one trick per trick take-off`);
    for (const s of starts) {
      assert.ok(trickLaunch.has(s.start), `${name}: the trick at ${s.t.toFixed(0)} belongs to a trick take-off`);
      if (HEAT_TRICKS.has(s.type)) assert.equal(trickLaunch.get(s.start), true, `${name}: ${s.type} only with the heat pools open`);
    }
    for (let k = 1; k < starts.length; k++) assert.ok(starts[k].t - starts[k - 1].t >= TRICK_MIN_GAP_MS - 2 * STEP, `${name}: trick gap ${starts[k].t - starts[k - 1].t}`);
  }
});

test('tricks open at phrase starts, the heat pools at 8-bar phrase starts', () => {
  let heat = 0, cold = 0;
  for (const [name, song] of Object.entries(songs)) {
    const g = trioFor(song).groove;
    for (let i = 0; i < g.role.length; i++) {
      if (!g.trickOk[i]) { assert.equal(g.heatOpen[i], 0); continue; }
      const bar = g.bar[g.landIdx[i]];
      assert.ok(((bar % TRICK_PHRASE_BARS) + TRICK_PHRASE_BARS) % TRICK_PHRASE_BARS < 2, `${name}: trick landing in bar ${bar} of its phrase`);
      const open = ((bar % HEAT_BAR_PERIOD) + HEAT_BAR_PERIOD) % HEAT_BAR_PERIOD < HEAT_OPEN_BARS;
      assert.equal(g.heatOpen[i], open ? 1 : 0, `${name}: heat pools at bar ${bar}`);
      if (open) heat++; else cold++;
    }
  }
  assert.ok(heat > 0 && cold > 0, `both pools are exercised (${heat} open, ${cold} closed)`);
  // In the performer: a trick drawn from the hot or fire pool only on an open take-off.
  const song = songs['four-120'];
  const trio = trioFor(song);
  const g = trio.groove;
  const open = new Map();
  for (let i = 0; i < g.role.length; i++) if (g.trickOk[i]) open.set(g.times[i], g.heatOpen[i] === 1);
  let last = null, seen = 0;
  for (let k = 1; k * STEP <= song.durationMs; k++) {
    trio.update(k * STEP);
    const tr = trio.performer.trick;
    if (tr && tr !== last) { seen++; if (HEAT_TRICKS.has(tr.type)) assert.equal(open.get(tr.jumpStartMs), true, `${tr.type} at ${tr.jumpStartMs}`); }
    last = tr;
  }
  assert.ok(seen > 2);
});

test('a non-launch kick still counts toward the halftime parity', () => {
  const song = songs['four-120'];
  const trio = trioFor(song);
  for (let k = 1; k * STEP <= song.durationMs + STEP; k++) trio.update(k * STEP);
  assert.equal(trio.jump.kickCount, trio.kicks.length, 'every kick counted, launch or not');
});

test('a loud downbeat 230 ms after a weak kick is still a landing', () => {
  // Kicks on 1, 2, 3 and a soft off-grid kick 230 ms before the next 1.
  // The first kick D_MIN ahead of any kick is never the downbeat; the
  // strongest kick in reach is.
  const data = gridSong({ bpm: 120, bars: 32 });
  data.timeline = data.timeline.filter(e => !(e.kick && Math.round(e.tMs / 500) % 4 === 3));
  for (let b = 1; b * 2000 < data.durationMs; b++) data.timeline.push({ tMs: b * 2000 - 230, durMs: 60, pitch: 36, vel: .3, role: 'RHYTHM', kick: true, src: 'audio' });
  data.timeline.sort((a, b) => a.tMs - b.tMs);
  const song = trioSongInputs(data);
  const g = trioFor(song).groove;
  let downbeats = 0, landed = 0, soft = 0;
  for (let i = 0; i < g.role.length; i++) {
    if (g.times[i] % 2000 === 0 && g.times[i] > 4000 && g.times[i] < song.durationMs - 4000) { downbeats++; if (g.role[i] === KickRole.LAND) landed++; }
    if (Math.round(g.times[i]) % 2000 === 1770) {
      // the soft kick is off the grid: its accent carries the .6 penalty
      soft++;
      let loud = 0;
      for (let j = 0; j < g.role.length; j++) if (Math.abs(g.times[j] - g.times[i]) <= 1000) loud = Math.max(loud, g.vel[j]);
      const want = quantizeJumpVel(Math.max(g.vel[i], .8 * loud)) * metricWeight(g.pos[i], 4, .8) * .6;
      assert.ok(Math.abs(g.accent[i] - want) < 1e-12, `off-grid accent at ${g.times[i]}`);
    }
  }
  assert.ok(downbeats > 20 && soft > 20);
  assert.ok(landed >= downbeats * .8, `${landed} of ${downbeats} downbeats landed`);
  const { landings, trio } = play(song);
  for (const t of landings) assert.ok(Math.min(...trio.kicks.map(k => Math.abs(k.tMs - t))) <= STEP + 1e-6);
});

/** gridSong at 120 bpm whose analysis bar starts `off` beats late, with the
 * bass louder on the true 1 and 3 (or flat). */
function shiftedBar({ off, dc, accentBass }) {
  const d = gridSong({ bpm: 120, bars: 32 });
  d.downbeatConfidence = dc;
  if (accentBass) for (const e of d.timeline) if (e.role === 'BASS') e.vel = [.9, .45, .75, .45][Math.round((e.tMs - 12) / 500) % 4];
  d.barGrid = d.barGrid.map(b => ({ ...b, ms: b.ms + off * 500, tick: b.tick + off }));
  d.firstBarMs = off * 500;
  return trioSongInputs(d);
}

test('an analysis bar one beat off at low downbeatConfidence: the bass finds the true 1', () => {
  const landings = (g) => {
    const L = [0, 0, 0, 0];
    for (let i = 0; i < g.role.length; i++) if (g.role[i] === KickRole.LAUNCH) L[Math.round(g.times[g.landIdx[i]] / 500) % 4]++;
    return L;
  };
  for (const off of [1, 3]) {
    const g = trioFor(shiftedBar({ off, dc: .2, accentBass: true })).groove;
    assert.equal(g.rotation, (4 - off) % 4, `off ${off}: rotation`);
    const L = landings(g);
    assert.ok(L[0] + L[2] > 0 && L[1] + L[3] === 0, `off ${off}: landings by true beat ${L}`);
    assert.ok(L[0] > L[2], 'the downbeat over the 3');
    assert.equal(g.pos[g.times.indexOf(0)], 0, 'the true 1 is pos 0');
  }
  // No evidence (flat bass) or a confident analysis: the analysis bar stands.
  const flat = trioFor(shiftedBar({ off: 1, dc: .2, accentBass: false })).groove;
  assert.equal(flat.rotation, 0);
  assert.equal(flat.pos[flat.times.indexOf(0)], 3, 'the analysis bar, one beat off');
  assert.equal(trioFor(shiftedBar({ off: 1, dc: .8, accentBass: true })).groove.rotation, 0);
});

test('intensity sets the density: a grounded kick between jumps at moderate intensity, two jumps a bar when hot', () => {
  const song = songs['four-120'];
  const g = trioFor(song).groove;
  // Moderate (fixture I_bar about .6): every bar has a stomp.
  const bars = new Map();
  for (let i = 0; i < g.role.length; i++) {
    const b = g.bar[i];
    if (!bars.has(b)) bars.set(b, 0);
    if (g.role[i] === KickRole.STOMP) bars.set(b, bars.get(b) + 1);
  }
  const last = Math.max(...bars.keys());
  const full = [...bars.entries()].filter(([b]) => b > 0 && b < last);
  assert.ok(full.length > 20);
  for (const [b, stomps] of full) assert.ok(stomps >= 1, `bar ${b}: ${stomps} stomps`);
  // Hot (I_bar 1): the same grid jumps twice a bar, landing on the 1 and the 3.
  const energyCurves = Object.create(song.energyCurves);
  energyCurves.globalEnergyNorm = () => 1;
  const hot = { ...song, energyCurves };
  const h = trioFor(hot).groove;
  assert.ok(h.launches > 1.6 * g.launches, `hot ${h.launches} vs moderate ${g.launches} launches`);
  for (let i = 0; i < h.role.length; i++) if (h.role[i] === KickRole.LAUNCH) assert.ok([0, 2].includes(h.pos[h.landIdx[i]]));
  // The deepest squash of each bar falls on its 1.
  const trio = trioFor(song);
  const depth = new Map();
  for (let k = 1; k * STEP <= song.durationMs; k++) {
    const t = k * STEP;
    trio.update(t);
    const beat = Math.round(t / 500), d = t - beat * 500;
    if (d < 0 || d > 200 || t < 4000) continue;
    depth.set(beat, Math.min(depth.get(beat) ?? 1, trio.midio.scaleY));
  }
  let bars2 = 0, deepest = 0;
  for (let bar = 2; bar * 4 + 3 < song.durationMs / 500 - 2; bar++) {
    const d = [0, 1, 2, 3].map(p => depth.get(bar * 4 + p) ?? 1);
    bars2++;
    if (d[0] < Math.min(d[1], d[2], d[3])) deepest++;
  }
  assert.ok(deepest >= bars2 * .9, `the 1 is the deepest squash in ${deepest} of ${bars2} bars`);
});

test('kicks a steady fraction of a beat off the grid still launch; far off, today\'s kicks run', () => {
  for (const f of [0, .08, .13, .15, .2, .25, .3, .5]) {
    const d = gridSong({ bpm: 120, bars: 24 });
    for (const e of d.timeline) if (e.kick) e.tMs += f * 500;
    d.timeline.sort((a, b) => a.tMs - b.tMs);
    const song = trioSongInputs(d);
    const trio = trioFor(song);
    const m = scoreTrioSync({ TrioPerformance, song }).characters.midio;
    if (f <= .25) {
      assert.ok(trio.groove && trio.groove.launches > 15, `offset ${f}: ${trio.groove?.launches} launches`);
      assert.ok(Math.abs(trio.groove.phaseShift - f) < 1e-9, `offset ${f}: re-centred`);
      assert.ok(m.jumpsPerMin > 20, `offset ${f}: ${m.jumpsPerMin.toFixed(1)} jumps/min`);
    } else {
      // Syncopated against the grid: every kick is today's (no map at all).
      assert.equal(trio.groove, null, `offset ${f}: no grammar`);
      const r = scoreTrioSync({ TrioPerformance, song, trioOptions: { trioGroove: 'reactive' } }).characters.midio;
      assert.equal(m.jumpsPerMin, r.jumpsPerMin);
    }
  }
});

test('the bar-loudness floor: a soft kick inside a loud bar keeps a loud accent', () => {
  const data = gridSong({ bpm: 120, bars: 32 });
  const scatter = [1, .25, .9, .3, .2, 1, .35, .95];
  let k = 0;
  for (const e of data.timeline) if (e.kick) e.vel = scatter[k++ % scatter.length];
  const song = trioSongInputs(data);
  const g = trioFor(song).groove;
  let soft = 0;
  for (let i = 0; i < g.role.length; i++) {
    if (g.pos[i] < 0) continue;
    let loud = 0;
    for (let j = 0; j < g.role.length; j++) if (Math.abs(g.times[j] - g.times[i]) <= 1000) loud = Math.max(loud, g.vel[j]);
    const want = quantizeJumpVel(Math.max(g.vel[i], .8 * loud)) * metricWeight(g.pos[i], 4, .8);
    assert.ok(Math.abs(g.accent[i] - want) < 1e-12, `accent at ${g.times[i]}`);
    if (g.vel[i] < .4 && g.pos[i] === 0) soft++;
  }
  assert.ok(soft > 5, 'soft downbeats exist');
  // ... so the landings stay on the strong beats, not where the loud kicks happen to fall.
  for (let i = 0; i < g.role.length; i++) if (g.role[i] === KickRole.LAUNCH) assert.ok([0, 2].includes(g.pos[g.landIdx[i]]));
});

test('a grammar take-off takes its height from the velocity tier; a stomp pre-dips; the coil leans back', () => {
  const song = songs['four-120'];
  const trio = trioFor(song);
  const g = trio.groove;
  let checked = 0, lastStart = null;
  for (let k = 1; k * STEP <= 30000; k++) {
    trio.update(k * STEP);
    const j = trio.jump;
    if (j.airborne && j.jumpStartMs !== lastStart && g.launchTimes.includes(j.jumpStartMs)) {
      const i = g.times.indexOf(j.jumpStartMs);
      assert.equal(j.H, H_BASE * (0.6 + 0.8 * quantizeJumpVel(trio.kicks[i].vel)), `height at ${j.jumpStartMs}`);
      checked++;
    }
    lastStart = j.airborne ? j.jumpStartMs : null;
  }
  assert.ok(checked > 5);
  // The performer alone (no strut: beatPeriodMs 0), grounded.
  const pose = (ctx, nowMs = 1000) => {
    const p = new MidioPerformer(1);
    const midio = { leanDeg: 0, scaleX: 1, scaleY: 1, y: 0 };
    const jump = { airborne: false, jumpStartMs: 0, beatPeriodMs: 0, lastLaunchVel: .5, D: 500 };
    p.update(nowMs, STEP / 1000, midio, jump, { displayM: 1 }, 0, null, null,
      { launchGrammar: false, trickOk: false, heatOpen: false, launchSeq: 0, nextLaunchMs: Infinity, coilMs: 0, nextStompMs: Infinity, nextStompAmp: 0, ...ctx });
    return midio;
  };
  const rest = pose({});
  assert.deepEqual([rest.scaleX, rest.scaleY, rest.leanDeg], [1, 1, 0]);
  const dip = pose({ nextStompMs: 1020, nextStompAmp: .12 });
  assert.ok(Math.abs(dip.scaleY - (1 - .06 * .25)) < 1e-12, `pre-dip 20 ms before a stomp (${dip.scaleY})`);
  const shallow = pose({ nextStompMs: 1020, nextStompAmp: .036 });
  assert.ok(Math.abs(shallow.scaleY - (1 - .036 * .25)) < 1e-12, 'never deeper than the stomp itself');
  const coil = pose({ nextLaunchMs: 1030, coilMs: 120 });
  const k2 = (1 - 30 / 120) ** 2;
  assert.ok(Math.abs(coil.leanDeg - (-4 * k2)) < 1e-12, `coil lean (${coil.leanDeg})`);
  assert.ok(Math.abs(coil.scaleY - (1 - .1 * k2)) < 1e-12 && Math.abs(coil.scaleX - (1 + .06 * k2)) < 1e-12);
});

test('a re-launch inside a grammar flight keeps that take-off\'s trick decision', () => {
  const run = (relaunchTrickOk) => {
    const p = new MidioPerformer(3);
    const midio = () => ({ leanDeg: 0, scaleX: 1, scaleY: 1, y: 50 });
    const jump = { airborne: true, jumpStartMs: 1000, beatPeriodMs: 500, lastLaunchVel: .9, D: 1000 };
    const ctx = { launchGrammar: true, trickOk: true, heatOpen: false, launchSeq: 1, nextLaunchMs: Infinity, coilMs: 0, nextStompMs: Infinity, nextStompAmp: 0 };
    p.update(1000, STEP / 1000, midio(), jump, { displayM: 1 }, 0, null, null, ctx);
    const first = p.trick;
    // An air jump (or a retarget) moves jumpStartMs; the grammar dispatched no new take-off.
    jump.jumpStartMs = 1300; ctx.trickOk = relaunchTrickOk;
    p.update(1400, STEP / 1000, midio(), jump, { displayM: 1 }, 0, null, null, ctx);
    return { first, after: p.trick };
  };
  const a = run(true);
  assert.ok(a.first, 'the grammar trick take-off tricks');
  assert.equal(a.after, a.first, 'no re-roll on a re-launch, even with trickOk still set');
  const b = run(false);
  assert.equal(b.after, b.first, 'and no cut mid-trick either');
});

test('isolated kicks (nothing to land on within D_MAX) keep today\'s jump instead of only stomping', () => {
  // 3/4 at 140 bpm with kicks on the 1 only: a bar is 1286 ms, past D_MAX.
  const song = trioSongInputs(gridSong({ bpm: 140, numerator: 3, kicks: 'waltz', bars: 32 }));
  const trio = trioFor(song);
  assert.equal(trio.groove, null, 'every kick is today\'s, so no map');
  const g = scoreTrioSync({ TrioPerformance, song }).characters.midio;
  const r = scoreTrioSync({ TrioPerformance, song, trioOptions: { trioGroove: 'reactive' } }).characters.midio;
  assert.ok(g.jumpsPerMin > 30 && g.jumpsPerMin === r.jumpsPerMin, `${g.jumpsPerMin} jumps/min, reactive ${r.jumpsPerMin}`);
  // The last kick of a run still stomps (four-120 ends on a grounded kick).
  const f = trioFor(songs['four-120']).groove;
  assert.equal([...f.role].filter(x => x === KickRole.LEGACY).length, 0);
});
