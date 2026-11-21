// A song's Songprint, reduced to what the touring backdrop needs.
//
// The backdrop used to pick its real mountain range and its pan route with a
// hash of the song's identity seed. A hash turns "almost the same audio" into
// "unrelated output", so a live version, a demo or a remaster of a song got an
// unrelated range. Songprint's rule is the opposite: no hash and no random
// number anywhere, every output a continuous function of the samples. Here
// that rule is applied to the backdrop.
//
//   SHAPE   (which range, which stretch of it, how wide a window) comes from
//           the composition: the outline Songprint grows from the song's
//           pitch classes, turned so its tonal centre is at twelve o'clock.
//           Two recordings of one song grow the same outline.
//   LIGHT   (a slight warm/cool, green/rose cast on sky, rock and water)
//           comes from the recording: its tone balance.
//
// The traits are standardised against PRINT_CAL, the centre and spread of
// each one over a fixed 181-recording library (four artists, 51 songs with
// more than one recording). The calibration is the instrument's white
// balance: the same for every song, never chosen per song.
import { analyze, fifthsAngle } from './analyze.js';

export const BACKDROP_PRINT_VERSION = 1;

/** Library centre/spread of each raw trait (see the header). */
export const PRINT_CAL = Object.freeze({
  rc1: [0.1729, 0.0475], key: [0.4435, 0.1089], motion: [0.8244, 0.0750],
  rc3: [0.0139, 0.0498], rs3: [0.0219, 0.0512],
  pc2: [0.0664, 0.0652], ps2: [0.0218, 0.0811],
  pc3: [0.0504, 0.1855], ps3: [0.0802, 0.1983],
});
/** Library centre/spread of the recording's tone (dB cepstra), measured like
 *  PRINT_CAL. Songprint's own TONE_CAL (centre 2.9/-1.7, span 5.0) spreads a
 *  print across a vivid gamut; the backdrop's cast is capped far lower, so it
 *  standardises against the library's actual spread instead. */
export const TONE_LIBRARY = Object.freeze({ tilt: Object.freeze([2.729, 2.157]), curve: Object.freeze([-2.490, 2.943]) });

// Songprint's growth gains and ray count, as used to measure PRINT_CAL.
const GROWTH = { mean: 0.55, detail: 1.2, kappa: 8 };
const RAYS = 360;

/** The outline Songprint grows: final radius per ray, tonal centre at ray 0. */
export function printRim(desc) {
  const { slices, chroma, keyAngle } = desc;
  const last = desc.lastFraction ?? 1;
  const average = new Float64Array(12);
  for (let s = 0; s < slices; s++) for (let pc = 0; pc < 12; pc++) average[pc] += chroma[s * 12 + pc] / slices;
  const rim = new Float64Array(RAYS), kernel = new Float64Array(12);
  let max = 0;
  for (let j = 0; j < RAYS; j++) {
    const theta = (2 * Math.PI * j) / RAYS;
    let ksum = 0;
    for (let pc = 0; pc < 12; pc++) {
      kernel[pc] = Math.exp(GROWTH.kappa * (Math.cos(theta - (fifthsAngle(pc) - keyAngle)) - 1));
      ksum += kernel[pc];
    }
    let base = 0;
    for (let pc = 0; pc < 12; pc++) { kernel[pc] /= ksum; base += kernel[pc] * average[pc]; }
    let acc = 0;
    for (let s = 0; s < slices; s++) {
      let v = 0;
      for (let pc = 0; pc < 12; pc++) v += kernel[pc] * chroma[s * 12 + pc];
      const layer = Math.exp(GROWTH.mean * base + GROWTH.detail * (v - base));
      acc += s === slices - 1 ? layer * last : layer;
    }
    rim[j] = acc;
    if (acc > max) max = acc;
  }
  for (let j = 0; j < RAYS; j++) rim[j] /= max;
  return rim;
}

/** Raw, uncalibrated traits of a Songprint descriptor. */
export function rawPrintTraits(desc) {
  const rim = printRim(desc);
  let mean = 0;
  for (const v of rim) mean += v / RAYS;
  const harmonic = (k) => {
    let re = 0, im = 0;
    for (let j = 0; j < RAYS; j++) {
      const th = (2 * Math.PI * j) / RAYS;
      re += (rim[j] / mean) * Math.cos(k * th) / RAYS;
      im += (rim[j] / mean) * Math.sin(k * th) / RAYS;
    }
    return [re, im];
  };
  const [rc1] = harmonic(1), [rc3, rs3] = harmonic(3);
  // The song's pitch-class balance on the circle of fifths, turned by its
  // tonal centre, so its harmonics do not move when the song is transposed.
  let psum = 0;
  for (const v of desc.profile) psum += v;
  const profileHarmonic = (k) => {
    let re = 0, im = 0;
    for (let pc = 0; pc < 12; pc++) {
      const a = k * (fifthsAngle(pc) - desc.keyAngle);
      re += (desc.profile[pc] * Math.cos(a)) / psum;
      im += (desc.profile[pc] * Math.sin(a)) / psum;
    }
    return [re, im];
  };
  const [pc2, ps2] = profileHarmonic(2), [pc3, ps3] = profileHarmonic(3);
  // Harmonic motion: how far each second's harmony departs from the song's.
  const { slices, chroma, tone } = desc;
  const avg = new Float64Array(12);
  for (let s = 0; s < slices; s++) for (let pc = 0; pc < 12; pc++) avg[pc] += chroma[s * 12 + pc] / slices;
  let motion = 0;
  for (let s = 0; s < slices; s++) for (let pc = 0; pc < 12; pc++) motion += (chroma[s * 12 + pc] - avg[pc]) ** 2;
  motion = Math.sqrt(motion / (slices * 12));
  // Recording tone, weighted by audibility exactly as Songprint fades
  // silence to neutral, so a quiet intro's noise floor does not tint it.
  let w = 0, tilt = 0, curve = 0;
  for (let s = 0; s < slices; s++) {
    const x = Math.min(1, Math.max(0, (tone[s * 3 + 2] + 50) / 25));
    const audible = x * x * (3 - 2 * x);
    w += audible; tilt += audible * tone[s * 3]; curve += audible * tone[s * 3 + 1];
  }
  return { rc1, key: desc.keyStrength, motion, rc3, rs3, pc2, ps2, pc3, ps3,
    tilt: w > 0 ? tilt / w : TONE_LIBRARY.tilt[0], curve: w > 0 ? curve / w : TONE_LIBRARY.curve[0] };
}

const z = (raw, name) => (raw[name] - PRINT_CAL[name][0]) / PRINT_CAL[name][1];
const f32 = (v) => Math.fround(Number.isFinite(v) ? v : 0);

/**
 * The backdrop print: four standardised shape axes and two tone values, each
 * rounded to Float32 so a print restored from the analysis cache selects
 * exactly what a fresh one does.
 *
 *   focus   how firmly the harmony sits on its tonal centre (outline's
 *           first harmonic plus key strength). Measured song share 0.96.
 *   even    the outline's three-fold cosine balance. Song share 0.95.
 *   odd     the outline's three-fold sine balance. Song share 0.93.
 *   motion  how far each second's harmony departs from the song's average.
 *           Song share 0.94.
 *   tilt, curve  the recording's tone (dB cepstra), uncalibrated.
 *
 * "Song share" is the fraction of a trait's library variance that lies
 * between songs rather than between recordings of one song.
 */
export function backdropPrintFromDescriptor(desc) {
  if (!desc || !(desc.slices > 0)) return null;
  const raw = rawPrintTraits(desc);
  return Object.freeze({
    version: BACKDROP_PRINT_VERSION,
    focus: f32((z(raw, 'rc1') + z(raw, 'key')) / 2),
    even: f32((z(raw, 'pc3') + z(raw, 'rc3') + z(raw, 'pc2')) / 3),
    odd: f32((z(raw, 'ps2') + z(raw, 'ps3') + z(raw, 'rs3')) / 3),
    motion: f32(z(raw, 'motion')),
    tilt: f32(raw.tilt), curve: f32(raw.curve),
  });
}

/** Backdrop print straight from decoded channels; null when nothing is measurable. */
export function backdropPrint(channels, sampleRate) {
  return backdropPrintFromDescriptor(analyze(channels, sampleRate));
}

const PRINT_KEYS = ['focus', 'even', 'odd', 'motion', 'tilt', 'curve'];

/** Whether `print` is a complete, current backdrop print (e.g. from the cache). */
export function isBackdropPrint(print) {
  return !!print && print.version === BACKDROP_PRINT_VERSION
    && PRINT_KEYS.every((k) => Number.isFinite(print[k]) && Math.abs(print[k]) < 1e4);
}

/** A plain, Float32-exact copy for storage, or null. */
export function snapshotBackdropPrint(print) {
  if (!isBackdropPrint(print)) return null;
  const out = { version: BACKDROP_PRINT_VERSION };
  for (const k of PRINT_KEYS) out[k] = f32(print[k]);
  return Object.freeze(out);
}
