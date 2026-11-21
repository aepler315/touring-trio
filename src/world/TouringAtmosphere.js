import { hexLerp, oklabShiftHex } from '../utils/color.js';
import { TONE_LIBRARY } from '../audio/songprint/backdropPrint.js';

// Physical backdrop colors do not follow the performers' spectral hues.
// The Teton stage stays alpine through every biome; night is blue and
// readable, rather than a near-black violet wash over pastel silhouettes.
const DAY = Object.freeze({
  sky: ['#245487', '#6094b8', '#bdccd3'],
  rock: '#747d7c', water: '#537e9e', deepWater: '#294f70',
});
const NIGHT = Object.freeze({
  sky: ['#122e4c', '#365d7c', '#819caf'],
  rock: '#405565', water: '#294863', deepWater: '#102b47',
});

// The recording's light (Songprint's colour half, much reduced). Songprint
// tints a print by the recording's tone: spectral tilt and mid curve, mapped
// linearly onto the OKLab a/b plane. The alpine stage keeps its natural
// colours, so here the same measurement becomes only a slight cast: a
// bass-heavy, dark recording warms the light, a bright one cools it; a
// scooped one leans rose, a mid-forward one leans green. Tone is
// standardised by the library's own centre and spread (TONE_LIBRARY), fixed
// for every song, so typical recordings land at about the smallest visible
// step (0.02 in OKLab) and the cap keeps every cast inside the alpine
// palette.
export const TONE_CAST_MAX = Object.freeze({ warm: 0.03, rose: 0.016 });

export function touringToneCast(print) {
  if (!print || !Number.isFinite(print.tilt) || !Number.isFinite(print.curve)) return null;
  const warm = Math.tanh((print.tilt - TONE_LIBRARY.tilt[0]) / TONE_LIBRARY.tilt[1]);
  const rose = Math.tanh((print.curve - TONE_LIBRARY.curve[0]) / TONE_LIBRARY.curve[1]);
  // Warm light is +b (toward amber) with a touch of +a.
  return Object.freeze({
    da: TONE_CAST_MAX.rose * rose + TONE_CAST_MAX.warm * .25 * warm,
    db: TONE_CAST_MAX.warm * warm,
  });
}

// Shifted palettes are memoised per cast object: a song keeps one cast.
const castPalettes = new WeakMap();
function palettesFor(cast) {
  if (!cast) return { DAY, NIGHT };
  let p = castPalettes.get(cast);
  if (!p) {
    const shift = (pal) => Object.freeze({
      sky: pal.sky.map(c => oklabShiftHex(c, cast.da, cast.db)),
      rock: oklabShiftHex(pal.rock, cast.da, cast.db),
      water: oklabShiftHex(pal.water, cast.da, cast.db),
      deepWater: oklabShiftHex(pal.deepWater, cast.da, cast.db),
    });
    p = { DAY: shift(DAY), NIGHT: shift(NIGHT) };
    castPalettes.set(cast, p);
  }
  return p;
}

export function touringNightAmount(night01 = 0) {
  const night = Number.isFinite(night01) ? Math.max(0, Math.min(1, night01)) : 0;
  return night * .78;
}

export function touringScenicProfile(profile, night01 = 0, cast = null) {
  const night = touringNightAmount(night01);
  const { DAY, NIGHT } = palettesFor(cast);
  const sky = DAY.sky.map((color, i) => hexLerp(color, NIGHT.sky[i], night));
  return {
    ...profile,
    sky,
    skyStops: null,
    silhouette: hexLerp(DAY.rock, NIGHT.rock, night),
    celestial: {
      ...profile?.celestial,
      kind: 'sun', color: hexLerp('#fff4d7', '#dce9f2', night),
      haloColor: hexLerp('#e7eef0', '#aec7db', night),
      radius: 38, ring: false, shape: null, shattered: false, veiled: false,
      wireframe: false, companions: [],
    },
  };
}

export function touringWaterPalette(night01 = 0, cast = null) {
  const night = touringNightAmount(night01);
  const { DAY, NIGHT } = palettesFor(cast);
  return {
    water: hexLerp(DAY.water, NIGHT.water, night),
    deepWater: hexLerp(DAY.deepWater, NIGHT.deepWater, night),
  };
}
