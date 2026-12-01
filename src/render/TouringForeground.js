import { drawTouringWaterReflection } from './TouringWaterReflection.js';
import { drawTouringSnowfall } from './TouringSnowfall.js';
import {
  paintValleyBankDetail, paintValleyCreek, paintValleyRock, paintValleyTrees, paintValleyVessel, valleyCreekFlare,
} from './TouringValleyForeground.js';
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
    const bottom = h - offset;
    if (!paintValleyBank(ctx, sim, w, bottom, worldX, snow.timeMs)) paintTrail(ctx, sim, w, bottom, worldX);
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

function paintValleyBank(ctx, sim, w, bottom, worldX, timeMs) {
  if (!sim.trio.ground?.valleyFeatures) return false;
  const margin = 96;
  const toWorld = worldX - sim.trio.originX;
  const features = sim.trio.ground.valleyFeatures(toWorld - margin, toWorld + w + margin);
  if (!features) return false;
  const { creeks, ridges } = features;
  const vessel = sim.trio.valleyCrossing?.(worldX, timeMs);
  const toScreen = x => x - toWorld;
  const surface = x => groundAt(sim.trio, x, worldX);
  const bankColor = (day, dark) => trailColors.get(day, dark, sim.biomes?._night01 ?? 0);
  const quality = sim.perf?.level ?? 0;
  const left = -margin, right = w + margin;
  const mouths = creeks.map(creek => {
    const start = toScreen(creek.start), end = toScreen(creek.end);
    return { start, end, flare: valleyCreekFlare(end - start) };
  });
  for (const { start, end, flare } of mouths) {
    paintValleyCreek(ctx, {
      start, end, bottom, startY: surface(start), endY: surface(end), flare, timeMs, quality, color: bankColor,
    });
  }
  // The bank can occlude the hull and its wake when a vessel pulls up to it.
  if (vessel) paintValleyVessel(ctx, vessel, bankColor);
  let dryFrom = left, leftFlare = 0;
  for (const { start, end, flare } of mouths) {
    if (start > dryFrom) {
      paintTrail(ctx, sim, w, bottom, worldX, { left: dryFrom, right: start, leftFlare, rightFlare: flare });
    }
    dryFrom = end;
    leftFlare = flare;
  }
  if (dryFrom < right) {
    paintTrail(ctx, sim, w, bottom, worldX, { left: dryFrom, right, leftFlare, rightFlare: 0 });
  }
  for (const ridge of ridges) {
    paintValleyTrees(ctx, ridge, { w, surface, toScreen, quality, color: bankColor });
    for (const rock of ridge.obstacles ?? []) {
      const x = toScreen(rock.x), radius = rock.width / 2;
      if (x + radius < 0 || x - radius > w) continue;
      paintValleyRock(ctx, touringStageContour(sim.trio, x - radius, x + radius, worldX), rock.height, bankColor);
    }
  }
  return true;
}

function paintTrail(ctx, sim, w, bottom, worldX, bank = null) {
  const step = 48;
  const phase = ((worldX % step) + step) % step;
  const surface = x => groundAt(sim.trio, x, worldX);
  const meshStart = -step - phase;
  const left = bank?.left ?? meshStart, right = bank?.right ?? w + step;
  const contour = touringStageContour(sim.trio, left, right, worldX);
  const depthY = (y, depth) => y + (bottom - y) * depth;
  const depthX = (x, depth) => x + (x === left ? bank?.leftFlare ?? 0 : x === right ? -(bank?.rightFlare ?? 0) : 0) * depth;
  const night = sim.biomes?._night01 ?? 0;
  const color = (day, dark) => trailColors.get(day, dark, night);
  const detailed = (sim.perf?.level ?? 0) < 4;
  const trace = (depth = 0) => {
    for (let i = 0; i < contour.length; i++) {
      const p = contour[i], x = depthX(p.x, depth), y = depthY(p.y, depth);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
  };
  const fillBand = (from, to, style) => {
    ctx.beginPath();
    trace(from);
    for (let i = contour.length - 1; i >= 0; i--) {
      const p = contour[i];
      ctx.lineTo(depthX(p.x, to), depthY(p.y, to));
    }
    ctx.closePath();
    ctx.fillStyle = style;
    ctx.fill();
  };

  // The far edge of the tread is the physical support on which the cast is
  // projected. The tread and cut rock face both extend toward the viewer.
  ctx.beginPath(); trace();
  ctx.lineTo(depthX(right, 1), bottom); ctx.lineTo(depthX(left, 1), bottom); ctx.closePath();
  const body = ctx.createLinearGradient(0, bottom - 160, 0, bottom);
  body.addColorStop(0, bank ? color('#43554a', '#293c42') : color('#34474e', '#27394a'));
  body.addColorStop(1, bank ? color('#1c2830', '#101923') : color('#111c27', '#0c1521'));
  ctx.fillStyle = body; ctx.fill();
  ctx.save();
  try {
    ctx.clip();
    fillBand(0, TREAD_DEPTH, bank ? color('#7b8465', '#44574b') : color('#6c776e', '#435660'));
    fillBand(TREAD_DEPTH, BEVEL_DEPTH, bank ? color('#4c594d', '#2d403f') : color('#3c4d4d', '#293c46'));

    // The lower wirework and the slate joints share the travelling grid.
    // Indexing joints in world space keeps the stagger stable at a phase wrap.
    ctx.beginPath();
    for (const depth of detailed ? [BEVEL_DEPTH, .64, .84] : [BEVEL_DEPTH, .72]) trace(depth);
    const meshIndex = Math.max(0, Math.ceil((left - meshStart) / step));
    const firstCol = meshStart + meshIndex * step;
    for (let x = firstCol; x <= right; x += step) {
      ctx.moveTo(x, depthY(surface(x), BEVEL_DEPTH)); ctx.lineTo(x, bottom);
    }
    ctx.strokeStyle = 'rgba(117,192,207,.14)'; ctx.lineWidth = .75; ctx.stroke();

    const stride = detailed ? 2 : 4;
    let tile = Math.floor(worldX / step) - 1 + meshIndex;
    ctx.beginPath(); trace(TREAD_DEPTH);
    for (let x = firstCol; x <= right; x += step, tile++) {
      if (tile % stride !== 0) continue;
      const toeX = x + 12;
      ctx.moveTo(x, depthY(surface(x), .035));
      ctx.lineTo(toeX, depthY(surface(toeX), TREAD_DEPTH));
    }
    ctx.strokeStyle = 'rgba(205,222,194,.25)'; ctx.lineWidth = 1; ctx.stroke();
  } finally { ctx.restore(); }

  // Keep the fine contact line on the dry bank and exposed bank faces.
  ctx.beginPath(); trace();
  if (bank?.leftFlare) {
    ctx.moveTo(left, contour[0].y); ctx.lineTo(depthX(left, 1), bottom);
  }
  if (bank?.rightFlare) {
    ctx.moveTo(right, contour.at(-1).y); ctx.lineTo(depthX(right, 1), bottom);
  }
  ctx.strokeStyle = 'rgba(150,231,242,.7)'; ctx.lineWidth = 1.15; ctx.stroke();
  if (bank) paintValleyBankDetail(ctx, { left, right, worldOffset: worldX - sim.trio.originX, surface, color, detailed });
}
