import { hashSeed, mulberry32 } from '../utils/math.js';
import { hexLerp } from '../utils/color.js';
import { strokeTouringWire } from './TouringWireframe.js';

// Falling snow over the touring stage, painted at output resolution in the
// foreground fit. Every flake is a pure function of heard time, song seed and
// travel, so a cold seek or an export reproduces the same pixels. No state is
// integrated over dt, no canvas is allocated, and each layer is one fill.
//
// far: many small, slow flakes behind the trio (after the lake reflection,
//      so the mirror never shows flakes). near: few larger, faster flakes in
//      front of the cast, drifting with travel parallax.
export const SNOW_LAYERS = Object.freeze({
  far: Object.freeze({ count: 560, size: [1.3, 2.6], fall: [28, 52], sway: [4, 12], parallax: .18, alpha: .72, salt: 'far' }),
  near: Object.freeze({ count: 120, size: [2.8, 5.2], fall: [75, 130], sway: [10, 26], parallax: .55, alpha: .86, salt: 'near' }),
});

const flakeCache = new Map();

/** Seeded per-flake constants, cached per (seed, layer). Bounded: two layers
 *  for at most the four most recent song seeds. */
function flakesFor(seed, layerKey) {
  const key = `${seed >>> 0}:${layerKey}`;
  let flakes = flakeCache.get(key);
  if (flakes) return flakes;
  const cfg = SNOW_LAYERS[layerKey];
  const rand = mulberry32(hashSeed(`touring-snow:v1:${cfg.salt}:${seed >>> 0}`));
  const lerp = ([a, b], t) => a + (b - a) * t;
  flakes = Array.from({ length: cfg.count }, () => Object.freeze({
    x: rand(), y: rand(), size: lerp(cfg.size, rand()), fall: lerp(cfg.fall, rand()),
    sway: lerp(cfg.sway, rand()), swayHz: .12 + .22 * rand(), phase: rand() * Math.PI * 2,
  }));
  flakeCache.set(key, flakes);
  while (flakeCache.size > 8) flakeCache.delete(flakeCache.keys().next().value);
  return flakes;
}

const wrap = (v, span) => ((v % span) + span) % span;

/** Flake rectangles in stage space for one layer at one heard time. */
export function snowfallFlakes(stage, layerKey, {
  timeMs = 0, worldX = 0, seed = 0, quality = 0, particleMul = 1,
} = {}) {
  const cfg = SNOW_LAYERS[layerKey];
  if (!cfg || !(stage?.width > 0 && stage?.height > 0)) return [];
  const { width, height } = stage;
  const scale = height / 720;
  const t = Number.isFinite(timeMs) ? timeMs / 1000 : 0;
  const travel = Number.isFinite(worldX) ? worldX : 0;
  const shed = (quality >= 4 ? .5 : 1) * Math.max(0, Math.min(1, Number.isFinite(particleMul) ? particleMul : 1));
  const flakes = flakesFor(seed, layerKey);
  const n = Math.floor(flakes.length * shed);
  // A slow, seed-free gust: the whole fall leans and eases together.
  const wind = (14 + 10 * Math.sin(t * .21) + 6 * Math.sin(t * .057 + 1.7)) * scale;
  const margin = 8 * scale, spanX = width + margin * 2, spanY = height + margin * 2;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = flakes[i];
    const y = wrap(f.y * spanY + t * f.fall * scale, spanY) - margin;
    const x = wrap(f.x * spanX + t * wind - travel * cfg.parallax
      + Math.sin(t * f.swayHz * Math.PI * 2 + f.phase) * f.sway * scale, spanX) - margin;
    const s = f.size * scale;
    out[i] = { x: x - s / 2, y: y - s / 2, s };
  }
  return out;
}

export function drawTouringSnowfall(ctx, stage, layerKey, options = {}) {
  const wireframe = Number.isFinite(options.hue);
  const flakes = snowfallFlakes(stage, layerKey, wireframe
    ? { ...options, particleMul: (options.particleMul ?? 1) * .32 } : options);
  if (!flakes.length) return { layer: layerKey, flakes: 0 };
  const night = Number.isFinite(options.night01) ? Math.max(0, Math.min(1, options.night01)) : 0;
  ctx.save();
  try {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha *= SNOW_LAYERS[layerKey].alpha * (options.opacity ?? 1);
    ctx.fillStyle = hexLerp('#f4f7fb', '#bccbdc', night * .75);
    ctx.beginPath();
    const dy = Number.isFinite(options.offsetY) ? options.offsetY : 0;
    if (wireframe) {
      for (const { x, y, s } of flakes) {
        ctx.moveTo(x, y + dy);
        ctx.lineTo(x + s * .44, y + dy + s);
      }
      strokeTouringWire(ctx, options.hue, { width: .69, alpha: .43, light: 77, glow: 0 });
    } else {
      for (const f of flakes) ctx.rect(f.x, f.y + dy, f.s, f.s);
      ctx.fill();
    }
  } finally { ctx.restore(); }
  return { layer: layerKey, flakes: flakes.length };
}
