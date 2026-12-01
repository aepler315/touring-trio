import { hexLerp } from '../utils/color.js';
import { clamp01 } from '../utils/math.js';

const angleDomains = new WeakMap();

function angleDomain(valley) {
  if (!angleDomains.has(valley)) {
    let lo = Infinity, hi = -Infinity;
    for (const skyline of [valley.nearSkyline, valley.farSkyline]) {
      for (const angle of skyline) { lo = Math.min(lo, angle); hi = Math.max(hi, angle); }
    }
    angleDomains.set(valley, { lo, span: Math.max(1, hi - lo) });
  }
  return angleDomains.get(valley);
}

function sampleAngle(skyline, fraction) {
  const station = clamp01(fraction) * (skyline.length - 1);
  const i = Math.floor(station), f = station - i;
  return skyline[i] * (1 - f) + skyline[Math.min(i + 1, skyline.length - 1)] * f;
}

export function touringValleyGeometry(valley, { width, height }, routeProgress, anchorX = width / 2) {
  const progress = Number.isFinite(routeProgress) ? clamp01(routeProgress) : 0;
  const first = valley.panStart01, last = valley.panEnd01;
  // Register the surveyed station at the fixed cast origin, with enough
  // panorama context to fill both edges at the start and finish.
  const anchor = clamp01(anchorX / width);
  const window = Math.min(.202 * (width / height) / (1280 / 720), first / anchor, (1 - last) / (1 - anchor));
  const center = first + (last - first) * progress;
  const mid = (first + last) / 2;
  // The far range divides the route translation; the foothills magnify it
  // through a tighter lens, so both stay within the baked panorama.
  const farCenter = mid + (center - mid) * .36;
  const start = center - anchor * window, end = start + window;
  const { lo, span } = angleDomain(valley);
  // Enlarge the surveyed relief above the fixed shore. The taller shoulders
  // bring the walls around the stage without changing the bearing sampled at x.
  const waterY = height * .56, reliefPx = height * .338;
  const count = Math.min(384, Math.max(48, Math.ceil(width / 4)));
  const far = [], near = [], foothills = [], shoreline = [];
  let visibleFarSamples = 0;
  for (let i = 0; i <= count; i++) {
    const u = i / count, x = u * width;
    const delta = (u - anchor) * window;
    const station = center + delta;
    const footStation = center + delta * .56;
    const nearAngle = (sampleAngle(valley.nearSkyline, station) - lo) / span;
    const farAngle = (sampleAngle(valley.farSkyline, farCenter + delta) - lo) / span;
    const footAngle = (sampleAngle(valley.nearSkyline, footStation) - lo) / span;
    const footFolds = .008 * Math.sin(footStation * 104) + .004 * Math.sin(footStation * 219 + 1.2);
    const shoulder = (2 * u - 1) ** 2;
    const nearY = height * (.466 - .056 * shoulder) - nearAngle * reliefPx;
    const farY = height * (.327 - .042 * shoulder) - farAngle * reliefPx * .63;
    const shoreY = height * (.575 + nearAngle * .006 + .003 * Math.sin(station * 46));
    near.push({ x, y: nearY });
    far.push({ x, y: farY });
    shoreline.push({ x, y: shoreY });
    foothills.push({ x, y: shoreY - height * (.028 + footAngle * .086 + footFolds) });
    if (farY < nearY) visibleFarSamples++;
  }
  return { near, far, foothills, shoreline, start, end, center, progress, waterY, reliefPx, visibleFarSamples };
}

function trace(ctx, points) {
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
}

function paintLand(ctx, crest, shoreline, style) {
  ctx.beginPath(); trace(ctx, crest);
  for (let i = shoreline.length - 1; i >= 0; i--) ctx.lineTo(shoreline[i].x, shoreline[i].y);
  ctx.closePath(); ctx.fillStyle = style; ctx.fill();
}

export function drawTouringValley(ctx, viewport, backdrop, {
  timeMs, progress, anchorX, baseColor = '#587579', airColor = '#b2cbd9', night01 = 0,
}) {
  const { valley } = backdrop;
  const geom = touringValleyGeometry(valley, viewport, progress, anchorX);
  const { near, far, foothills, shoreline, start, end, waterY, reliefPx } = geom;
  const night = Number.isFinite(night01) ? clamp01(night01) : 0;
  const farTint = hexLerp(hexLerp('#aab4cd', '#495772', night), airColor, .38);
  const nearTint = hexLerp(hexLerp('#4f706b', '#2d4453', night), baseColor, .36);
  const footTint = hexLerp(nearTint, '#142e30', .62);
  ctx.save();
  try {
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = .74;
    paintLand(ctx, far, shoreline, farTint);
    ctx.globalAlpha = 1;
    const shade = ctx.createLinearGradient(0, viewport.height * .33, 0, waterY);
    shade.addColorStop(0, hexLerp(nearTint, airColor, .28));
    shade.addColorStop(.7, nearTint);
    shade.addColorStop(1, hexLerp(nearTint, footTint, .68));
    paintLand(ctx, near, shoreline, shade);
    paintLand(ctx, foothills, shoreline, footTint);
    ctx.globalAlpha = .3;
    ctx.strokeStyle = hexLerp(nearTint, airColor, .58); ctx.lineWidth = 1;
    ctx.beginPath(); trace(ctx, shoreline); ctx.stroke();
  } finally { ctx.restore(); }
  const sourceM = fraction => (fraction - valley.panStart01)
    * valley.routeLengthM / (valley.panEnd01 - valley.panStart01);
  return { id: valley.id, timeMs, routePositionM: geom.progress * valley.routeLengthM,
    startM: sourceM(start), endM: sourceM(end), reliefPx, growth01: 1,
    samples: near.length, farSamples: far.length, visibleFarSamples: geom.visibleFarSamples, shoreline,
    viewport: { width: viewport.width, height: viewport.height }, waterY };
}
