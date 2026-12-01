import { drawTouringWaterReflection } from './TouringWaterReflection.js';
import { drawTouringSnowfall } from './TouringSnowfall.js';
import { LerpCache } from '../utils/color.js';

// Pixel scenery and physical bodies deliberately have different resolutions.
// Paint directly into the final fit: no extra full-frame buffer or GPU scene.
export const TOURING_SUPPORT_FRAC = .84;
const TREAD_DEPTH = .23, BEVEL_DEPTH = .42;
const trailColors = new LerpCache(24);

export function drawTouringForeground(ctx, fit, sim, cast, particleMul = 1, presentation = null) {
  if (!sim?.touringTrio || !sim.trio) return false;
  const w = sim.stageW || 1280, h = sim.stageH || 720;
  const sx = fit.width / w, sy = fit.height / h;
  const baseGroundY = sim.groundField?.baseGroundY ?? sim.trio.ground?.baseGroundY ?? sim.stageAnchor.groundY;
  const offset = h * TOURING_SUPPORT_FRAC - baseGroundY;
  const worldX = Number.isFinite(presentation?.worldX) ? presentation.worldX
    : sim.trio.worldX ?? sim.lerpState?.(1).worldX ?? 0;
  if (sim.biomes) {
    const range = sim.biomes.touringRangeDraw;
    const sky = sim.biomes.rangeSkyLayer;
    sim.biomes.touringWaterDraw = drawTouringWaterReflection(ctx, fit, {
      timeMs: sim.heardTimeMs, quality: sim.perf?.level ?? 0,
      stage: { width: w, height: h },
      viewport: range?.viewport || (sky ? { width: sky.width, height: sky.height } : { width: w, height: h }),
      waterY: range?.waterY, shoreline: range?.shoreline,
    });
  }
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath(); ctx.rect(fit.x, fit.y, fit.width, fit.height); ctx.clip();
    ctx.setTransform(sx, 0, 0, sy, fit.x, fit.y);
    // Snowfall: pure heard-time layers in stage space. The far layer falls
    // after the reflection (never mirrored), the near layer over the cast.
    const snow = { timeMs: sim.heardTimeMs ?? sim.timeMs ?? 0, worldX, seed: sim.songSeed ?? 0,
      quality: sim.perf?.level ?? 0, particleMul, night01: sim.biomes?._night01 ?? 0 };
    const farSnow = drawTouringSnowfall(ctx, { width: w, height: h }, 'far', snow);
    // The cast's ink outlines provide separation. Do not darken the entire
    // alpine sky and lake to make self-lit foreground instruments readable.
    ctx.setTransform(sx, 0, 0, sy, fit.x, fit.y + offset * sy);
    paintTrail(ctx, sim, w, h - offset, worldX);
    cast.draw(ctx, sim, particleMul, { worldX });
    // Still under the cast transform (callers read it back); undo its offset.
    const nearSnow = drawTouringSnowfall(ctx, { width: w, height: h }, 'near', { ...snow, offsetY: -offset });
    if (sim.biomes) sim.biomes.touringSnowDraw = { far: farSnow.flakes, near: nearSnow.flakes };
    return true;
  } finally { ctx.restore(); }
}

function groundAt(trio, screenX, worldX) {
  if (trio.ground?.heightAt) return trio.ground.heightAt(worldX + screenX - trio.originX);
  return trio.groundAt(screenX + worldX - (trio.worldX ?? worldX));
}

export function touringStageContour(trio, left, right, worldX = trio.worldX ?? 0) {
  // The physical Touring curve supplies its own exact linear knots. Using
  // this frame's travel coordinate keeps its silhouette and the mesh aligned
  // between simulation ticks, including captures at another output size.
  if (trio.ground?.supportPoints) {
    return trio.ground.supportPoints(left + worldX - trio.originX, right + worldX - trio.originX)
      .map(p => ({ x: p.x - worldX + trio.originX, y: p.y }));
  }
  const points = [{ x: left, y: groundAt(trio, left, worldX) }];
  // GroundField is piecewise constant. Retain both sides of each real
  // boundary: a sloped render-only approximation would invent a new floor.
  for (const slice of trio.ground?.slices || []) {
    const x = slice.worldXStart - worldX + trio.originX;
    if (x <= left || x >= right) continue;
    const y = Number.isFinite(slice.offset) && Number.isFinite(trio.ground.baseGroundY)
      ? trio.ground.baseGroundY + slice.offset : groundAt(trio, x + 1e-7, worldX);
    points.push({ x, y: points.at(-1).y }, { x, y });
  }
  points.push({ x: right, y: groundAt(trio, right, worldX) });
  return points;
}

function paintTrail(ctx, sim, w, bottom, worldX) {
  const step = 48;
  const phase = ((worldX % step) + step) % step;
  const surface = x => groundAt(sim.trio, x, worldX);
  const left = -step - phase, right = w + step;
  const contour = touringStageContour(sim.trio, left, right, worldX);
  const depthY = (y, depth) => y + (bottom - y) * depth;
  const night = sim.biomes?._night01 ?? 0;
  const color = (day, dark) => trailColors.get(day, dark, night);
  const detailed = (sim.perf?.level ?? 0) < 4;
  const trace = (depth = 0) => {
    for (let i = 0; i < contour.length; i++) {
      const p = contour[i], y = depthY(p.y, depth);
      if (i === 0) ctx.moveTo(p.x, y); else ctx.lineTo(p.x, y);
    }
  };
  const fillBand = (from, to, style) => {
    ctx.beginPath();
    trace(from);
    for (let i = contour.length - 1; i >= 0; i--) {
      const p = contour[i];
      ctx.lineTo(p.x, depthY(p.y, to));
    }
    ctx.closePath();
    ctx.fillStyle = style;
    ctx.fill();
  };

  // The far edge of the tread is the physical support on which the cast is
  // projected. The tread and cut rock face both extend toward the viewer.
  ctx.beginPath(); trace();
  ctx.lineTo(right, bottom); ctx.lineTo(left, bottom); ctx.closePath();
  const body = ctx.createLinearGradient(0, bottom - 160, 0, bottom);
  body.addColorStop(0, color('#34474e', '#27394a'));
  body.addColorStop(1, color('#111c27', '#0c1521'));
  ctx.fillStyle = body; ctx.fill();
  ctx.save();
  try {
    ctx.clip();
    fillBand(0, TREAD_DEPTH, color('#6c776e', '#435660'));
    fillBand(TREAD_DEPTH, BEVEL_DEPTH, color('#3c4d4d', '#293c46'));

    // The lower wirework and the slate joints share the travelling grid.
    // Indexing joints in world space keeps the stagger stable at a phase wrap.
    ctx.beginPath();
    for (const depth of detailed ? [BEVEL_DEPTH, .64, .84] : [BEVEL_DEPTH, .72]) trace(depth);
    for (let x = left; x <= right; x += step) {
      ctx.moveTo(x, depthY(surface(x), BEVEL_DEPTH)); ctx.lineTo(x, bottom);
    }
    ctx.strokeStyle = 'rgba(117,192,207,.14)'; ctx.lineWidth = .75; ctx.stroke();

    const stride = detailed ? 2 : 4;
    let tile = Math.floor(worldX / step) - 1;
    ctx.beginPath(); trace(TREAD_DEPTH);
    for (let x = left; x <= right; x += step, tile++) {
      if (tile % stride !== 0) continue;
      const toeX = x + 12;
      ctx.moveTo(x, depthY(surface(x), .035));
      ctx.lineTo(toeX, depthY(surface(toeX), TREAD_DEPTH));
    }
    ctx.strokeStyle = 'rgba(205,222,194,.25)'; ctx.lineWidth = 1; ctx.stroke();
  } finally { ctx.restore(); }

  // Keep the same fine contact line over the slate and water.
  ctx.beginPath(); trace();
  ctx.strokeStyle = 'rgba(150,231,242,.7)'; ctx.lineWidth = 1.15; ctx.stroke();
}
