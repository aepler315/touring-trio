import { touringCameraAt } from '../world/TouringScene.js';
import { touringValleyGeometry } from '../world/TouringValleyBackdrop.js';
import { touringDancingRidgeWireframe } from '../world/TouringDancingRidge.js';
import { DANCE_LAYERS, ridgeKickEnv } from '../world/MountainChoreo.js';
import { touringStarFlux } from '../world/TouringStarAtlas.js';
import { paintTouringEdgeFoliage } from './TouringEdgeFoliage.js';
import { paintTouringRidgeMesh, paintTouringRidgePleats, songprintDepthPalette, strokeTouringWire } from './TouringWireframe.js';

function proceduralHorizons({ width, height }, waterY, worldX, seed) {
  const near = [], far = [], foothills = [], shoreline = [];
  const phase = (seed % 4001) * .021;
  for (let i = 0; i <= 160; i++) {
    const u = i / 160, x = width * u;
    const relief = (shift, rate) => {
      const u = (x + worldX * rate) / height;
      return .46 + .22 * Math.sin(u * 4.7 + phase + shift) + .13 * Math.sin(u * 10.9 + shift)
        + .09 * Math.sin(u * 23.7 + phase);
    };
    const r = relief(0, .075);
    const shoulder = (2 * u - 1) ** 2;
    const shoreY = waterY + height * (.012 + .008 * r);
    near.push({ x, y: height * (.47 - .25 * r - .056 * shoulder) });
    far.push({ x, y: height * (.34 - .17 * relief(2.1, .026) - .042 * shoulder) });
    foothills.push({ x, y: shoreY - height * (.018 + relief(4.2, .14) * .080) });
    shoreline.push({ x, y: shoreY });
  }
  return { near, far, foothills, shoreline };
}

function paintStars(ctx, stage, atlas, hue, timeMs, quality) {
  if (!atlas) return null;
  const { width, height } = stage;
  const limit = Math.min(atlas.stars.length, quality >= 4 ? 320 : 640);
  for (const [from, to, radius, opacity] of [[32, limit, .61, .35], [0, 32, 1.18, .71]]) {
    ctx.beginPath();
    for (let i = from; i < to; i++) {
      const star = atlas.stars[i], x = star.x * width, y = star.y * height;
      const r = radius * (star.extinction + .16 * touringStarFlux(star, timeMs));
      ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.fillStyle = `hsl(${hue} 72% 80% / ${opacity})`; ctx.fill();
  }
  return { stars: limit, heroes: 32, timeMs, resolution: 'output' };
}

function paintCelestial(ctx, stage, hue, kick, alpha = 1) {
  const { width, height } = stage;
  const x = width * .82, y = height * .052, radius = height * .026;
  ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2);
  strokeTouringWire(ctx, hue, { width: 1.1, alpha: (.64 + .22 * kick) * alpha, light: 82, glow: 1.1 });
  ctx.beginPath();
  for (const latitude of [-.60, 0, .60]) {
    const ry = radius * Math.sqrt(1 - latitude ** 2);
    ctx.moveTo(x + ry, y + radius * latitude);
    ctx.ellipse(x, y + radius * latitude, ry, ry * .23, 0, 0, Math.PI * 2);
  }
  for (const widthRatio of [.39, .77]) {
    ctx.moveTo(x + radius * widthRatio, y);
    ctx.ellipse(x, y, radius * widthRatio, radius, 0, 0, Math.PI * 2);
  }
  strokeTouringWire(ctx, hue, { width: .67, alpha: .39 * alpha, glow: 0 });
}

function paintReflection(ctx, waterY, depth, paint) {
  ctx.save();
  try {
    ctx.translate(0, waterY * (1 + depth));
    ctx.scale(1, -depth);
    paint();
  } finally { ctx.restore(); }
}

function paintWater(ctx, stage, waterY, hue, timeMs, worldX, quality, paintMirror, shoreline) {
  const { width, height } = stage;
  const depth = height - waterY;
  const surface = ctx.createLinearGradient(0, waterY, 0, height);
  surface.addColorStop(0, `hsl(${hue + 8} 49% 8% / .70)`);
  surface.addColorStop(1, `hsl(${hue + 8} 58% 4% / .52)`);
  ctx.save();
  try {
    ctx.beginPath(); ctx.moveTo(0, shoreline[0].y);
    for (const p of shoreline) ctx.lineTo(p.x, p.y);
    ctx.lineTo(width, height); ctx.lineTo(0, height); ctx.closePath(); ctx.clip();
    ctx.fillStyle = surface; ctx.fillRect(0, waterY, width, depth);
    paintMirror();
    const rows = quality >= 4 ? 7 : 11, columns = 24;
    const wave = (u, v) => waterY + depth * v * v
      + v * (3.8 * Math.sin(u * 19 + timeMs * .0016) + 2.2 * Math.sin(u * 35 - timeMs * .0012));
    ctx.beginPath();
    for (let row = 1; row <= rows; row++) {
      const v = row / rows;
      ctx.moveTo(0, wave(0, v));
      for (let i = 1; i <= columns; i++) ctx.lineTo(width * i / columns, wave(i / columns, v));
    }
    strokeTouringWire(ctx, hue, { width: .75, alpha: .26, light: 56, glow: .35 });
    // Advance a repeating world-space grid, with perspective making the
    // nearer ends travel faster. Extra columns wrap outside the viewport.
    const travel = worldX * .42 * columns / width;
    const phase = travel - Math.floor(travel);
    ctx.beginPath();
    for (let i = -3; i <= columns + 3; i++) {
      const u = (i - phase) / columns;
      const xAt = v => width * (.5 + (u - .5) * (.77 + .53 * v));
      ctx.moveTo(xAt(.22), wave(xAt(.22) / width, .22));
      for (let row = Math.ceil(rows * .22); row <= rows; row++) {
        const v = row / rows, x = xAt(v);
        ctx.lineTo(x, wave(x / width, v));
      }
    }
    strokeTouringWire(ctx, hue, { width: .58, alpha: .13, light: 51, glow: 0 });
  } finally { ctx.restore(); }
  return { drawn: true, waterY, mode: 'wireframe', extraCanvasBytes: 0 };
}

export function drawTouringScenery(ctx, stage, sim, worldX, output) {
  const manager = sim.biomes;
  const { width, height } = stage;
  const timeMs = sim.heardTimeMs ?? sim.timeMs ?? 0;
  const quality = sim.perf?.level ?? 0;
  const backdrop = manager.touringBackdrop;
  const palette = songprintDepthPalette(sim.touringPrint?.() ?? backdrop?.print);
  const { hue } = palette;
  manager.touringWireHue = hue;
  const camera = touringCameraAt(0, stage);
  const { waterlineY: waterY, originX } = camera;
  const valley = backdrop?.valley;
  const progress = sim.touringRoute?.progressAt(worldX) ?? (timeMs / manager.durationMs);
  const geometry = valley ? touringValleyGeometry(valley, stage, progress, originX)
    : proceduralHorizons(stage, waterY, worldX, sim.songSeed ?? 0);
  const { near, far, foothills, shoreline } = geometry;
  const envelope = manager._ridgeEnvelope?.();
  const kick = ridgeKickEnv(timeMs - (manager._danceKickMs ?? -Infinity) - DANCE_LAYERS.L2.delaySec * 1000)
    * (manager._danceKickAmp ?? 0) * (envelope?.kickMul ?? 1);
  const ridge = touringDancingRidgeWireframe(stage, { timeMs, worldX, kick, seed: sim.songSeed, quality,
    groove: envelope?.groove ?? manager._danceGroove, sustain: envelope?.sustain ?? manager._danceSustain,
    bands: manager._eqSmoothed });
  const bank = points => points.map((p, i) => ({ ...p, shoreY: shoreline[i].y }));
  const meshes = [
    { points: bank(far), colors: palette.far, alpha: .48, divisions: 38, rows: 4, glow: .46, top: .17 },
    { points: bank(near), colors: palette.near, alpha: .73, divisions: 39, rows: 4, glow: .78, top: .25 },
    { points: bank(foothills), colors: palette.foothills, alpha: .58, divisions: 38, rows: 2, glow: .70, top: .47 },
  ];
  const paintMeshes = (strength, reflected = false) => {
    for (const mesh of meshes) {
      const { crestHue, bodyHue, fillSaturation, fillLight } = mesh.colors;
      let fill = null;
      if (!reflected) {
        fill = ctx.createLinearGradient(0, height * mesh.top, 0, waterY);
        fill.addColorStop(0, `hsl(${crestHue} ${fillSaturation}% ${fillLight + 5}% / .81)`);
        fill.addColorStop(1, `hsl(${bodyHue} ${fillSaturation}% ${fillLight}% / .91)`);
      }
      paintTouringRidgeMesh(ctx, mesh.points, {
        ...mesh.colors, fill, glow: reflected ? 0 : mesh.glow,
        alpha: mesh.alpha * strength, divisions: mesh.divisions / (quality >= 4 || reflected ? 1.6 : 1),
        rows: reflected ? 2 : mesh.rows,
      });
    }
  };
  const paintDancingRidge = (strength, reflected = false) =>
    paintTouringRidgePleats(ctx, ridge, { ...palette.ridge, alpha: (.57 + .28 * kick) * strength, reflected });

  ctx.save();
  try {
    const horizon = waterY / height;
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, `hsl(${palette.far.bodyHue} 49% 4%)`);
    sky.addColorStop(.62 * horizon, `hsl(${palette.far.crestHue} 53% 8%)`);
    sky.addColorStop(horizon, `hsl(${palette.near.bodyHue} 58% 14%)`);
    sky.addColorStop(1, `hsl(${palette.foothills.bodyHue} 54% 3%)`);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, width, height);
    manager.touringStarDraw = paintStars(ctx, stage, manager.touringStars, hue, timeMs, quality);
    manager.touringMessageDraw = manager.touringSkyMessages?.draw(ctx, stage, { timeMs, hue, opacity: .62,
      melody: manager._eqSmoothed?.[4] ?? 0 });
    manager._touringSkyDraw = null;
    manager.drawDeepSky?.(ctx, manager.skyVoyage, stage, { hue, timeMs, layer: 'atlas' });
    paintCelestial(ctx, stage, hue, kick);
    paintMeshes(1);
    paintDancingRidge(1);
    manager.touringWaterDraw = paintWater(ctx, stage, waterY, palette.foothills.crestHue, timeMs, worldX, quality, () => {
      paintReflection(ctx, waterY, .66, () => paintMeshes(.33, true));
      // Compress the high canopy's reflection into the water exposed above the walking bank.
      paintReflection(ctx, waterY, .47, () => {
        paintDancingRidge(.33, true);
        paintCelestial(ctx, stage, hue, kick, .26);
      });
    }, shoreline);
    paintTouringEdgeFoliage(ctx, stage, output, { hue, seed: sim.songSeed, worldX, timeMs, quality });
    manager.drawDeepSky?.(ctx, manager.skyVoyage, stage, { hue, timeMs, layer: 'effects' });
  } finally { ctx.restore(); }

  manager.touringRangeDraw = valley ? { id: valley.id, timeMs, waterY, shoreline, viewport: stage,
    routePositionM: geometry.progress * valley.routeLengthM,
    startM: (geometry.start - valley.panStart01) * valley.routeLengthM / (valley.panEnd01 - valley.panStart01),
    endM: (geometry.end - valley.panStart01) * valley.routeLengthM / (valley.panEnd01 - valley.panStart01),
    reliefPx: geometry.reliefPx, growth01: 1, samples: near.length, farSamples: far.length,
    visibleFarSamples: geometry.visibleFarSamples, resolution: 'output' } : null;
  manager.touringDancingDraw = { drawn: true, samples: ridge.crest.length, timeMs, placement: 'sky',
    resolution: 'output', outputWidth: output.width, outputHeight: output.height, extraCanvasBytes: 0 };
}
