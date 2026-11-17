// Midio's metrical jump grammar (Groove Lock M2), precomputed once per song.
//
// Today every kick launches Midio and he lands on the next one, so in any
// kick section he never touches the floor. GrooveMap decides, for every kick,
// what his body does on it:
//   LAUNCH  take off here; the jump lands on the first kick at least D_MIN
//           (380 ms) ahead, the same rule JumpController applies
//   LAND    the jump scheduled from the previous LAUNCH touches down here
//   AIR     a kick he flies over (dense or fast kicks)
//   STOMP   he is on the floor: a squash on the kick, deeper on the 1
//   LEGACY  the grid is not live at this kick: today's onKick, unchanged
//
// The accent that decides a launch is scored at the LANDING kick: he coils,
// takes off on the kick before a strong beat and lands on the strong beat.
// Scored at the launch kick instead (the plan's literal "jump on the ONE"),
// every downbeat would carry a take-off and every weak beat the impact, and
// the impact is the visual beat (docs/touring-trio-groove-lock.md "M2").
//
// Everything is a pure function of the analysis: built once in the
// TrioPerformance constructor, never rebuilt by seek, read by cursors.
//
// Formulas (plan M2), on the felt beat GridAnchor gives the trio:
//   pos      felt beat in the bar, from the kick's nearest beat
//   onGrid   |phase01 - round(phase01)| < .12
//   w'       metric weight, the downbeat tempered by downbeatConfidence:
//            pos 0 gets lerp(.7, 1, dc) (pos 2 is .7 in 4/4), so a bar phase
//            the analysis is unsure of softens to "either strong beat"
//   vel      the kick's velocity / the song's p90 kick velocity, capped at 1
//            (not in the plan: analysed velocities are scaled per song)
//   accent   quantizeJumpVel(vel) * w'[pos] * (onGrid ? 1 : .6), with vel
//            floored at .8 x the loudest kick within half a bar (not in the
//            plan: analysed kick velocities scatter, see the M2 record)
//   I_bar    clamp01(.6 * barMean(globalEnergyNorm) + .4 * pulseClarity),
//            pulseClarity = share of the bar's felt beats with any RHYTHM
//            onset within 70 ms
//   launch   accent >= lerp(.65, .3, I_bar), the previous launch at least 2
//            felt beats back (1 when I_bar > .8 and the felt beat is under
//            110 bpm), the landing kick 380-1200 ms ahead and live, and he
//            stands at least until the kick after his landing (except in
//            that hot, slow case, where he may bounce straight back up),
//            and no kick before his landing would make a stronger jump
//   trick    a launch landing on pos 0 with that kick's vel > .8, at least
//            max(2 bars, 10 s) after the previous trick; the hot and fire
//            trick pools open only when that bar % 8 is 0 or 1
//   stomp    A = .12 * quantizeJumpVel(vel) * (pos == 0 ? 1.4 : 1), relative vel
import { GridAnchor } from './GridAnchor.js';
import { quantizeJumpVel, D_MIN, D_MAX } from './JumpController.js';
import { clamp01, lerp } from '../utils/math.js';

export const KickRole = Object.freeze({ LEGACY: 0, LAUNCH: 1, LAND: 2, STOMP: 3, AIR: 4 });

export const METRIC_WEIGHTS = Object.freeze({
  4: Object.freeze([1, .35, .7, .35]),
  3: Object.freeze([1, .4, .4]),
  6: Object.freeze([1, .3, .3, .7, .3, .3]),
});
const DOWNBEAT_TEMPER_TO = .7;
const ON_GRID_TOL = .12;
const OFF_GRID_MUL = .6;
const PULSE_WINDOW_MS = 70;
const BAR_VEL_FLOOR = .8;
const VEL_REFERENCE_QUANTILE = .9;
const ENERGY_SAMPLES_PER_BAR = 8;
const THRESHOLD_CALM = .65, THRESHOLD_HOT = .3;
const LAUNCH_MIN_BEATS = 2, LAUNCH_MIN_BEATS_HOT = 1;
const HOT_INTENSITY = .8, HOT_MAX_BPM = 110;
// Kicks drift a little against the grid; a launch spacing a hair under two
// beats is still two beats.
const SPACING_TOLERANCE_BEATS = .2;
export const TRICK_VEL = .8;
const TRICK_MIN_BARS = 2;
// Not in the plan: pos 0 with a 2-bar cooldown allows 15 tricks a minute
// at 120 bpm, against the plan's own "<= 6 per minute".
export const TRICK_MIN_GAP_MS = 10000;
// The hot and fire pools open in the first two bars of an 8-bar phrase (the
// plan's bar % 8 == 0, widened by one bar: jumps that start every other bar
// can lock onto odd bars).
const HEAT_BAR_PERIOD = 8;
const HEAT_OPEN_BARS = 2;
export const STOMP_BASE = .12;
const STOMP_DOWNBEAT_MUL = 1.4;
export const COIL_MAX_MS = 120;
const COIL_PERIOD_FRACTION = .25;
// Bounds on where a jump started by today's onKick (a LEGACY kick) lands:
// JumpController's retarget fall (120 ms) plus its landing floor (200 ms),
// and that fall plus D_MAX.
const LEGACY_LAND_MIN_MS = 320;
const LEGACY_LAND_MAX_MS = 120 + D_MAX;

/** Metric weight of felt beat `pos` in a bar of `numerator`, tempered by the
 * analysis' downbeat confidence (pos 0 only; the other weights are fixed). */
export function metricWeight(pos, numerator, downbeatConfidence = .5) {
  const table = METRIC_WEIGHTS[numerator];
  const w = table ? table[pos] : pos === 0 ? 1 : .35;
  return pos === 0 ? lerp(DOWNBEAT_TEMPER_TO, w, clamp01(downbeatConfidence)) : w;
}

function firstAtOrAfter(sorted, t) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < t) lo = mid + 1; else hi = mid; }
  return lo;
}

export class GrooveMap {
  /**
   * @param {object} o
   * @param {Array<{tMs:number, vel:number}>} o.kicks  the trio's kick list, ascending
   *   (the same one JumpController.setKickTimes gets)
   * @param {Array} o.timeline  the song timeline (RHYTHM onsets feed pulseClarity)
   * @param {import('./SongBeatTransport.js').SongBeatTransport} o.transport
   * @param {'landing'|'launch'} [o.accentAt]  where the launch accent is scored
   *   ('launch' is the plan's literal reading, kept for measurement)
   */
  constructor({ kicks = [], timeline = [], transport, analyzedThroughMs = null, energyCurves = null,
    downbeatConfidence = null, accentAt = 'landing' } = {}) {
    const n = kicks.length;
    this.accentAt = accentAt === 'launch' ? 'launch' : 'landing';
    this.downbeatConfidence = Number.isFinite(downbeatConfidence) ? downbeatConfidence : .5;
    const times = this.times = Float64Array.from(kicks, k => k.tMs);
    // Kick velocity relative to the song: analysed velocities are scaled per
    // song (a steady groove's kicks can sit at .3-.5), so the plan's absolute
    // tiers would leave most songs below every launch threshold. vel / p90
    // of the song's kicks, capped at 1, is what the tiers read.
    const sortedVel = Array.from(kicks, k => k.vel).sort((a, b) => a - b);
    const velRef = sortedVel.length ? sortedVel[Math.floor(VEL_REFERENCE_QUANTILE * (sortedVel.length - 1))] : 1;
    const vel = this.vel = Float64Array.from(kicks, k => velRef > 0 ? Math.min(1, k.vel / velRef) : 1);
    this.velReference = velRef;
    this.role = new Uint8Array(n);
    this.landIdx = new Int32Array(n).fill(-1);
    this.trickOk = new Uint8Array(n);
    this.heatOpen = new Uint8Array(n);
    this.stompAmp = new Float64Array(n);
    this.pos = new Int8Array(n).fill(-1);
    this.bar = new Float64Array(n);
    this.accent = new Float64Array(n);
    this.intensity = new Float64Array(n);
    const live = new Uint8Array(n), onGrid = new Uint8Array(n), period = new Float64Array(n), numer = new Uint8Array(n);
    const anchor = new GridAnchor(transport, { analyzedThroughMs });
    const rhythm = timeline.filter(e => e.role === 'RHYTHM' && Number.isFinite(e.tMs)).map(e => e.tMs).sort((a, b) => a - b);
    const energyAt = (t) => energyCurves?.globalEnergyNorm?.(t) ?? energyCurves?.globalEnergy?.(t) ?? 0;
    const barCache = new Map();
    const barIntensity = (anchorMs, barIndex, numerator, periodMs) => {
      const key = `${anchorMs}|${barIndex}|${numerator}|${periodMs}`;
      let I = barCache.get(key);
      if (I !== undefined) return I;
      const start = anchorMs + barIndex * numerator * periodMs, len = numerator * periodMs;
      let e = 0;
      for (let s = 0; s < ENERGY_SAMPLES_PER_BAR; s++) e += energyAt(Math.max(0, start + (s + .5) * len / ENERGY_SAMPLES_PER_BAR));
      let hit = 0;
      for (let b = 0; b < numerator; b++) {
        const tb = start + b * periodMs;
        const j = firstAtOrAfter(rhythm, tb - PULSE_WINDOW_MS);
        if (j < rhythm.length && rhythm[j] <= tb + PULSE_WINDOW_MS) hit++;
      }
      I = clamp01(.6 * (e / ENERGY_SAMPLES_PER_BAR) + .4 * (hit / numerator));
      barCache.set(key, I);
      return I;
    };
    let wLo = 0, wHi = 0;
    for (let i = 0; i < n; i++) {
      const a = anchor.update(times[i]), b = a.beat;
      live[i] = a.live ? 1 : 0;
      if (!a.live) continue;
      const near = b.phase01 >= .5 ? 1 : 0;
      const beat = b.beatIndex + near;
      const num = b.numerator;
      const pos = ((beat % num) + num) % num;
      const bar = Math.floor(beat / num);
      onGrid[i] = Math.min(b.phase01, 1 - b.phase01) < ON_GRID_TOL ? 1 : 0;
      period[i] = b.periodMs; numer[i] = num;
      this.pos[i] = pos; this.bar[i] = bar;
      // The loudest kick within half a bar either side sets a floor under
      // this one's velocity: analysed kick velocities scatter (.2-1.0 inside
      // a drop whose kicks are all equal), and the raw value alone would
      // make the strong beats take off at random.
      const half = .5 * num * b.periodMs;
      while (times[wLo] < times[i] - half) wLo++;
      if (wHi < i) wHi = i;
      while (wHi + 1 < n && times[wHi + 1] <= times[i] + half) wHi++;
      let loud = 0;
      for (let k = wLo; k <= wHi; k++) if (vel[k] > loud) loud = vel[k];
      const accentVel = Math.max(vel[i], BAR_VEL_FLOOR * loud);
      this.accent[i] = quantizeJumpVel(accentVel) * metricWeight(pos, num, this.downbeatConfidence) * (onGrid[i] ? 1 : OFF_GRID_MUL);
      this.intensity[i] = barIntensity(a.anchorMs, bar, num, b.periodMs);
    }
    // Every kick's candidate jump: it lands on the first kick at least D_MIN
    // ahead (JumpController's rule with the grammar's minLandGapMs), valid
    // when that kick is within D_MAX and live. score is the accent the
    // launch is judged by; threshold and hot come from that kick's bar.
    const target = new Int32Array(n).fill(-1), score = new Float64Array(n).fill(-1);
    const threshold = new Float64Array(n), hot = new Uint8Array(n);
    for (let i = 0, j = 0; i < n; i++) {
      if (j <= i) j = i + 1;
      while (j < n && times[j] - times[i] < D_MIN) j++;
      if (!live[i] || j >= n || times[j] - times[i] > D_MAX || !live[j]) continue;
      const at = this.accentAt === 'landing' ? j : i;
      target[i] = j; score[i] = this.accent[at];
      threshold[i] = lerp(THRESHOLD_CALM, THRESHOLD_HOT, this.intensity[at]);
      hot[i] = this.intensity[at] > HOT_INTENSITY && 60000 / period[i] < HOT_MAX_BPM ? 1 : 0;
    }
    // The schedule, simulated forward exactly as JumpController will run it.
    let lastLaunchMs = -Infinity, landIdx = -1, airUntil = -1, lastTrickMs = -Infinity, legacyUntilMs = -Infinity;
    let launches = 0, grammar = 0, tricks = 0;
    for (let i = 0; i < n; i++) {
      const t = times[i];
      if (!live[i]) {
        // Today's onKick owns this kick and may launch (or retarget) on it.
        // Its jump lands no later than the first kick LEGACY_LAND_MIN_MS
        // after it (a retarget's 120 ms fall plus the 200 ms landing floor),
        // and never more than LEGACY_LAND_MAX_MS after it (D_MAX plus that
        // fall). Until then the grammar treats him as airborne, so no
        // take-off it flags can find him still in the air.
        this.role[i] = KickRole.LEGACY; landIdx = -1; lastLaunchMs = t;
        let k = i + 1;
        while (k < n && times[k] - t < LEGACY_LAND_MIN_MS) k++;
        legacyUntilMs = k < n ? Math.min(times[k], t + LEGACY_LAND_MAX_MS) : t + LEGACY_LAND_MAX_MS;
        airUntil = -1;
        continue;
      }
      grammar++;
      if (i < airUntil || t < legacyUntilMs) { this.role[i] = KickRole.AIR; continue; }
      if (t === legacyUntilMs) landIdx = i;
      const landing = i === landIdx;
      const j = target[i];
      const minBeats = hot[i] ? LAUNCH_MIN_BEATS_HOT : LAUNCH_MIN_BEATS;
      let launch = j >= 0 && score[i] >= threshold[i]
        && t - lastLaunchMs >= (minBeats - SPACING_TOLERANCE_BEATS) * period[i]
        && (!landing || hot[i] === 1);
      // One step of lookahead: this jump would block every kick up to its
      // landing. If one of those would make a stronger jump, wait for it
      // (kicks on 1 and 3: take off on the 3 and land on the 1, rather than
      // the reverse forever because the first kick happened to be a 1).
      for (let k = i + 1; launch && k <= j; k++) {
        if (score[k] > score[i] && score[k] >= threshold[k]) launch = false;
      }
      if (launch) {
        this.role[i] = KickRole.LAUNCH; this.landIdx[i] = j; launches++;
        airUntil = j; landIdx = j; lastLaunchMs = t;
        const at = this.accentAt === 'landing' ? j : i;
        const barMs = period[at] * numer[at];
        if (this.pos[at] === 0 && vel[at] > TRICK_VEL
          && times[at] - lastTrickMs >= Math.max(TRICK_MIN_BARS * barMs, TRICK_MIN_GAP_MS)) {
          this.trickOk[i] = 1; tricks++;
          this.heatOpen[i] = ((this.bar[at] % HEAT_BAR_PERIOD) + HEAT_BAR_PERIOD) % HEAT_BAR_PERIOD < HEAT_OPEN_BARS ? 1 : 0;
          lastTrickMs = times[at];
        }
      } else {
        this.role[i] = landing ? KickRole.LAND : KickRole.STOMP;
        if (!landing) this.stompAmp[i] = STOMP_BASE * quantizeJumpVel(vel[i]) * (this.pos[i] === 0 ? STOMP_DOWNBEAT_MUL : 1);
      }
    }
    this.grammarKicks = grammar;
    this.launches = launches;
    this.tricks = tricks;
    // Cursor arrays for the fixed step: take-offs (with their coil length)
    // and stomps, ascending.
    const launchIdx = [], stompIdx = [];
    for (let i = 0; i < n; i++) {
      if (this.role[i] === KickRole.LAUNCH) launchIdx.push(i);
      else if (this.role[i] === KickRole.STOMP) stompIdx.push(i);
    }
    this.launchTimes = Float64Array.from(launchIdx, i => times[i]);
    this.coilMs = Float64Array.from(launchIdx, i => Math.min(COIL_MAX_MS, COIL_PERIOD_FRACTION * period[i]));
    this.stompTimes = Float64Array.from(stompIdx, i => times[i]);
    this.stompAmps = Float64Array.from(stompIdx, i => this.stompAmp[i]);
  }
}
