// Synthetic songs with a known beat grid, for the trio's song-clock tests and
// the sync instrument (TrioSyncScore.js). Each fixture is shaped exactly like
// an analysis result, so it loads through the real Conductor and transport.
// Deterministic: no randomness, no clock reads.
import { synthesizeEnergyCurves } from '../core/EnergyCurvesSynth.js';
import { Lane } from '../core/Casting.js';

/** Beat onset times for a tempo map: piecewise-constant periods starting at
 * each segment's tMs, beats counted from 0 ms. */
function beatTimes(segments, durationMs) {
  const out = [];
  let t = 0, si = 0;
  while (t < durationMs) {
    out.push(t);
    while (si + 1 < segments.length && segments[si + 1].tMs <= t) si++;
    const period = segments[si].beatPeriodMs;
    const next = si + 1 < segments.length ? segments[si + 1].tMs : Infinity;
    // A boundary inside this beat: finish the beat on the new period, the
    // same piecewise integration SongBeatTransport performs.
    if (t + period > next) {
      const done = (next - t) / period;
      t = next + (1 - done) * segments[si + 1].beatPeriodMs;
    } else t += period;
  }
  return out;
}

/**
 * @param {object} o
 * @param {number} [o.bpm]
 * @param {number} [o.numerator]   beats per bar (4 or 3)
 * @param {number} [o.bars]
 * @param {number} [o.confidence]  the analysis' tempo confidence
 * @param {'four'|'oneThree'|'waltz'} [o.kicks] where kicks fall in the bar
 * @param {boolean} [o.freeTime]
 * @param {boolean} [o.drift]      a drifting localTempo map (±4%)
 * @param {boolean} [o.build]      a crescendo into the second half (buildUp)
 * @param {boolean} [o.leads]      loud lead notes on Midio's lane at irregular
 *   times, 200-1100 ms apart (they trigger his air jumps)
 * @param {boolean} [o.hats]       a closed hat once per beat (default true)
 * @param {number} [o.hatPhase]    where in the beat that hat falls (.5: straight
 *   eighths; .66: a shuffle)
 * @param {'all'|null} [o.snares]  'all' puts a snare on every beat (default: on
 *   the non-kick beats of 1&3 and waltz patterns only)
 */
export function gridSong({ bpm = 120, numerator = 4, bars = 32, confidence = .9, kicks = 'four',
  freeTime = false, drift = false, build = false, leads = false, hats = true, hatPhase = .5, snares = null } = {}) {
  const period = 60000 / bpm;
  const localTempo = [];
  if (drift) {
    const factors = [1, .96, 1.04, .98, 1.02, 1];
    const span = 8 * numerator * period;
    factors.forEach((f, i) => localTempo.push({ tMs: i * span, beatPeriodMs: period * f,
      confidence: Math.max(.2, confidence - .05 * (i % 2)), firstBeatMs: i * span, phaseConfidence: confidence }));
  }
  const segments = localTempo.length ? localTempo : [{ tMs: 0, beatPeriodMs: period }];
  // Duration: integrate the requested bar count over the map.
  const total = bars * numerator;
  const all = beatTimes(segments, total * period * 1.2);
  const durationMs = Math.round(all[Math.min(total, all.length - 1)]);
  const beats = beatTimes(segments, durationMs);
  const timeline = [];
  const barGrid = [];
  beats.forEach((tMs, i) => {
    const pos = i % numerator;
    const bar = Math.floor(i / numerator);
    const next = beats[i + 1] ?? tMs + period;
    const beatMs = next - tMs;
    if (pos === 0) barGrid.push({ ms: tMs, numerator, denominator: 4, tick: i });
    const swellVel = build ? Math.min(1, .35 + .65 * Math.max(0, (bar - bars * .25) / (bars * .5))) : .85;
    const kick = kicks === 'four' ? true : kicks === 'oneThree' ? pos === 0 || pos === 2 : pos === 0;
    if (kick) timeline.push({ tMs, durMs: 80, pitch: 36, vel: pos === 0 ? swellVel : swellVel * .9, role: 'RHYTHM', kick: true, src: 'audio' });
    if (hats) timeline.push({ tMs: hatPhase === .5 ? tMs + beatMs / 2 : tMs + beatMs * hatPhase, durMs: 40, pitch: 42, vel: .45, role: 'RHYTHM', kick: false, src: 'audio' });
    if (snares === 'all' || (kicks !== 'four' && !kick)) timeline.push({ tMs, durMs: 60, pitch: 38, vel: .6, role: 'RHYTHM', kick: false, src: 'audio' });
    timeline.push({ tMs: tMs + 12, durMs: beatMs * .8, pitch: 40 + (bar % 4) * 2, vel: .7, role: 'BASS', lane: Lane.BROSHI, src: 'audio' });
    if (pos % 2 === 0) timeline.push({ tMs: tMs + beatMs * .25, durMs: beatMs, pitch: 64 + (i % 7), vel: .7,
      role: 'MELODY', lane: Lane.MIDASUS, src: 'audio', pitchConfidence: .9 });
  });
  if (leads) {
    // A fixed irregular gap sequence (no randomness): 200 + (k * 577 mod 900) ms.
    for (let t = 300, k = 1; t < durationMs; t += 200 + (k++ * 577) % 900) timeline.push({ tMs: t, durMs: 150, pitch: 72, vel: .9,
      role: 'MELODY', lane: Lane.MIDIO, src: 'audio', pitchConfidence: .9 });
  }
  timeline.sort((a, b) => a.tMs - b.tMs);
  return {
    timeline, durationMs, bpm, beatPeriodMs: period, confidence: freeTime ? 0 : confidence,
    phaseConfidence: confidence, downbeatConfidence: .8, meterConfidence: .8,
    freeTime, firstBarMs: 0, localTempo, barGrid: freeTime ? [] : barGrid,
    energyCurves: synthesizeEnergyCurves(timeline, durationMs),
  };
}

/** The fixture set the sync instrument and its tests share. */
export function syncFixtures() {
  return {
    'four-90': gridSong({ bpm: 90, numerator: 4, bars: 32 }),
    'four-120': gridSong({ bpm: 120, numerator: 4, bars: 48, build: true }),
    'four-174': gridSong({ bpm: 174, numerator: 4, bars: 48 }),
    'one-three-120': gridSong({ bpm: 120, numerator: 4, kicks: 'oneThree', bars: 48 }),
    'waltz-150': gridSong({ bpm: 150, numerator: 3, kicks: 'waltz', bars: 64 }),
    'drift-112': gridSong({ bpm: 112, numerator: 4, drift: true, bars: 48 }),
    'lead-174': gridSong({ bpm: 174, numerator: 4, bars: 64, leads: true }),
    'lead-waltz': gridSong({ bpm: 150, numerator: 3, kicks: 'waltz', bars: 64, leads: true }),
    'free-time': gridSong({ bpm: 120, freeTime: true, bars: 32 }),
  };
}
