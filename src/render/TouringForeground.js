import { drawTouringWaterReflection } from './TouringWaterReflection.js';
import { drawTouringSnowfall } from './TouringSnowfall.js';

// Pixel scenery and physical bodies deliberately have different resolutions.
// Paint directly into the final fit: no extra full-frame buffer or GPU scene.
export const TOURING_SUPPORT_FRAC = .84;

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
    paintStage(ctx, sim, w, h - offset, worldX);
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

function paintStage(ctx, sim, w, bottom, worldX) {
  const step = 48;
  const phase = ((worldX % step) + step) % step;
  const surface = x => groundAt(sim.trio, x, worldX);
  const left = -step - phase, right = w + step;
  const contour = touringStageContour(sim.trio, left, right, worldX);
  const trace = (depth = 0) => {
    for (let i = 0; i < contour.length; i++) {
      const p = contour[i], y = p.y + (bottom - p.y) * depth;
      if (i === 0) ctx.moveTo(p.x, y); else ctx.lineTo(p.x, y);
    }
  };
  ctx.beginPath(); trace();
  ctx.lineTo(right, bottom); ctx.lineTo(left, bottom); ctx.closePath();
  const body = ctx.createLinearGradient(0, bottom - 160, 0, bottom);
  body.addColorStop(0, 'rgba(6,18,30,.92)'); body.addColorStop(1, '#040a15');
  ctx.fillStyle = body; ctx.fill();
  ctx.save(); ctx.clip();
  const rows = (sim.perf?.level ?? 0) >= 4 ? [0, .22, .58, 1] : [0, .09, .23, .46, .72, 1];
  ctx.beginPath();
  for (const depth of rows) trace(depth);
  for (let x = left; x <= right; x += step) {
    ctx.moveTo(x, surface(x)); ctx.lineTo(x, bottom);
  }
  ctx.strokeStyle = 'rgba(95,182,209,.24)'; ctx.lineWidth = .7; ctx.stroke();
  ctx.restore();
  // A crisp load-bearing edge, rather than a blurred shore.
  ctx.beginPath(); trace();
  ctx.strokeStyle = 'rgba(150,231,242,.7)'; ctx.lineWidth = 1.15; ctx.stroke();
}
