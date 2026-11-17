// TrioSyncScore: a headless replay of the trio on its fixed 120 Hz lattice that
// measures how the three bodies sit on the song's beat grid. It is the
// instrument the Groove Lock milestones are judged with (docs/touring-trio-groove-lock.md).
//
// The replay drives a TrioPerformance class handed in by the caller, so the
// same scorer can measure an older checkout's trio (tools/trio-sync-review.mjs
// --before) against today's on identical analysis data. The song grid comes
// from this checkout's SongBeatTransport, built the way Simulation builds it.
//
// The song beat is the felt beat GridAnchor gives the trio: the analysis
// grid folded by one octave factor into 75-150 bpm, so a double-time grid is
// scored against the beat a listener taps, for every checkout alike.
//
// Per character:
//   bas          mean over grid beats of exp(-d^2 / (2*50^2)), d = distance
//                from the beat to the nearest visual beat. Visual beats are
//                local maxima of -d|v|/dt (an impact: speed collapsing) plus
//                local minima of scaleY (a squash).
//   offsetMs     signed mean of d over beats with |d| < period/2 (visual -
//                grid; negative is early). Target -40..+20 ms.
//   coverage70   share of grid beats with a visual beat within 70 ms.
//   phaseLockR   |mean e^{i(theta - 2*pi*phi_song)}| over gridded steps: 1 is
//                a fixed phase relation to the song, ~0 is free-running.
//   downbeatRatio  mean accent within 70 ms of downbeats / of other beats.
// Midio only: groundedKickPct (steps on the floor while kicks are sounding)
// and tricksPerMin.
import { Conductor } from '../core/Conductor.js';
import { ParamBus } from '../core/ParamBus.js';
import { SongBeatTransport } from '../sim/SongBeatTransport.js';
import { GridAnchor } from '../sim/GridAnchor.js';

export const SYNC_STEP_MS = 1000 / 120;
const TWO_PI = Math.PI * 2;
const BAS_SIGMA_MS = 50;
const COVER_MS = 70;
const KICK_SECTION_GAP_MS = 1000;

/** Normalise a flat analysis result (what audioToTimeline returns, or a
 * dump of a live conductor) into the arguments Simulation hands the trio. */
export function trioSongInputs(data, { seed = 315 } = {}) {
  const conductor = new Conductor();
  conductor.load(data);
  return { timeline: conductor.timeline, durationMs: conductor.durationMs, bpm: data.bpm || 120,
    barGrid: conductor.barGrid, beatMetadata: conductor.beatMetadata, energyCurves: data.energyCurves || null,
    sections: data.sections || [], dropCues: data.dropCues || [], seed: data.seed ?? seed,
    analyzedThroughMs: data.analyzedThroughMs ?? null };
}

/** The song clock exactly as Simulation constructs it. */
export function songTransport(song) {
  return new SongBeatTransport({ ...song.beatMetadata, bpm: song.beatMetadata?.bpm ?? song.bpm });
}

function percentile(sorted, q) {
  if (!sorted.length) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))));
  return sorted[i];
}

/** Distribution of the transport's confidence, sampled every `stepMs`. */
export function confidenceDistribution(transport, durationMs, stepMs = 250) {
  const values = [], raw = [];
  const snap = {};
  let si = 0;
  for (let t = 0; t <= durationMs; t += stepMs) {
    values.push(transport.writeSnapshot(t, snap).confidence);
    // The segment's own confidence even when the song is free-time: what
    // the grid would offer if the meter decision were overruled.
    while (si + 1 < transport.segments.length && transport.segments[si + 1].tMs <= t) si++;
    raw.push(transport.segments[si].confidence ?? transport.confidence);
  }
  const sorted = [...values].sort((a, b) => a - b);
  const rawSorted = [...raw].sort((a, b) => a - b);
  const share = (pred, list = values) => list.length ? list.filter(pred).length / list.length : 0;
  const segments = transport.segments.map(s => ({ tMs: Math.round(s.tMs), periodMs: +s.beatPeriodMs.toFixed(2),
    confidence: Number.isFinite(s.confidence) ? +s.confidence.toFixed(3) : null }));
  return { samples: values.length, stepMs, freeTime: transport.freeTime, topLevel: transport.confidence,
    min: sorted[0] ?? null, p05: percentile(sorted, .05), p25: percentile(sorted, .25), p50: percentile(sorted, .5),
    p75: percentile(sorted, .75), p95: percentile(sorted, .95), max: sorted.at(-1) ?? null,
    above05: share(v => v > .05), above20: share(v => v > .2), above50: share(v => v > .5), above70: share(v => v > .7),
    segmentConfidence: { p05: percentile(rawSorted, .05), p25: percentile(rawSorted, .25), p50: percentile(rawSorted, .5),
      p75: percentile(rawSorted, .75), p95: percentile(rawSorted, .95), above05: share(v => v > .05, raw), above70: share(v => v > .7, raw) },
    segmentCount: transport.segments.length, segments };
}

/** Indices of visual beats: impacts (local maxima of -d|v|/dt) and squashes
 * (local minima of scaleY). Returns { times, accent } where accent is a
 * per-step normalised strength used for the downbeat ratio. */
function visualBeats(times, y, scaleY, stepMs) {
  const n = y.length, dt = stepMs / 1000;
  const decel = new Float64Array(n), squash = new Float64Array(n);
  let prevSpeed = 0;
  for (let k = 1; k < n; k++) {
    const speed = Math.abs((y[k] - y[k - 1]) / dt);
    decel[k] = -(speed - prevSpeed) / dt;
    prevSpeed = speed;
    squash[k] = Math.max(0, 1 - scaleY[k]);
  }
  const positives = [...decel].filter(v => v > 0).sort((a, b) => a - b);
  const decelScale = percentile(positives, .99) || 0;
  const squashes = [...squash].filter(v => v > 0).sort((a, b) => a - b);
  const squashScale = percentile(squashes, .99) || 0;
  const accent = new Float64Array(n);
  for (let k = 0; k < n; k++) accent[k] = Math.max(decelScale > 0 ? decel[k] / decelScale : 0, squashScale > 0 ? squash[k] / squashScale : 0);
  const candidates = [];
  const decelFloor = .35 * decelScale;
  for (let k = 1; k + 1 < n; k++) {
    if (decelScale > 0 && decel[k] > decelFloor && decel[k] > decel[k - 1] && decel[k] >= decel[k + 1]) candidates.push({ k, s: decel[k] / decelScale });
    if (squash[k] > .015 && scaleY[k] < scaleY[k - 1] && scaleY[k] <= scaleY[k + 1]) candidates.push({ k, s: squash[k] / Math.max(1e-9, squashScale) });
  }
  // One visual beat per 60 ms: keep the strongest.
  candidates.sort((a, b) => a.k - b.k);
  const kept = [];
  const minGap = Math.max(1, Math.round(60 / stepMs));
  for (const c of candidates) {
    const last = kept.at(-1);
    if (last && c.k - last.k < minGap) { if (c.s > last.s) kept[kept.length - 1] = c; }
    else kept.push(c);
  }
  return { times: kept.map(c => times[c.k]), accent };
}

function nearest(sorted, t, cursor) {
  let i = cursor.i;
  while (i + 1 < sorted.length && sorted[i + 1] <= t) i++;
  cursor.i = i;
  let best = Infinity;
  for (const j of [i, i + 1]) if (j >= 0 && j < sorted.length && Math.abs(sorted[j] - t) < Math.abs(best)) best = sorted[j] - t;
  return best;
}

function characterScore({ times, y, scaleY, theta, songPhase, gridded, gridBeats, stepMs }) {
  const { times: beats, accent } = visualBeats(times, y, scaleY, stepMs);
  let bas = 0, covered = 0, offSum = 0, offN = 0;
  const cursor = { i: -1 };
  for (const g of gridBeats) {
    const d = beats.length ? nearest(beats, g.tMs, cursor) : Infinity;
    bas += Math.exp(-(d * d) / (2 * BAS_SIGMA_MS * BAS_SIGMA_MS));
    if (Math.abs(d) <= COVER_MS) covered++;
    if (Math.abs(d) < g.periodMs / 2) { offSum += d; offN++; }
  }
  let c = 0, s = 0, m = 0;
  for (let k = 0; k < theta.length; k++) {
    if (!gridded[k]) continue;
    const a = theta[k] - TWO_PI * songPhase[k];
    c += Math.cos(a); s += Math.sin(a); m++;
  }
  // Accent at each grid beat: the strongest normalised impact/squash within 70 ms.
  let down = 0, downN = 0, other = 0, otherN = 0;
  const w = Math.round(COVER_MS / stepMs);
  for (const g of gridBeats) {
    let peak = 0;
    for (let k = Math.max(0, g.k - w); k <= Math.min(accent.length - 1, g.k + w); k++) peak = Math.max(peak, accent[k]);
    if (g.downbeat) { down += peak; downN++; } else { other += peak; otherN++; }
  }
  const n = gridBeats.length;
  return {
    bas: n ? bas / n : null,
    offsetMs: offN ? offSum / offN : null,
    coverage70: n ? covered / n : null,
    phaseLockR: m ? Math.hypot(c, s) / m : null,
    downbeatRatio: downN && otherN && other > 0 ? (down / downN) / (other / otherN) : null,
    visualBeatsPerMin: times.length > 1 ? beats.length / ((times.at(-1) - times[0]) / 60000) : 0,
  };
}

/**
 * Replay one song through a TrioPerformance class and score it.
 * @param {object} p
 * @param {Function} p.TrioPerformance  the class under test (any checkout)
 * @param {object} p.song   trioSongInputs(...) output
 * @param {object} [p.trioOptions]  extra constructor options (e.g. trioGroove)
 * @param {number} [p.fromMs] ignore the first part of the song when scoring
 */
export function scoreTrioSync({ TrioPerformance, song, trioOptions = {}, fromMs = 2000, toMs = song.durationMs,
  stepMs = SYNC_STEP_MS } = {}) {
  const transport = songTransport(song);
  const felt = new GridAnchor(transport);
  const trio = new TrioPerformance({ ...song, paramBus: new ParamBus(), songBeat: transport, ...trioOptions });
  const steps = Math.floor(toMs / stepMs);
  const n = steps + 1;
  const times = new Float64Array(n), songPhase = new Float64Array(n);
  const gridded = new Uint8Array(n);
  const chars = ['midio', 'broshi', 'midasus'].map(() => ({ y: new Float64Array(n), scaleY: new Float64Array(n), theta: new Float64Array(n) }));
  const airborne = new Uint8Array(n);
  let tricks = 0, lastTrick = null;
  const gridBeats = [];
  let prevBeat = null;
  const sample = (k, t) => {
    times[k] = t;
    const s = felt.update(t).beat;
    const freeTime = transport.freeTime;
    songPhase[k] = s.phase01;
    gridded[k] = freeTime ? 0 : 1;
    if (!freeTime && prevBeat !== null && s.beatIndex !== prevBeat && t >= fromMs) {
      gridBeats.push({ tMs: t - s.phase01 * s.periodMs, k: Math.round((t - s.phase01 * s.periodMs) / stepMs),
        periodMs: s.periodMs, downbeat: ((s.beatIndex % s.numerator) + s.numerator) % s.numerator === 0 });
    }
    prevBeat = s.beatIndex;
    const m = trio.midio, b = trio.broshi, f = trio.midasus;
    chars[0].y[k] = m.y; chars[0].scaleY[k] = m.scaleY; chars[0].theta[k] = trio.ensemble.phase(0);
    chars[1].y[k] = b.hopY; chars[1].scaleY[k] = b.squashY; chars[1].theta[k] = trio.ensemble.phase(1);
    chars[2].y[k] = -f.p.y; chars[2].scaleY[k] = 1; chars[2].theta[k] = trio.ensemble.phase(2);
    airborne[k] = trio.jump.airborne ? 1 : 0;
    const trick = trio.performer.trick;
    if (trick && trick !== lastTrick && t >= fromMs) tricks++;
    lastTrick = trick;
  };
  sample(0, 0);
  for (let k = 1; k < n; k++) { trio.update(k * stepMs); sample(k, k * stepMs); }
  trio.dispose?.();
  // Score only from fromMs: the opening seconds are the oscillators' spin-up.
  const k0 = Math.min(n - 1, Math.ceil(fromMs / stepMs));
  const slice = (a) => a.subarray(k0);
  const sliceTimes = slice(times), sliceGridded = slice(gridded), slicePhase = slice(songPhase);
  const beats = gridBeats.map(g => ({ ...g, k: g.k - k0 })).filter(g => g.k >= 0 && g.k < n - k0);
  const out = {};
  ['midio', 'broshi', 'midasus'].forEach((name, i) => {
    out[name] = characterScore({ times: sliceTimes, y: slice(chars[i].y), scaleY: slice(chars[i].scaleY),
      theta: slice(chars[i].theta), songPhase: slicePhase, gridded: sliceGridded, gridBeats: beats, stepMs });
  });
  // Grounded share while kicks are sounding (a kick within 1 s either side).
  const kicks = song.timeline.filter(e => e.role === 'RHYTHM' && e.kick && e.vel >= .2).map(e => e.tMs);
  let kc = 0, inKick = 0, grounded = 0;
  for (let k = k0; k < n; k++) {
    const t = times[k];
    while (kc + 1 < kicks.length && kicks[kc + 1] <= t) kc++;
    const prev = kicks[kc] <= t ? kicks[kc] : -Infinity;
    const next = kicks[kc] > t ? kicks[kc] : kicks[kc + 1] ?? Infinity;
    if (t - prev <= KICK_SECTION_GAP_MS && next - t <= KICK_SECTION_GAP_MS) { inKick++; if (!airborne[k]) grounded++; }
  }
  const minutes = Math.max(1e-9, (toMs - fromMs) / 60000);
  out.midio.groundedKickPct = inKick ? 100 * grounded / inKick : null;
  out.midio.tricksPerMin = tricks / minutes;
  return { durationMs: toMs, fromMs, steps, gridBeats: beats.length, kickSectionSteps: inKick, characters: out };
}

/** Every step's ensemble phases, swells, poses and companion state, as one
 * string. Two trios that produce the same string moved bit-identically (JSON
 * prints the shortest round-trip form of each double). */
export function trioTrajectory({ TrioPerformance, song, trioOptions = {}, toMs = 30000, stepMs = SYNC_STEP_MS }) {
  const trio = new TrioPerformance({ ...song, paramBus: new ParamBus(), ...trioOptions });
  const rows = [];
  for (let k = 1; k * stepMs <= toMs + 1e-6; k++) {
    trio.update(k * stepMs);
    const en = trio.ensemble, m = trio.midio, b = trio.broshi, f = trio.midasus;
    rows.push([en.theta[0], en.theta[1], en.theta[2], en.swell(0), en.swell(1), en.swell(2), en.K, en.r,
      m.screenX, m.y, m.scaleX, m.scaleY, m.leanDeg, trio.jump.airborne,
      b.renderX, b.hopY, b.squashY, b._swell, b._lastBarPeriodMs, b._echoHopAnchorMs, b.surgeUntilMs, b.state, b.neckAngle,
      f.p.x, f.p.y, f.pulse]);
  }
  trio.dispose?.();
  return JSON.stringify(rows);
}

/** Wall time of a cold seek (full rebuild from 0) to `atMs`, median of runs. */
export function measureSeekRebuild({ TrioPerformance, song, trioOptions = {}, atMs = 500000, runs = 3, now = () => performance.now() }) {
  const t = Math.min(atMs, song.durationMs);
  const trio = new TrioPerformance({ ...song, paramBus: new ParamBus(), songBeat: songTransport(song), ...trioOptions });
  const samples = [];
  for (let i = 0; i < runs; i++) { const a = now(); trio.seek(t); samples.push(now() - a); }
  trio.dispose?.();
  samples.sort((a, b) => a - b);
  return { atMs: t, runs, medianMs: samples[Math.floor(runs / 2)], samplesMs: samples };
}
