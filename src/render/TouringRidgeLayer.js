import { touringDancingRidgeGeometry, paintTouringDancingRidge } from '../world/TouringDancingRidge.js';
import { hexLerp } from '../utils/color.js';
import { snowpackGeometry } from '../world/TouringRangeBackdrop.js';

const freezePoints = points => Object.freeze(points.map(p => Object.freeze({ ...p })));
function at(points, u) {
  const pos = u * (points.length - 1), i = Math.floor(pos), f = pos - i;
  return points[i].y * (1 - f) + points[Math.min(i + 1, points.length - 1)].y * f;
}
function bandPath(ctx, upper, shore, offsetY = 0) {
  ctx.beginPath();
  upper.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y + offsetY); else ctx.lineTo(p.x, p.y + offsetY); });
  for (let i = shore.length - 1; i >= 0; i--) ctx.lineTo(shore[i].x, shore[i].y);
  ctx.closePath();
}

export function prepareTouringRidgeLayer(viewport, stage, geom, music, nativeScaleY) {
  if (!(nativeScaleY > 0) || !Number.isFinite(nativeScaleY)) return null;
  const pts = touringDancingRidgeGeometry(viewport, { ...music,
    sourceCrest: geom.pts, shorelineYAt: u => at(geom.shoreline, u) }).pts;
  const nativeCellY = 1 / nativeScaleY;
  // Use the measured crest's denser lattice for the cut. Interpolating only
  // the 161 musical nodes could cross a narrow geographic notch and replace
  // part of the outer pixel skyline with output-resolution underpaint.
  const window = geom.pts.map((p, i) => ({ x: p.x,
    y: Math.max(p.y + nativeCellY * 2, at(pts, i / (geom.pts.length - 1)) - nativeCellY * 2) }));
  // The cut also removes opaque far snow just above the ridge crest; keep
  // its line so the output pass repaints snow there, not a dark rock rim.
  const snow = geom.snowColor && geom.stations && geom.reliefPx > 0
    ? freezePoints(snowpackGeometry(geom)) : null;
  return Object.freeze({ viewport: Object.freeze({ ...viewport }), stage: Object.freeze({ ...stage }),
    snow, snowColor: geom.snowColor || null,
    pts: freezePoints(pts), land: freezePoints(geom.pts), shoreline: freezePoints(geom.shoreline),
    window: freezePoints(window), nativeCellY,
    baseFill: hexLerp(music.baseColor, music.airColor, .3),
    colors: Object.freeze({ baseColor: music.baseColor, airColor: music.airColor, night01: music.night01 ?? 0 }), timeMs: music.timeMs });
}

export function prepareTouringSkyRidgeLayer(viewport, stage, music) {
  const { pts } = touringDancingRidgeGeometry(viewport, { ...music, sky: true });
  return Object.freeze({ viewport: Object.freeze({ ...viewport }), stage: Object.freeze({ ...stage }),
    sky: true, pts: freezePoints(pts), timeMs: music.timeMs,
    colors: Object.freeze({ sky: true, baseColor: music.baseColor, airColor: music.airColor, night01: music.night01 ?? 0 }) });
}

// Called inside the native range's land clip, after the snowpack and before
// the foot shadow and opaque foothills. Those features keep their exact pixel raster.
export function cutTouringRidgeWindow(ctx, frame) {
  ctx.save();
  try {
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000000';
    bandPath(ctx, frame.window, frame.shoreline); ctx.fill();
  } finally { ctx.restore(); }
}

// Paint the retained geometry at destination resolution. The older range's
// ridge fills its cut under the near features. The valley's sky ridge has no cut.
export function drawTouringRidgeLayer(ctx, fit, frame) {
  if (!frame || ![fit?.x, fit?.y, fit?.width, fit?.height].every(Number.isFinite)
    || !(fit.width > 0 && fit.height > 0)) return false;
  const { viewport, stage } = frame;
  const sx = fit.width / stage.width, sy = fit.height / stage.height;
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath(); ctx.rect(fit.x, fit.y, fit.width, fit.height); ctx.clip();
    ctx.setTransform(sx, 0, 0, sy,
      fit.x - (viewport.width - stage.width) / 2 * sx,
      fit.y - (viewport.height - stage.height) / 2 * sy);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if (!frame.sky) {
      bandPath(ctx, frame.land, frame.shoreline); ctx.clip();
      // Match the underpaint one source pixel beyond the antialiased cut.
      bandPath(ctx, frame.window, frame.shoreline, -frame.nativeCellY);
      ctx.fillStyle = frame.baseFill; ctx.fill();
      if (frame.snow) {
        ctx.beginPath();
        frame.snow.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.top); else ctx.lineTo(p.x, p.top); });
        for (let i = frame.snow.length - 1; i >= 0; i--) ctx.lineTo(frame.snow[i].x, frame.snow[i].y);
        ctx.closePath(); ctx.fillStyle = frame.snowColor; ctx.fill();
      }
    }
    paintTouringDancingRidge(ctx, viewport, frame.pts, frame.colors);
  } finally { ctx.restore(); }
  return { drawn: true, resolution: 'output', samples: frame.pts.length, timeMs: frame.timeMs,
    outputWidth: fit.width, outputHeight: fit.height, extraCanvasBytes: 0,
    ...(frame.sky ? { placement: 'sky' } : {}) };
}
