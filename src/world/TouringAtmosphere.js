import { hexLerp } from '../utils/color.js';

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

export function touringNightAmount(night01 = 0) {
  const night = Number.isFinite(night01) ? Math.max(0, Math.min(1, night01)) : 0;
  return night * .78;
}

export function touringScenicProfile(profile, night01 = 0) {
  const night = touringNightAmount(night01);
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

export function touringWaterPalette(night01 = 0) {
  const night = touringNightAmount(night01);
  return {
    water: hexLerp(DAY.water, NIGHT.water, night),
    deepWater: hexLerp(DAY.deepWater, NIGHT.deepWater, night),
  };
}
