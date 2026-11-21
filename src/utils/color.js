// Gamma-correct color interpolation (spec §4.1.4). Naive sRGB channel lerp
// muddies through gray; interpolating in linear light keeps transitions vivid.
import { clamp01, lerpHue } from './math.js';

const GAMMA = 2.2;

function toLinear(c) {
  return Math.pow(c / 255, GAMMA);
}

function toSrgb(c) {
  return Math.round(255 * Math.pow(Math.max(c, 0), 1 / GAMMA));
}

export function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex(r, g, b) {
  const n = (Math.round(clamp01(r / 255) * 255) << 16) | (Math.round(clamp01(g / 255) * 255) << 8) | Math.round(clamp01(b / 255) * 255);
  return '#' + (n >>> 0).toString(16).padStart(6, '0');
}

/** Linear-light hex→hex interpolation. Memoize on quantized t for hot paths. */
export function hexLerp(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  const ch = (ca, cb) => toSrgb(toLinear(ca) * (1 - t) + toLinear(cb) * t);
  return rgbToHex(ch(A.r, B.r), ch(A.g, B.g), ch(A.b, B.b));
}

export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  const d = max - min;
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    switch (max) {
      case r: h = 60 * (((g - b) / d) % 6); break;
      case g: h = 60 * ((b - r) / d + 2); break;
      case b: h = 60 * ((r - g) / d + 4); break;
    }
    if (h < 0) h += 360;
  }
  return { h, s, l };
}

export function hslToRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

/** Hue takes the shortest arc; saturation/lightness lerp linearly. Keeps sunsets vivid mid-transition. */
export function hexLerpHsl(a, b, t) {
  const A = rgbToHsl(hexToRgb(a).r, hexToRgb(a).g, hexToRgb(a).b);
  const B = rgbToHsl(hexToRgb(b).r, hexToRgb(b).g, hexToRgb(b).b);
  const h = lerpHue(A.h, B.h, t);
  const s = A.s + (B.s - A.s) * t;
  const l = A.l + (B.l - A.l) * t;
  const rgb = hslToRgb(h, s, l);
  return rgbToHex(rgb.r, rgb.g, rgb.b);
}

/** Rotate a hex color's hue by `deg` (mod 360), preserving saturation/lightness. */
export function rotateHueHex(hex, deg) {
  const { r, g, b } = hexToRgb(hex);
  const hsl = rgbToHsl(r, g, b);
  const rgb = hslToRgb(((hsl.h + deg) % 360 + 360) % 360, hsl.s, hsl.l);
  return rgbToHex(rgb.r, rgb.g, rgb.b);
}

/** Small memoization cache for per-frame full-profile blends (128 quantized steps). */
export class LerpCache {
  constructor(steps = 128, fn = hexLerp) {
    this.steps = steps;
    this.fn = fn;
    this.cache = new Map();
  }
  get(a, b, t) {
    const q = Math.round(clamp01(t) * this.steps);
    const key = a + '|' + b + '|' + q;
    let v = this.cache.get(key);
    if (v === undefined) {
      v = this.fn(a, b, q / this.steps);
      this.cache.set(key, v);
    }
    return v;
  }
}

// OKLab (Bjorn Ottosson), on true sRGB transfer curves, so equal offsets are
// equal perceived colour changes. Used for small, measured colour casts.
const srgbToLinear = (c) => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
const linearToSrgb = (x) => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(Math.max(0, x), 1 / 2.4) - 0.055);

export function hexToOklab(hex) {
  const { r, g, b } = hexToRgb(hex);
  const R = srgbToLinear(r), G = srgbToLinear(g), B = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return {
    L: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  };
}

export function oklabToHex({ L, a, b }) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return rgbToHex(
    linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
  );
}

/** Shift a colour by (da, db) in the OKLab a/b plane, lightness unchanged. */
export function oklabShiftHex(hex, da = 0, db = 0) {
  if (!da && !db) return hex;
  const c = hexToOklab(hex);
  return oklabToHex({ L: c.L, a: c.a + da, b: c.b + db });
}
