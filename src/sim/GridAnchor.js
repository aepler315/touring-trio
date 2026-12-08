// The trio's song clock: an allocation-free view of SongBeatTransport, updated
// once per fixed step (TrioPerformance._step). EnsembleDirector reads it as its
// beat anchor ({ periodMs, confidence, phaseRad(t) }); Broshi reads `beat`.
//
// Everything here is a pure function of heard time over the transport's
// immutable arrays, so a cold seek and continuous play read identical values.
//
// Confidence is the analysis' own tempo confidence for the segment under t,
// tapered to 0 over the last 2 s before an opening analysis stops
// (analyzedThroughMs), and 0 in free time. At or below ANCHOR_MIN_CONFIDENCE
// the grid is not live and every consumer takes its pre-grid path.
//
// Tactus: the analyser can lock to double or half time (measured on real
// analyses, docs/touring-trio-groove-lock.md "M1": 244 and 256 bpm grids for
// ~122/128 bpm music, a 60 bpm grid for a 120 bpm groove). The trio dances to
// a felt beat, so the anchor folds the grid period by one octave factor into
// [TACTUS_MIN_MS, TACTUS_MAX_MS] (75-150 bpm). The factor is chosen once per
// song from the median segment period: a per-segment choice flips between
// octaves when a tempo map straddles an edge. Folding keeps the grid's own
// beat phase: a doubled period lands on the grid's even beats, counted from
// the bar origin.
import { clamp01 } from '../utils/math.js';

const TWO_PI = Math.PI * 2;
export const ANCHOR_MIN_CONFIDENCE = 0.05;
export const PARTIAL_TAPER_MS = 2000;
export const TACTUS_MIN_MS = 400;
export const TACTUS_MAX_MS = 800;
// M3: a bar with no audible pulse (no RHYTHM onset on any beat) keeps half
// the pull; a fully clear bar keeps all of it. Floored so a drumless bridge
// loosens the lock instead of dropping it.
export const CLARITY_FLOOR = 0.5;

/** Octave factor that moves a grid period into the tactus range. */
export function tactusFactor(periodMs) {
  if (!(periodMs > 0)) return 1;
  let f = 1;
  while (periodMs * f < TACTUS_MIN_MS) f *= 2;
  while (periodMs * f > TACTUS_MAX_MS) f /= 2;
  return f;
}

export class GridAnchor {
  /** @param {import('./SongBeatTransport.js').SongBeatTransport} transport */
  constructor(transport, { analyzedThroughMs = null } = {}) {
    this.transport = transport;
    this.analyzedThroughMs = Number.isFinite(analyzedThroughMs) ? analyzedThroughMs : null;
    this._snap = {};
    this._scratch = {};
    this._seg = 0;
    const periods = transport.segments.map(seg => seg.beatPeriodMs).sort((a, b) => a - b);
    this.tactus = tactusFactor(periods[Math.floor(periods.length / 2)]);
    this._segStart = Infinity; this._segEnd = -Infinity;
    // The anchor contract EnsembleDirector reads.
    this.periodMs = 500;
    this.anchorMs = 0;
    this.confidence = 0;
    this.live = false;
    // What Broshi and later grid consumers read: the felt beat.
    this.beat = { timeMs: 0, periodMs: 500, gridPeriodMs: 500, beatIndex: 0, phase01: 0, numerator: 4,
      confidence: 0, live: false };
    // M3: the pull strength EnsembleDirector reads when set (setClarity):
    // confidence x lerp(CLARITY_FLOOR, 1, pulseClarity of the bar). NaN
    // without a table, and then the ensemble uses `confidence` as before.
    // `live` never reads it.
    this.pullConfidence = NaN;
    this._clarity = null; this._clarityK0 = 0;
  }

  /** Per-felt-beat pulse clarity (GrooveKit.beatClarity, indexed from felt
   * beat k0), which weights the pull. */
  setClarity(byBeat, k0) {
    this._clarity = byBeat && byBeat.length ? byBeat : null;
    this._clarityK0 = k0 | 0;
  }

  partialTaper(tMs) {
    return this.analyzedThroughMs == null ? 1 : clamp01((this.analyzedThroughMs - tMs) / PARTIAL_TAPER_MS);
  }

  /** Read the song clock at tMs. Returns this. */
  update(tMs) {
    const s = this.transport.writeSnapshot(tMs, this._snap);
    const segs = this.transport.segments;
    let i = this._seg;
    if (i >= segs.length) i = segs.length - 1;
    while (i > 0 && segs[i].tMs > tMs) i--;
    while (i + 1 < segs.length && segs[i + 1].tMs <= tMs) i++;
    this._seg = i;
    this._segStart = i === 0 ? -Infinity : segs[i].tMs;
    this._segEnd = i + 1 < segs.length ? segs[i + 1].tMs : Infinity;
    this.periodMs = s.periodMs * this.tactus;
    this.anchorMs = s.anchorMs;
    this.confidence = s.freeTime ? 0 : (s.confidence || 0) * this.partialTaper(tMs);
    this.live = this.confidence > ANCHOR_MIN_CONFIDENCE;
    const b = this.beat;
    b.timeMs = tMs; b.periodMs = this.periodMs; b.gridPeriodMs = s.periodMs;
    // Beat count and phase on the felt beat (f = 1/2 counts every other grid beat).
    const beats = (tMs - s.anchorMs) / this.periodMs;
    b.beatIndex = Math.floor(beats); b.phase01 = s.freeTime ? 0 : beats - b.beatIndex;
    b.numerator = s.numerator; b.confidence = this.confidence; b.live = this.live;
    const table = this._clarity;
    if (table) {
      const k = Math.min(table.length - 1, Math.max(0, b.beatIndex - this._clarityK0));
      this.pullConfidence = this.confidence * (CLARITY_FLOOR + (1 - CLARITY_FLOOR) * table[k]);
    }
    return this;
  }

  /** Song phase (radians) at t on the felt beat. Allocation-free: it reuses
   * the segment read by update() while t stays inside it, which is every
   * call EnsembleDirector makes. */
  phaseRad(tMs) {
    let anchorMs = this.anchorMs, periodMs = this.periodMs;
    if (!(tMs >= this._segStart && tMs < this._segEnd)) {
      const s = this.transport.writeSnapshot(tMs, this._scratch);
      anchorMs = s.anchorMs; periodMs = s.periodMs * this.tactus;
    }
    const x = (tMs - anchorMs) / periodMs;
    return TWO_PI * (x - Math.floor(x));
  }
}
