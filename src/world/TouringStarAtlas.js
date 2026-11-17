import { clamp01, mulberry32, smoothstep } from '../utils/math.js';
import { generateCatalogue, galacticBandCenterY } from './StarCatalogue.js';

const STAR_COUNT = 3200, DUST_COUNT = 2048, SKY_FRAC = .56;
const COLORS = ['#c2d9ff', '#edf4ff', '#fff0d6', '#ffddba'];
const SIDES = [.46, .62, .8, 1.05, 1.35, 1.7];
const ALPHAS = [.42, .5, .58, .72, .84, .96];
const ALPHA_STEPS = 128;

const temperatureBand = temp => temp >= 8000 ? 0 : temp >= 5600 ? 1 : temp >= 3900 ? 2 : 3;
const brightnessLevel = i => i < 32 ? 5 : i < 160 ? 4 : i < 640 ? 3 : i < 1408 ? 2 : i < 2368 ? 1 : 0;
const wrap01 = value => ((value % 1) + 1) % 1;
const galaxyCenter = x => galacticBandCenterY(.5, 1)
  + .15 * Math.sin(x * Math.PI * 2 - .6) + .025 * Math.sin(x * Math.PI * 4 + .4);

function spreadOrder(points) {
  const distances = new Float64Array(points.length).fill(Infinity), used = new Uint8Array(points.length), order = [];
  let next = 0;
  for (let n = 0; n < points.length; n++) {
    const chosen = points[next]; used[next] = 1; order.push(next);
    let farthest = -1;
    for (let i = 0; i < points.length; i++) {
      if (used[i]) continue;
      const d = Math.hypot((points[i].x - chosen.x) / 1024, (points[i].y - chosen.y) / 576);
      distances[i] = Math.min(distances[i], d);
      if (distances[i] > farthest) { farthest = distances[i]; next = i; }
    }
  }
  return order;
}

// Two smooth, incommensurate oscillators keep even faint stars steadily alive.
// The draw path samples this light into 128 alpha steps while holding each
// subpixel footprint fixed: changing tiny path edges caused large Canvas-AA
// jumps in real browser probes despite mathematically smooth emitted area.
export function touringStarFlux(star, timeMs) {
  const seconds = Number.isFinite(timeMs) ? timeMs / 1000 : 0;
  const amplitude = star.hero ? .11 : .22 + (5 - star.level) * .025;
  return 1 + amplitude * (.74 * Math.sin(seconds * star.rate + star.phase)
    + .26 * Math.sin(seconds * star.rate * 1.713 + star.phase * 2.19));
}

function galaxyRibbon(ctx, width, skyH, drift, halfWidth, color, alpha) {
  ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.beginPath();
  for (let edge = 0; edge < 2; edge++) {
    for (let i = 0; i <= 48; i++) {
      const u = (edge ? 48 - i : i) / 48;
      const sourceX = u - drift;
      const center = galaxyCenter(sourceX) * skyH;
      const ripple = Math.sin(sourceX * Math.PI * 6 + .4) * .012 * skyH
        + Math.sin(sourceX * Math.PI * 18) * .004 * skyH;
      const x = u * width, y = center + ripple + (edge ? 1 : -1) * halfWidth * skyH;
      if (edge === 0 && i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
  }
  ctx.closePath(); ctx.fill();
}

function drawAtlas(atlas, ctx, viewport, { timeMs = 0, night = 1, worldX = 0, quality = 0, opacity = 1 } = {}) {
  const { width, height } = viewport, skyH = height * SKY_FRAC;
  const nightGain = (.025 + .975 * smoothstep(.04, .82, clamp01(night))) * clamp01(opacity);
  const drift = (Number.isFinite(worldX) ? worldX : 0) * .0000006;
  const matrix = ctx.getTransform?.();
  const sx = matrix ? Math.hypot(matrix.a, matrix.b) || 1 : 1;
  const sy = matrix ? Math.hypot(matrix.c, matrix.d) || 1 : 1;
  const unitX = 1 / sx, unitY = 1 / sy;
  let fills = 0, dustDrawn = 0;
  ctx.save();
  try {
    ctx.beginPath(); ctx.rect(0, 0, width, skyH); ctx.clip();
    ctx.globalCompositeOperation = 'lighter';
    // A restrained galactic wash plus dark bifurcation. The stars and dust
    // use exactly this plane, so there is no disconnected painted sky stripe.
    for (const [halfWidth, alpha] of [[.2, .004], [.16, .006], [.12, .007], [.09, .009], [.06, .008], [.035, .007]]) {
      galaxyRibbon(ctx, width, skyH, drift, halfWidth, '#9aa9c5', nightGain * alpha); fills++;
    }
    ctx.globalCompositeOperation = 'source-over';
    galaxyRibbon(ctx, width, skyH, drift, .021, '#101a29', nightGain * .025); fills++;
    galaxyRibbon(ctx, width, skyH, drift, .009, '#101a29', nightGain * .04); fills++;
    ctx.globalCompositeOperation = 'lighter';

    for (let bucket = 0; bucket < atlas.dustGroups.length; bucket++) {
      const group = atlas.dustGroups[bucket];
      if (!group.length) continue;
      ctx.fillStyle = COLORS[bucket % 4];
      ctx.globalAlpha = nightGain * (bucket < 4 ? .25 : .32);
      ctx.beginPath();
      for (const dust of group) {
        if (quality >= 4 && dust.id % 2) continue;
        const x = wrap01(dust.x + drift) * width, y = dust.y * skyH;
        const side = dust.side;
        ctx.rect(x - side * unitX / 2, y - side * unitY / 2, side * unitX, side * unitY);
        dustDrawn++;
      }
      ctx.fill(); fills++;
    }
    for (const group of atlas.twinkleGroups) group.length = 0;
    for (const star of atlas.stars) {
      const alpha = nightGain * clamp01(ALPHAS[star.level] * touringStarFlux(star, timeMs));
      const step = Math.round(alpha * (ALPHA_STEPS - 1));
      if (step > 0) atlas.twinkleGroups[star.color * ALPHA_STEPS + step].push(star);
    }
    for (let bucket = 0; bucket < atlas.twinkleGroups.length; bucket++) {
      const group = atlas.twinkleGroups[bucket];
      if (!group.length) continue;
      ctx.fillStyle = COLORS[Math.floor(bucket / ALPHA_STEPS)];
      ctx.globalAlpha = (bucket % ALPHA_STEPS) / (ALPHA_STEPS - 1);
      ctx.beginPath();
      for (const star of group) {
        const x = wrap01(star.x + drift) * width, y = star.y * skyH;
        const side = SIDES[star.level] * star.extinction;
        ctx.rect(x - side * unitX / 2, y - side * unitY / 2, side * unitX, side * unitY);
      }
      ctx.fill(); fills++;
    }
    // Only 32 blue-noise-spaced hero stars receive a tiny optical halo.
    // Batch each color/ring; never create a gradient or sprite per star.
    for (let color = 0; color < atlas.heroes.length; color++) {
      const group = atlas.heroes[color];
      if (!group.length) continue;
      ctx.fillStyle = COLORS[color];
      for (let ring = 0; ring < 2; ring++) {
        ctx.globalAlpha = nightGain * (ring ? .055 : .025); ctx.beginPath();
        for (const star of group) {
          const x = wrap01(star.x + drift) * width, y = star.y * skyH;
          const r = ring ? 1.8 : 3.2;
          ctx.moveTo(x + r * unitX, y);
          ctx.ellipse(x, y, r * unitX, r * unitY, 0, 0, Math.PI * 2);
        }
        ctx.fill(); fills++;
      }
    }
  } finally { ctx.restore(); }
  return { stars: atlas.stars.length, dust: dustDrawn, heroes: 32, fills, nightGain };
}

export function createTouringStarAtlas(seed = 1) {
  // Existing stellar luminosity/spectral sampling provides the population;
  // normalize once so resizing cannot concentrate the sky into a central band.
  const catalogue = generateCatalogue((seed ^ 0x51a2f19) >>> 0, STAR_COUNT, 1024, 576);
  // Poisson insertion order grows outward from its first point. Its first
  // 32 points can all occupy one corner, so reserve the bright tiers by a
  // deterministic farthest-point traversal of the entire spaced population.
  const candidates = catalogue.slice(0, 256), order = spreadOrder(candidates);
  const starGroups = Array.from({ length: 24 }, () => []), heroes = Array.from({ length: 4 }, () => []);
  const stars = catalogue.map((source, i) => {
    const level = brightnessLevel(i), color = temperatureBand(source.tempK);
    const position = i < candidates.length ? candidates[order[i]] : source;
    const star = Object.freeze({ x: position.x / 1024, y: position.y / 576, level, color,
      hero: i < 32, phase: source.phase, rate: 1.4 + (source.phase * 7 % 1) * 3.2,
      extinction: .78 + .22 * Math.sqrt(position.altitude01) });
    starGroups[level * 4 + color].push(star);
    if (star.hero) heroes[color].push(star);
    return star;
  });
  const rand = mulberry32((seed ^ 0x6a1ac715) >>> 0);
  const dustGroups = Array.from({ length: 8 }, () => []), dust = [];
  while (dust.length < DUST_COUNT) {
    const x = rand(), gaussian = Math.sqrt(-2 * Math.log(Math.max(.00001, rand()))) * Math.cos(rand() * Math.PI * 2);
    const center = galaxyCenter(x), y = center + gaussian * .115;
    if (y < 0 || y > 1) continue;
    // Absorbing dust leaves a broken dark lane through the star cloud.
    if (Math.abs(y - center - .015 * Math.sin(x * 15)) < .019 && rand() < .82) continue;
    const point = Object.freeze({ id: dust.length, x, y, side: .22 + rand() * .15 });
    const bucket = Math.floor(rand() * 8); dustGroups[bucket].push(point); dust.push(point);
  }
  const twinkleGroups = Array.from({ length: ALPHA_STEPS * COLORS.length }, () => []);
  const atlas = { stars: Object.freeze(stars), dust: Object.freeze(dust), starGroups, dustGroups, heroes, twinkleGroups };
  atlas.draw = (ctx, viewport, options) => drawAtlas(atlas, ctx, viewport, options);
  return Object.freeze(atlas);
}
