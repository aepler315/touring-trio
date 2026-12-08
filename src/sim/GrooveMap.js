// Midio's metrical jump grammar (Groove Lock M2), precomputed once per song.
//
// Today every kick launches Midio and he lands on the next one, so in any
// kick section he never touches the floor. GrooveMap decides, for every kick,
// what his body does on it:
//   LAUNCH  take off here; the jump lands on the kick GrooveMap chose
//           (landIdx), which JumpController is told exactly (landAtMs)
//   LAND    the jump scheduled from the previous LAUNCH touches down here
//   AIR     a kick he flies over (dense or fast kicks)
//   STOMP   he is on the floor: a squash on the kick, deeper on the 1
//   LEGACY  the grid is not live at this kick, its kicks do not sit on it
//           (onGridShare), or the kick is isolated (no kick within D_MAX
//           before it or D_MIN-D_MAX after it): today's onKick, unchanged
//
// The accent that decides a launch is scored at the LANDING kick: he coils,
// takes off before a strong beat and lands on the strong beat. Scored at the
// launch kick instead (the plan's literal "jump on the ONE"), every downbeat
// would carry a take-off and every weak beat the impact, and the impact is
// the visual beat (docs/touring-trio-groove-lock.md "M2").
//
// Everything is a pure function of the analysis: built once in the
// TrioPerformance constructor, never rebuilt by seek, read by cursors.
//
// Formulas (plan M2, with the M2 fix pass), on the felt beat GridAnchor gives
// the trio:
//   shift    the song's median kick phase (beats, wrapped to +-.5), used
//            when |shift| <= .25: a grid whose phase sits a steady fraction
//            of a beat off the kicks is re-centred on them
//   pos      felt beat in the bar, from the kick's nearest (shifted) beat,
//            rotated by `rotation` (below)
//   onGrid   |beat position - nearest beat| < .12, after the shift
//   rotation below downbeatConfidence .5 the analysis bar phase is not
//            trusted (M1: wrong by one or three beats on 2 of 3 generated
//            songs). The felt position whose bass notes are loudest on
//            average is taken as the 1 when that rotation scores the metric
//            weights clearly better (PHASE_MARGIN) than the analysis phase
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
//   landing  the strongest live kick 380-1200 ms ahead (the earliest of
//            equals); no non-live kick may fall before it
//   launch   accent >= lerp(.65, .3, I_bar), the previous launch at least 2
//            felt beats back (1 when I_bar > .8 and the felt beat is under
//            110 bpm), and he has stood long enough since his last landing:
//            one grounded kick or two felt beats, unless the bar is hot
//            (I_bar > .8: the next kick may launch) or the felt beat is too
//            slow for a jump to span two beats (period > D_MAX / 2); in the
//            hot, slow case he may bounce straight back up. Lookahead: no
//            kick before his landing makes a stronger jump that this one
//            would make unreachable
//   trick    a launch landing on pos 0 in the first two bars of a 4-bar
//            phrase, with that kick's floored vel >= .8, at least max(2 bars, 10 s)
//            after the previous trick; the hot and fire trick pools open
//            only when that bar % 8 is 0 or 1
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
// The ground time between a landing and the next take-off, outside hot bars:
// one grounded kick or two felt beats. Only where one jump can span two felt
// beats (period <= D_MAX / 2); slower, a stomp every bar would leave him
// standing ~75% of the time (90 bpm: 1 - 667 / 2667), outside the plan's
// 30-65% grounded band, so the slow grid keeps the two-beat hop.
const GROUND_KICKS = 2, GROUND_BEATS = 2;
const GROUND_RULE_MAX_PERIOD_MS = D_MAX / 2;
export const TRICK_VEL = .8;
const TRICK_MIN_BARS = 2;
// Not in the plan: pos 0 with a 2-bar cooldown allows 15 tricks a minute
// at 120 bpm, against the plan's own "<= 6 per minute".
export const TRICK_MIN_GAP_MS = 10000;
// Tricks at phrase starts: the landing must fall in the first two bars of a
// 4-bar phrase (two, not one: jumps that land on the 1 every other bar can
// lock onto odd bars).
export const TRICK_PHRASE_BARS = 4;
const TRICK_PHRASE_OPEN_BARS = 2;
// The hot and fire pools open in the first two bars of an 8-bar phrase (the
// plan's bar % 8 == 0, widened by one bar for the same parity reason).
export const HEAT_BAR_PERIOD = 8;
export const HEAT_OPEN_BARS = 2;
export const STOMP_BASE = .12;
const STOMP_DOWNBEAT_MUL = 1.4;
export const COIL_MAX_MS = 120;
const COIL_PERIOD_FRACTION = .25;
// Bounds on where a jump started by today's onKick (a LEGACY kick) lands:
// JumpController's retarget fall (120 ms) plus its landing floor (200 ms),
// and that fall plus D_MAX.
const LEGACY_LAND_MIN_MS = 320;
const LEGACY_LAND_MAX_MS = 120 + D_MAX;
// Below this downbeatConfidence the analysis bar phase is not trusted (the
// sync instrument's DOWNBEAT_MIN_CONFIDENCE).
export const DOWNBEAT_TRUST_MIN = .5;
// Bar-phase estimate from the bass: at least this many on-beat bass notes on
// every felt position, and the rotation must score the metric weights this
// much (relative) above the analysis phase, or the analysis phase stands.
const PHASE_MIN_NOTES = 4;
const PHASE_MARGIN = .05;
// Kick phase re-centring: only a steady offset up to a quarter beat. Kicks
// further off are syncopation against the grid, not a phase error.
const RECENTRE_MAX_BEATS = .25;
// A live kick whose neighbours (within +-2 bars) mostly miss the grid even
// after the re-centring is today's kick (LEGACY): with no kick on the grid,
// no accent reaches a launch threshold and he would stand for the whole
// stretch (M2 review: 0 launches at a steady 75 ms offset).
const ON_GRID_SHARE_MIN = .4;
const ON_GRID_SHARE_BARS = 2;
const ON_GRID_SHARE_MIN_KICKS = 4;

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
    downbeatConfidence = null, accentAt = 'landing', durationMs = null } = {}) {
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
    const beatPos = new Float64Array(n), anchorAt = new Float64Array(n), accentVel = new Float64Array(n);
    const anchor = new GridAnchor(transport, { analyzedThroughMs });
    const rhythm = timeline.filter(e => e.role === 'RHYTHM' && Number.isFinite(e.tMs)).map(e => e.tMs).sort((a, b) => a - b);
    const energyAt = (t) => energyCurves?.globalEnergyNorm?.(t) ?? energyCurves?.globalEnergy?.(t) ?? 0;
    // Pass 1: each kick on the felt beat, and the song's kick phase.
    const offsets = [];
    let songNumer = 0;
    for (let i = 0; i < n; i++) {
      const a = anchor.update(times[i]), b = a.beat;
      live[i] = a.live ? 1 : 0;
      if (!a.live) continue;
      beatPos[i] = b.beatIndex + b.phase01;
      period[i] = b.periodMs; numer[i] = b.numerator; anchorAt[i] = a.anchorMs;
      if (!songNumer) songNumer = b.numerator;
      offsets.push(b.phase01 >= .5 ? b.phase01 - 1 : b.phase01);
    }
    offsets.sort((x, y) => x - y);
    const median = offsets.length ? offsets[offsets.length >> 1] : 0;
    const shift = this.phaseShift = Math.abs(median) <= RECENTRE_MAX_BEATS ? median : 0;
    // Bar phase: trusted from the analysis at downbeatConfidence >= .5,
    // estimated from the bass below it.
    this.rotation = this.downbeatConfidence < DOWNBEAT_TRUST_MIN && songNumer
      ? estimateRotation(timeline, transport, analyzedThroughMs, shift, songNumer) : 0;
    const rotation = this.rotation;
    const barCache = new Map();
    const barIntensity = (anchorMs, barIndex, numerator, periodMs) => {
      const key = `${anchorMs}|${barIndex}|${numerator}|${periodMs}`;
      let I = barCache.get(key);
      if (I !== undefined) return I;
      const start = anchorMs + (barIndex * numerator + rotation + shift) * periodMs, len = numerator * periodMs;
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
    // Pass 2: position, onGrid and bar on the re-centred, rotated grid.
    for (let i = 0; i < n; i++) {
      if (!live[i]) continue;
      const x = beatPos[i] - shift;
      const beat = Math.round(x);
      const num = numer[i];
      onGrid[i] = Math.abs(x - beat) < ON_GRID_TOL ? 1 : 0;
      this.pos[i] = (((beat - rotation) % num) + num) % num;
      this.bar[i] = Math.floor((beat - rotation) / num);
    }
    // A live kick whose neighbourhood mostly misses the grid is today's kick.
    let onGridLive = 0, liveKicks = 0;
    {
      const lowShare = new Uint8Array(n);
      let lo = 0, hi = -1, cnt = 0, on = 0;
      for (let i = 0; i < n; i++) {
        if (!live[i]) continue;
        liveKicks++; onGridLive += onGrid[i];
        const half = ON_GRID_SHARE_BARS * numer[i] * period[i];
        while (hi + 1 < n && times[hi + 1] <= times[i] + half) { hi++; if (live[hi]) { cnt++; on += onGrid[hi]; } }
        while (times[lo] < times[i] - half) { if (live[lo]) { cnt--; on -= onGrid[lo]; } lo++; }
        if (cnt >= ON_GRID_SHARE_MIN_KICKS && on < ON_GRID_SHARE_MIN * cnt) lowShare[i] = 1;
      }
      for (let i = 0; i < n; i++) if (lowShare[i]) { live[i] = 0; this.pos[i] = -1; }
    }
    // An isolated kick (none within D_MAX before it, and none D_MIN-D_MAX
    // after it to land on) gives the grammar nothing to schedule: it would
    // only ever stomp, so it is today's kick, a jump on an isolated accent
    // (sparse kicks; a 3/4 bar longer than D_MAX with kicks on the 1 only).
    // The last kick of a run keeps its stomp.
    for (let i = 0, j = 0; i < n; i++) {
      if (j <= i) j = i + 1;
      while (j < n && times[j] - times[i] < D_MIN) j++;
      const landing = j < n && times[j] - times[i] <= D_MAX;
      const before = i > 0 && times[i] - times[i - 1] <= D_MAX;
      if (live[i] && !landing && !before) { live[i] = 0; this.pos[i] = -1; }
    }
    this.onGridShare = liveKicks ? onGridLive / liveKicks : 0;
    let wLo = 0, wHi = 0;
    for (let i = 0; i < n; i++) {
      if (!live[i]) continue;
      const num = numer[i], pos = this.pos[i], bar = this.bar[i];
      // The loudest kick within half a bar either side sets a floor under
      // this one's velocity: analysed kick velocities scatter (.2-1.0 inside
      // a drop whose kicks are all equal), and the raw value alone would
      // make the strong beats take off at random.
      const half = .5 * num * period[i];
      while (times[wLo] < times[i] - half) wLo++;
      if (wHi < i) wHi = i;
      while (wHi + 1 < n && times[wHi + 1] <= times[i] + half) wHi++;
      let loud = 0;
      for (let k = wLo; k <= wHi; k++) if (vel[k] > loud) loud = vel[k];
      accentVel[i] = Math.max(vel[i], BAR_VEL_FLOOR * loud);
      this.accent[i] = quantizeJumpVel(accentVel[i]) * metricWeight(pos, num, this.downbeatConfidence) * (onGrid[i] ? 1 : OFF_GRID_MUL);
      this.intensity[i] = barIntensity(anchorAt[i], bar, num, period[i]);
    }
    // Every kick's candidate jump. It lands on the strongest live kick
    // D_MIN-D_MAX ahead (the earliest of equals), with no non-live kick
    // before it (today's onKick would take that kick over mid-flight).
    // score is the accent the launch is judged by; threshold, hot (the slow
    // bounce) and hotBar (the next kick may launch) come from that kick's
    // bar. The literal 'launch' reading keeps the first kick D_MIN ahead.
    const target = new Int32Array(n).fill(-1), score = new Float64Array(n).fill(-1);
    const threshold = new Float64Array(n), hot = new Uint8Array(n), hotBar = new Uint8Array(n);
    for (let i = 0, j0 = 0; i < n; i++) {
      if (j0 <= i) j0 = i + 1;
      while (j0 < n && times[j0] - times[i] < D_MIN) j0++;
      if (!live[i]) continue;
      let blocked = false;
      for (let k = i + 1; k < j0; k++) if (!live[k]) { blocked = true; break; }
      if (blocked) continue;
      let best = -1;
      for (let j = j0; j < n && times[j] - times[i] <= D_MAX; j++) {
        if (!live[j]) break;
        if (best < 0 || this.accent[j] > this.accent[best]) best = j;
        if (this.accentAt === 'launch') break;
      }
      if (best < 0) continue;
      const at = this.accentAt === 'landing' ? best : i;
      target[i] = best; score[i] = this.accent[at];
      threshold[i] = lerp(THRESHOLD_CALM, THRESHOLD_HOT, this.intensity[at]);
      hotBar[i] = this.intensity[at] > HOT_INTENSITY ? 1 : 0;
      hot[i] = hotBar[i] && 60000 / period[i] < HOT_MAX_BPM ? 1 : 0;
    }
    // Whether kick m may take off when his last landing was kick L (-1:
    // none since the song or a non-live stretch began).
    const mayLaunchAfter = (m, L) => {
      if (L < 0) return true;
      const k = m - L;
      if (k <= 0) return k === 0 && hot[m] === 1;
      if (hotBar[m] || period[m] > GROUND_RULE_MAX_PERIOD_MS) return true;
      return k >= GROUND_KICKS || times[m] - times[L] >= (GROUND_BEATS - SPACING_TOLERANCE_BEATS) * period[m];
    };
    const spacingOk = (m, fromMs) => times[m] - fromMs >= ((hot[m] ? LAUNCH_MIN_BEATS_HOT : LAUNCH_MIN_BEATS) - SPACING_TOLERANCE_BEATS) * period[m];
    // After taking off at i and landing at j, can a later take-off still
    // land on kick `want`?
    const reachableAfter = (i, j, want) => {
      for (let m = j; m < want; m++) {
        if (target[m] === want && score[m] >= threshold[m] && mayLaunchAfter(m, j) && spacingOk(m, times[i])) return true;
      }
      return false;
    };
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
      let launch = j >= 0 && score[i] >= threshold[i] && spacingOk(i, lastLaunchMs) && mayLaunchAfter(i, landIdx);
      // Lookahead: this jump flies over every kick up to its landing. If one
      // of those would make a stronger jump that he could no longer reach
      // after this one lands, wait for it (kicks on 1 and 3: take off on the
      // 3 and land on the 1, rather than the reverse forever because the
      // first kick happened to be a 1). In a hot bar a jump onto the 3
      // still leaves the next 1 reachable, so he takes both.
      // Of equal jumps, an on-grid take-off beats one on the "and".
      for (let k = i + 1; launch && k <= j; k++) {
        const stronger = score[k] > score[i] || (score[k] === score[i] && onGrid[k] && !onGrid[i]);
        if (stronger && score[k] >= threshold[k] && !reachableAfter(i, j, target[k])) launch = false;
      }
      if (launch) {
        this.role[i] = KickRole.LAUNCH; this.landIdx[i] = j; launches++;
        airUntil = j; landIdx = j; lastLaunchMs = t;
        const at = this.accentAt === 'landing' ? j : i;
        const barMs = period[at] * numer[at];
        const bar = this.bar[at];
        if (this.pos[at] === 0 && accentVel[at] >= TRICK_VEL
          && ((bar % TRICK_PHRASE_BARS) + TRICK_PHRASE_BARS) % TRICK_PHRASE_BARS < TRICK_PHRASE_OPEN_BARS
          && times[at] - lastTrickMs >= Math.max(TRICK_MIN_BARS * barMs, TRICK_MIN_GAP_MS)) {
          this.trickOk[i] = 1; tricks++;
          this.heatOpen[i] = ((bar % HEAT_BAR_PERIOD) + HEAT_BAR_PERIOD) % HEAT_BAR_PERIOD < HEAT_OPEN_BARS ? 1 : 0;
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
    // Cursor arrays for the fixed step: take-offs (with their coil length
    // and landing time) and stomps, ascending.
    const launchIdx = [], stompIdx = [];
    for (let i = 0; i < n; i++) {
      if (this.role[i] === KickRole.LAUNCH) launchIdx.push(i);
      else if (this.role[i] === KickRole.STOMP) stompIdx.push(i);
    }
    this.launchTimes = Float64Array.from(launchIdx, i => times[i]);
    this.landTimes = Float64Array.from(launchIdx, i => times[this.landIdx[i]]);
    this.coilMs = Float64Array.from(launchIdx, i => Math.min(COIL_MAX_MS, COIL_PERIOD_FRACTION * period[i]));
    this.stompTimes = Float64Array.from(stompIdx, i => times[i]);
    this.stompAmps = Float64Array.from(stompIdx, i => this.stompAmp[i]);
    // Part 2 (M3): the kit and the bar, on the same re-centred, rotated grid.
    this.kit = new GrooveKit({ timeline, transport, analyzedThroughMs, energyCurves, shift, rotation, durationMs });
  }
}

/** The bar rotation (in felt beats) that puts pos 0 where the bass is
 * loudest on average, scored against the metric weights. 0 (the analysis
 * phase) unless every felt position has PHASE_MIN_NOTES on-beat bass notes
 * and the best rotation beats it by PHASE_MARGIN. Bass, not kicks: on the
 * generated songs the kick velocity peaks on the true 4 (fills) while the
 * bass root peaks on the true 1 (docs/touring-trio-groove-lock.md, M2 fix
 * pass). Validated on generator patterns only. */
export function estimateRotation(timeline, transport, analyzedThroughMs, shift, numerator) {
  const weights = METRIC_WEIGHTS[numerator];
  if (!weights) return 0;
  const sum = new Float64Array(numerator), cnt = new Uint32Array(numerator);
  const anchor = new GridAnchor(transport, { analyzedThroughMs });
  for (const e of timeline) {
    if (e.role !== 'BASS' || !Number.isFinite(e.tMs) || !Number.isFinite(e.vel)) continue;
    const a = anchor.update(e.tMs), b = a.beat;
    if (!a.live || b.numerator !== numerator) continue;
    const x = b.beatIndex + b.phase01 - shift;
    const beat = Math.round(x);
    if (Math.abs(x - beat) >= ON_GRID_TOL) continue;
    const p = ((beat % numerator) + numerator) % numerator;
    sum[p] += e.vel; cnt[p]++;
  }
  for (let p = 0; p < numerator; p++) if (cnt[p] < PHASE_MIN_NOTES) return 0;
  const mean = Array.from(sum, (v, p) => v / cnt[p]);
  const scoreOf = (r) => { let s = 0; for (let q = 0; q < numerator; q++) s += weights[q] * mean[(q + r) % numerator]; return s; };
  const base = scoreOf(0);
  let best = 0, bestScore = base;
  for (let r = 1; r < numerator; r++) { const s = scoreOf(r); if (s > bestScore) { best = r; bestScore = s; } }
  return best !== 0 && bestScore > base * (1 + PHASE_MARGIN) ? best : 0;
}

// ---- Part 2 (Groove Lock M3): the kit and the bar, for the bodies between hits.
//
// GrooveKit is built with every GrooveMap, from the same immutable analysis,
// re-centring (phaseShift) and bar rotation, whether or not the grammar has
// any kicks to schedule. Indexed by the felt beat k, where k counts the
// re-centred felt beats GridAnchor gives the trio (GrooveMap's `beat`):
//   beatPos      k's place in the (rotated) bar, -1 where the grid is not live
//   beatClarity  pulseClarity of k's bar: share of the bar's live felt beats
//                with any RHYTHM onset within 70 ms
//   beatIntensity  I_bar = clamp01(.6 * mean globalEnergyNorm + .4 * pulseClarity),
//                energy sampled on each beat and half beat of the bar
//   beatSwing    the swing ratio r of k's 8-bar window (swingRatio below)
// and the onsets the bodies answer, ascending:
//   nod*         SNARE onsets with vel >= .3 on the grid (within .12 beat) at
//                the backbeat: pos 1 or 3 in 4/4, 1 or 2 in 3/4
//   hat*         HAT onsets at least 100 ms apart
// Snare and hat are the analyser's drum classes (OnsetDetector: pitch 38 /
// 42 on a non-kick RHYTHM onset; SNARE is its fallback class).
export const SWING_WINDOW_BARS = 8;
export const SWING_MIN_ONSETS = 12;
export const SWING_MAX_IQR = .08;
export const SWING_MAX = .70;
// The [.5, .8) selection keeps only the late half of straight eighths'
// timing jitter, which biases their median just above .5: a ratio below
// this reads as straight (not in the plan).
export const SWING_STRAIGHT_BELOW = .53;
// Friberg and Sundstrom: the swung "and" stays at least 100 ms before the next beat.
const SWING_OFFBEAT_FLOOR_MS = 100;
export const NOD_MIN_VEL = .3;
export const HAT_MIN_GAP_MS = 100;
const SNARE_PITCH = 38, HAT_PITCH = 42;
const BACKBEAT = Object.freeze({ 4: Object.freeze([1, 3]), 3: Object.freeze([1, 2]) });

/** Swung phase (plan M3): the first `r` of the beat maps to its first half,
 * the rest to the second, so an eighth-note shape lands on the swung "and".
 * r = .5 is the identity. */
export function swingPhase(phase01, r = .5) {
  return phase01 < r ? .5 * phase01 / r : .5 + .5 * (phase01 - r) / (1 - r);
}

/** The swing ratio of one window's off-beat onset phases (each in [.5,.8)):
 * the median when there are at least SWING_MIN_ONSETS and their IQR is under
 * SWING_MAX_IQR, else .5; clamped to [.5, min(SWING_MAX, maxRatio)], and .5
 * below SWING_STRAIGHT_BELOW. */
export function swingRatio(phases, maxRatio = SWING_MAX) {
  if (phases.length < SWING_MIN_ONSETS) return .5;
  const s = Float64Array.from(phases).sort();
  const q = (p) => s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))];
  if (q(.75) - q(.25) >= SWING_MAX_IQR) return .5;
  const r = Math.max(.5, Math.min(SWING_MAX, maxRatio, q(.5)));
  return r < SWING_STRAIGHT_BELOW ? .5 : r;
}

export class GrooveKit {
  constructor({ timeline = [], transport, analyzedThroughMs = null, energyCurves = null, shift = 0, rotation = 0,
    durationMs = null } = {}) {
    const anchor = new GridAnchor(transport, { analyzedThroughMs });
    const f = anchor.tactus;
    const endMs = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : (timeline.at(-1)?.tMs ?? 0) + 1000;
    const energyAt = (t) => energyCurves?.globalEnergyNorm?.(t) ?? energyCurves?.globalEnergy?.(t) ?? 0;
    const rhythm = timeline.filter(e => e.role === 'RHYTHM' && Number.isFinite(e.tMs)).map(e => e.tMs).sort((a, b) => a - b);
    // Felt beat times, segment by segment, exactly as GridAnchor counts them:
    // beat k (re-centred) sounds at anchorMs + (k + shift) * felt period.
    const segs = transport.segments, snap = {};
    const beats = new Map();
    for (let i = 0; i < segs.length; i++) {
      const start = i === 0 ? 0 : segs[i].tMs;
      const end = i + 1 < segs.length ? Math.min(endMs, segs[i + 1].tMs) : endMs;
      if (end <= start) continue;
      const s = transport.writeSnapshot(start, snap);
      const pf = s.periodMs * f, a0 = s.anchorMs;
      for (let k = Math.ceil((start - a0) / pf - shift); ; k++) {
        const t = a0 + (k + shift) * pf;
        if (t >= end) break;
        if (t >= start) beats.set(k, { t, pf });
      }
    }
    const ks = [...beats.keys()].sort((a, b) => a - b);
    const k0 = this.beatK0 = ks.length ? ks[0] : 0;
    const nBeats = ks.length ? ks.at(-1) - k0 + 1 : 0;
    this.beatPos = new Int8Array(nBeats).fill(-1);
    this.beatNum = new Uint8Array(nBeats).fill(4);
    this.beatClarity = new Float32Array(nBeats);
    this.beatIntensity = new Float32Array(nBeats);
    this.beatSwing = new Float32Array(nBeats).fill(.5);
    const beatBar = new Float64Array(nBeats).fill(NaN);
    const bars = new Map(); // bar -> { beats, hits, e, eN }
    for (const k of ks) {
      const { t, pf } = beats.get(k);
      const a = anchor.update(t);
      if (!a.live) continue;
      const num = a.beat.numerator, idx = k - k0;
      const pos = (((k - rotation) % num) + num) % num, bar = Math.floor((k - rotation) / num);
      this.beatPos[idx] = pos; this.beatNum[idx] = num; beatBar[idx] = bar;
      let B = bars.get(bar);
      if (!B) bars.set(bar, B = { beats: 0, hits: 0, e: 0, eN: 0 });
      B.beats++;
      const j = firstAtOrAfter(rhythm, t - PULSE_WINDOW_MS);
      if (j < rhythm.length && rhythm[j] <= t + PULSE_WINDOW_MS) B.hits++;
      B.e += energyAt(Math.max(0, t)) + energyAt(Math.max(0, t + pf / 2)); B.eN += 2;
    }
    for (let idx = 0; idx < nBeats; idx++) {
      const B = bars.get(beatBar[idx]);
      if (!B) continue;
      const clarity = B.beats ? B.hits / B.beats : 0;
      this.beatClarity[idx] = clarity;
      this.beatIntensity[idx] = clamp01(.6 * (B.eN ? B.e / B.eN : 0) + .4 * clarity);
    }
    // Swing per 8-bar window, from hat and snare phases in [.5, .8).
    const windows = new Map(); // window -> { phases, maxRatio }
    const hats = [], nods = [];
    for (const e of timeline) {
      if (e.role !== 'RHYTHM' || e.kick || !Number.isFinite(e.tMs) || !Number.isFinite(e.vel)) continue;
      if (e.pitch !== SNARE_PITCH && e.pitch !== HAT_PITCH) continue;
      const a = anchor.update(e.tMs);
      if (!a.live) continue;
      const b = a.beat, x = b.beatIndex + b.phase01 - shift, num = b.numerator;
      const kf = Math.floor(x), ph = x - kf;
      if (ph >= .5 && ph < .8) {
        const w = Math.floor(Math.floor((kf - rotation) / num) / SWING_WINDOW_BARS);
        let W = windows.get(w);
        if (!W) windows.set(w, W = { phases: [], maxRatio: SWING_MAX });
        W.phases.push(ph);
        W.maxRatio = Math.min(W.maxRatio, 1 - SWING_OFFBEAT_FLOOR_MS / b.periodMs);
      }
      if (e.pitch === HAT_PITCH) hats.push(e);
      else if (e.vel >= NOD_MIN_VEL) {
        const near = Math.round(x);
        const pos = (((near - rotation) % num) + num) % num;
        if (Math.abs(x - near) < ON_GRID_TOL && BACKBEAT[num]?.includes(pos)) nods.push(e);
      }
    }
    this.windowSwing = new Map();
    for (const [w, W] of windows) this.windowSwing.set(w, swingRatio(W.phases, W.maxRatio));
    for (let idx = 0; idx < nBeats; idx++) {
      if (Number.isNaN(beatBar[idx])) continue;
      const r = this.windowSwing.get(Math.floor(beatBar[idx] / SWING_WINDOW_BARS));
      if (r !== undefined) this.beatSwing[idx] = r;
    }
    hats.sort((a, b) => a.tMs - b.tMs);
    const keptHats = [];
    for (const h of hats) if (!keptHats.length || h.tMs - keptHats.at(-1).tMs >= HAT_MIN_GAP_MS) keptHats.push(h);
    this.hatTimes = Float64Array.from(keptHats, h => h.tMs);
    this.hatVel = Float64Array.from(keptHats, h => h.vel);
    nods.sort((a, b) => a.tMs - b.tMs);
    this.nodTimes = Float64Array.from(nods, e => e.tMs);
    this.nodVel = Float64Array.from(nods, e => e.vel);
    this.phaseShift = shift; this.rotation = rotation;
  }

  /** Index into the beat tables of re-centred felt beat k, clamped (-1 when
   * the song has no felt beats). */
  index(k) {
    const n = this.beatPos.length;
    return n ? Math.min(n - 1, Math.max(0, k - this.beatK0)) : -1;
  }
}
