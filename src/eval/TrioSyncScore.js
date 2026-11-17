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
//   offsetInTarget  offsetMs inside the plan's target band
//                [OFFSET_TARGET_MS.min, OFFSET_TARGET_MS.max] (M3: the M1/M2
//                records never checked it).
//   coverage70   share of grid beats with a visual beat within 70 ms.
//   andBas, andCoverage70  the same Gaussian and 70 ms window against the
//                off-beats (grid beat + period/2): Broshi's echo hop answers
//                Midio on the "and" by design, which on-beat BAS cannot see.
//   phaseLockR   |mean e^{i(theta - 2*pi*phi_song)}| over gridded steps: 1 is
//                a fixed phase relation to the song clock, ~0 is free-running.
//                It is measured against the same GridAnchor fold the trio
//                locks to, so it is an internal clock lock: it says nothing
//                about visible motion (BAS, coverage70 do) and a wrong
//                tactus parity would still score 1. Ground truth, where a
//                generated song has it, is truthOffsetMs below.
//   downbeatRatio  mean accent within 70 ms of downbeats / of other beats.
//                Downbeats come from ground truth when given, else from the
//                analysis' bar phase, which is trusted only at
//                downbeatConfidence >= DOWNBEAT_MIN_CONFIDENCE: below it the
//                ratio is null (downbeatRatioRaw keeps the number) and
//                downbeatSource says 'unreliable'. Current analyses put the
//                bar one or three beats off on generated songs at .19-.22.
// With `truth` ({ bpm, firstBeatMs = 0, beatsPerBar = 4 }, the generator's
// own beat grid, e.g. tools/gen-song-wav.mjs's sidecar bpm), per character:
//   truthOffsetMs  circular mean of theta against the true beat, in ms
//                (each character's ANCHOR_OFFSET pocket included).
//   truthR       phase lock against the true beat.
// and per song truthBarPhase: where the true downbeats fall on the felt bar.
// midasusBank scores Midasus on the motion her ensemble phase drives: the
// phase-driven part of her bank (Midasus.bankBeat; for a checkout without it,
// that checkout's formula 0.08*sin(theta_2)). Her `midasus` row reads her
// y, which follows her melody darts, so its BAS does not move with her phase.
// Visual beats of the bank are its turning points (the same impact detector
// on the rotation: angular speed collapsing).
// Midio only: groundedKickPct (steps on the floor while kicks are sounding),
// tricksPerMin, jumpsPerMin (take-offs, landing-tie relaunches included) and
// landOnKickPct (landings within one step of a kick).
import { Conductor } from '../core/Conductor.js';
import { ParamBus } from '../core/ParamBus.js';
import { SongBeatTransport } from '../sim/SongBeatTransport.js';
import { GridAnchor } from '../sim/GridAnchor.js';

export const SYNC_STEP_MS = 1000 / 120;
const TWO_PI = Math.PI * 2;
const BAS_SIGMA_MS = 50;
const COVER_MS = 70;
const KICK_SECTION_GAP_MS = 1000;
export const DOWNBEAT_MIN_CONFIDENCE = 0.5;
/** The plan's target band for a character's signed visual-beat offset. */
export const OFFSET_TARGET_MS = Object.freeze({ min: -40, max: 20 });
/** Characters scored per song, in table order. */
export const SYNC_CHARACTERS = Object.freeze(['midio', 'broshi', 'midasus', 'midasusBank']);

/** Normalise a ground-truth beat grid: { bpm, firstBeatMs?, beatsPerBar? }. */
export function truthGrid(truth) {
  if (!truth || !(truth.bpm > 0)) return null;
  const periodMs = 60000 / truth.bpm;
  return { periodMs, firstBeatMs: Number(truth.firstBeatMs) || 0, beatsPerBar: truth.beatsPerBar || 4 };
}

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

function characterScore({ times, y, scaleY, theta, songPhase, gridded, gridBeats, stepMs, truthPhase = null, truthPeriodMs = 0 }) {
  const { times: beats, accent } = visualBeats(times, y, scaleY, stepMs);
  let bas = 0, covered = 0, offSum = 0, offN = 0, andBas = 0, andCovered = 0;
  const cursor = { i: -1 }, andCursor = { i: -1 };
  for (const g of gridBeats) {
    const d = beats.length ? nearest(beats, g.tMs, cursor) : Infinity;
    bas += Math.exp(-(d * d) / (2 * BAS_SIGMA_MS * BAS_SIGMA_MS));
    if (Math.abs(d) <= COVER_MS) covered++;
    if (Math.abs(d) < g.periodMs / 2) { offSum += d; offN++; }
    const a = beats.length ? nearest(beats, g.tMs + g.periodMs / 2, andCursor) : Infinity;
    andBas += Math.exp(-(a * a) / (2 * BAS_SIGMA_MS * BAS_SIGMA_MS));
    if (Math.abs(a) <= COVER_MS) andCovered++;
  }
  let c = 0, s = 0, m = 0, tc = 0, ts = 0;
  for (let k = 0; k < theta.length; k++) {
    if (!gridded[k]) continue;
    const a = theta[k] - TWO_PI * songPhase[k];
    c += Math.cos(a); s += Math.sin(a); m++;
    if (truthPhase) { const b = theta[k] - TWO_PI * truthPhase[k]; tc += Math.cos(b); ts += Math.sin(b); }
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
  const offsetMs = offN ? offSum / offN : null;
  return {
    bas: n ? bas / n : null,
    offsetMs,
    offsetInTarget: offsetMs == null ? null : offsetMs >= OFFSET_TARGET_MS.min && offsetMs <= OFFSET_TARGET_MS.max,
    coverage70: n ? covered / n : null,
    andBas: n ? andBas / n : null,
    andCoverage70: n ? andCovered / n : null,
    phaseLockR: m ? Math.hypot(c, s) / m : null,
    downbeatRatio: downN && otherN && other > 0 ? (down / downN) / (other / otherN) : null,
    visualBeatsPerMin: times.length > 1 ? beats.length / ((times.at(-1) - times[0]) / 60000) : 0,
    truthOffsetMs: truthPhase && m ? Math.atan2(ts, tc) / TWO_PI * truthPeriodMs : null,
    truthR: truthPhase && m ? Math.hypot(tc, ts) / m : null,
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
  stepMs = SYNC_STEP_MS, truth = null } = {}) {
  const transport = songTransport(song);
  const tg = truthGrid(truth);
  const truthBarMs = tg ? tg.periodMs * tg.beatsPerBar : 0;
  const downbeatConfidence = song.beatMetadata?.downbeatConfidence ?? null;
  const downbeatSource = tg ? 'truth' : downbeatConfidence != null && downbeatConfidence >= DOWNBEAT_MIN_CONFIDENCE ? 'analysis' : 'unreliable';
  const felt = new GridAnchor(transport);
  const trio = new TrioPerformance({ ...song, paramBus: new ParamBus(), songBeat: transport, ...trioOptions });
  const steps = Math.floor(toMs / stepMs);
  const n = steps + 1;
  const times = new Float64Array(n), songPhase = new Float64Array(n);
  const truthPhase = tg ? new Float64Array(n) : null;
  const gridded = new Uint8Array(n);
  const chars = SYNC_CHARACTERS.map(() => ({ y: new Float64Array(n), scaleY: new Float64Array(n), theta: new Float64Array(n) }));
  const airborne = new Uint8Array(n);
  let tricks = 0, lastTrick = null, jumps = 0, lastJumpStart = null;
  const landings = [];
  const gridBeats = [];
  let prevBeat = null;
  const sample = (k, t) => {
    times[k] = t;
    const s = felt.update(t).beat;
    const freeTime = transport.freeTime;
    songPhase[k] = s.phase01;
    if (truthPhase) { const x = (t - tg.firstBeatMs) / tg.periodMs; truthPhase[k] = x - Math.floor(x); }
    gridded[k] = freeTime ? 0 : 1;
    if (!freeTime && prevBeat !== null && s.beatIndex !== prevBeat && t >= fromMs) {
      const gMs = t - s.phase01 * s.periodMs;
      let downbeat = ((s.beatIndex % s.numerator) + s.numerator) % s.numerator === 0;
      if (tg) downbeat = Math.abs(gMs - (tg.firstBeatMs + Math.round((gMs - tg.firstBeatMs) / truthBarMs) * truthBarMs)) < s.periodMs / 4;
      gridBeats.push({ tMs: gMs, k: Math.round(gMs / stepMs), periodMs: s.periodMs, downbeat });
    }
    prevBeat = s.beatIndex;
    const m = trio.midio, b = trio.broshi, f = trio.midasus;
    chars[0].y[k] = m.y; chars[0].scaleY[k] = m.scaleY; chars[0].theta[k] = trio.ensemble.phase(0);
    chars[1].y[k] = b.hopY; chars[1].scaleY[k] = b.squashY; chars[1].theta[k] = trio.ensemble.phase(1);
    chars[2].y[k] = -f.p.y; chars[2].scaleY[k] = 1; chars[2].theta[k] = trio.ensemble.phase(2);
    chars[3].y[k] = Number.isFinite(f.bankBeat) ? f.bankBeat : 0.08 * Math.sin(trio.ensemble.phase(2));
    chars[3].scaleY[k] = 1; chars[3].theta[k] = trio.ensemble.phase(2);
    airborne[k] = trio.jump.airborne ? 1 : 0;
    if (t >= fromMs) {
      if (trio.jump.airborne && trio.jump.jumpStartMs !== lastJumpStart) jumps++;
      if (trio.jump.pendingLanding) landings.push(t);
    }
    lastJumpStart = trio.jump.airborne ? trio.jump.jumpStartMs : null;
    const trick = trio.performer.trick;
    if (trick && trick !== lastTrick && t >= fromMs) tricks++;
    lastTrick = trick;
  };
  sample(0, 0);
  for (let k = 1; k < n; k++) { trio.update(k * stepMs); sample(k, k * stepMs); }
  trio.dispose?.();
  // Score only from fromMs: the opening seconds are the oscillators' spin-up.
  const k0 = Math.min(n - 1, Math.ceil(fromMs / stepMs));
  const slice = (a) => a?.subarray(k0) ?? null;
  const sliceTimes = slice(times), sliceGridded = slice(gridded), slicePhase = slice(songPhase);
  const beats = gridBeats.map(g => ({ ...g, k: g.k - k0 })).filter(g => g.k >= 0 && g.k < n - k0);
  const out = {};
  SYNC_CHARACTERS.forEach((name, i) => {
    const c = characterScore({ times: sliceTimes, y: slice(chars[i].y), scaleY: slice(chars[i].scaleY),
      theta: slice(chars[i].theta), songPhase: slicePhase, gridded: sliceGridded, gridBeats: beats, stepMs,
      truthPhase: slice(truthPhase), truthPeriodMs: tg?.periodMs ?? 0 });
    c.downbeatRatioRaw = c.downbeatRatio;
    if (downbeatSource === 'unreliable') c.downbeatRatio = null;
    c.downbeatSource = downbeatSource;
    out[name] = c;
  });
  // Where the true downbeats fall on the felt bar (felt beatIndex mod
  // numerator, rounded to the nearest beat): pos 0 means the analysis' bar
  // phase is right.
  let truthBarPhase = null;
  if (tg && !transport.freeTime) {
    const hist = [];
    for (let td = tg.firstBeatMs + Math.ceil((fromMs - tg.firstBeatMs) / truthBarMs) * truthBarMs; td <= toMs; td += truthBarMs) {
      const b = felt.update(td).beat;
      const idx = b.beatIndex + (b.phase01 >= .5 ? 1 : 0);
      const pos = ((idx % b.numerator) + b.numerator) % b.numerator;
      hist[pos] = (hist[pos] || 0) + 1;
    }
    const total = hist.reduce((a, v) => a + (v || 0), 0);
    truthBarPhase = { histogram: Array.from(hist, v => v || 0), onOne: total ? (hist[0] || 0) / total : null, downbeats: total };
  }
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
  out.midio.jumpsPerMin = jumps / minutes;
  let onKick = 0, ki = 0;
  for (const t of landings) {
    while (ki + 1 < kicks.length && kicks[ki + 1] <= t) ki++;
    const d = Math.min(Math.abs(t - (kicks[ki] ?? Infinity)), Math.abs((kicks[ki + 1] ?? Infinity) - t));
    if (d <= stepMs + 1e-6) onKick++;
  }
  out.midio.landOnKickPct = landings.length ? 100 * onKick / landings.length : null;
  return { durationMs: toMs, fromMs, steps, gridBeats: beats.length, kickSectionSteps: inKick, characters: out,
    downbeatConfidence, downbeatSource, truth: tg, truthBarPhase };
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
