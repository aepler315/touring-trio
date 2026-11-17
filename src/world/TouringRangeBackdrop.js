import { hexLerp } from '../utils/color.js';
import { TOURING_RANGES, selectTouringRange, touringRangeRoute } from './TouringRangeCatalog.js';

// Keep only two decoded geographic profiles, not one object/buffer per song.
// An adopted timeline owns its selected profile and route for replay/export.
const profileCache = new Map();

export function createTouringRange(raw, descriptor = TOURING_RANGES[0]) {
  const scan = raw?.layers?.L2;
  if (raw?.version !== 1 || !scan || !(scan.spacingM > 0) || !Number.isFinite(scan.spacingM)
    || !scan.angles || scan.angles.length < 2 || scan.angles.length > 16384
    || !Number.isFinite(scan.angleMin) || !Number.isFinite(scan.angleMax) || scan.angleMax <= scan.angleMin
    || !raw.meta?.source || !/^[a-f0-9]{64}$/.test(raw.meta.sourceChecksum || '')) throw Error('Invalid touring skyline');
  const span = scan.angleMax - scan.angleMin;
  const units = Float32Array.from(scan.angles, angle => {
    if (!Number.isFinite(angle)) throw Error('Invalid touring skyline sample');
    return Math.max(0, Math.min(1, (angle - scan.angleMin) / span));
  });
  const { id, name, region } = descriptor;
  return Object.freeze({ id, name, region, units,
    lengthM: (units.length - 1) * scan.spacingM, spacingM: scan.spacingM,
    source: raw.meta.source, sourceChecksum: raw.meta.sourceChecksum,
    divides: sourceDivides(units),
    caption: Object.freeze({ rows: [{ label: 'Pixel backdrop', name, region }],
      stats: 'Scanned skyline · amplified relief and artistic parallax · horizontal pan',
      credit: 'Elevation source: Mapzen / AWS Terrain Tiles (Terrarium)' }),
  });
}

async function loadProfile(descriptor, load) {
  if (!load && profileCache.has(descriptor.id)) {
    const range = profileCache.get(descriptor.id);
    profileCache.delete(descriptor.id); profileCache.set(descriptor.id, range);
    return range;
  }
  try {
    const raw = (await (load ? load(descriptor) : descriptor.load())).default;
    if (raw?.meta?.sourceChecksum !== descriptor.sourceChecksum || raw?.meta?.source !== descriptor.source) return null;
    const range = createTouringRange(raw, descriptor);
    if (range.units.length !== descriptor.stations || range.spacingM !== 30) return null;
    if (!load) {
      profileCache.delete(descriptor.id); profileCache.set(descriptor.id, range);
      while (profileCache.size > 2) profileCache.delete(profileCache.keys().next().value);
    }
    return range;
  } catch { return null; }
}

// The original unseeded Teton route remains available for engineering captures.
export function loadTouringRange(load = null) {
  return loadProfile(TOURING_RANGES[0], load);
}

export async function loadTouringRangeForSeed(seed, load = null) {
  const range = await loadProfile(selectTouringRange(seed), load);
  return range ? Object.freeze({ ...range, route: touringRangeRoute(seed) }) : null;
}

export function rangePanAt(range, timeMs, durationMs) {
  const progress = Number.isFinite(timeMs) && durationMs > 0 ? Math.max(0, Math.min(1, timeMs / durationMs)) : 0;
  const route = range.route;
  const last = range.units.length - 1, span = last * (route?.spanFrac ?? .38);
  const travel = route ? route.fromFrac + (route.toFrac - route.fromFrac) * progress : progress;
  const start = (last - span) * travel;
  return { start, end: start + span, span, progress };
}

function sample(range, station) {
  const p = Math.max(0, Math.min(range.units.length - 1, station));
  const i = Math.floor(p), f = p - i;
  return range.units[i] * (1 - f) + range.units[Math.min(i + 1, range.units.length - 1)] * f;
}

// Locate divides once on the measured skyline. Interior depth is artwork:
// these anchors preserve the identity/pan of real peaks without claiming a DEM.
function sourceDivides(units) {
  const divides = [];
  for (let cell = 0; cell < units.length - 1; cell += 72) {
    let station = cell;
    for (let i = cell + 1; i < Math.min(units.length, cell + 72); i++) {
      if (units[i] > units[station]) station = i;
    }
    const last = divides.at(-1);
    if (last != null && station - last < 30) {
      if (units[station] > units[last]) divides[divides.length - 1] = station;
    } else divides.push(station);
  }
  return Object.freeze(divides);
}

// Source-space inlets and headlands: independent of viewport, frame order and
// pan. The .56 water axis stays fixed; only the land's edge advances into it.
function shoreFraction(station) {
  return .578 + .016 * Math.sin(station * .027 + .6)
    + .009 * Math.sin(station * .069 + 1.8) + .004 * Math.sin(station * .143);
}

export function rangeGeometry(range, timeMs, durationMs, { width, height }) {
  const pan = rangePanAt(range, timeMs, durationMs);
  const count = Math.min(512, Math.max(48, Math.ceil(width / 4)));
  // Build the range about one fixed water plane, never by moving the camera
  // or fitting each newly visible peak. This is artistic vertical amplification
  // of the retained scan; heard time reconstructs the same relief on a seek.
  const rise = Math.min(1, pan.progress / .42);
  const growth01 = rise * rise * (3 - 2 * rise);
  const bottomY = height * .56, reliefPx = height * (.235 + .225 * growth01);
  const yAt = station => bottomY - height * .035 - sample(range, station) * reliefPx;
  const shoreAt = station => height * Math.max(.562, shoreFraction(station));
  const travel = pan.start - rangePanAt(range, 0, durationMs).start;
  const center = pan.start + pan.span / 2;
  // A far summit remains on the measured pan. Its shoulders advance toward us:
  // near feet travel ~30% faster, and broaden modestly with depth. Inverse
  // sampling covers both edges without tiled strips or a wrapped source scan.
  const xAt = (station, depth = 0) => width / 2
    + (station - center - travel * .18 * depth) / pan.span * width * (1 + .1 * depth);
  const stationAt = (x, depth) => center + travel * .18 * depth
    + (x / width - .5) * pan.span / (1 + .1 * depth);
  const foldsAt = station => .5 + .3 * Math.sin(station * .045 + .9) + .2 * Math.sin(station * .11);
  const pts = [], shoreline = [], foothills = [[], []];
  for (let i = 0; i <= count; i++) {
    const x = i * width / count, station = pan.start + i * pan.span / count;
    const shore = shoreAt(stationAt(x, 1));
    pts.push({ x, y: yAt(station) });
    shoreline.push({ x, y: shore });
    foothills[0].push({ x, y: Math.max(yAt(station) + height * .025,
      shore - height * (.06 + foldsAt(stationAt(x, .4)) * .035)) });
    foothills[1].push({ x, y: shore - height * (.014 + foldsAt(stationAt(x, .8)) * .026) });
  }
  const spurs = [];
  const visibleStart = Math.min(pan.start, stationAt(0, 1)) - 110;
  const visibleEnd = Math.max(pan.end, stationAt(width, 1)) + 110;
  for (const station of range.divides) {
    if (station < visibleStart || station > visibleEnd) continue;
    const seed = station * .173, side = Math.sin(seed) < 0 ? -1 : 1;
    const end = station + side * (36 + 48 * (.5 + .5 * Math.sin(seed * 3)));
    const top = yAt(station), foot = shoreAt(end) - height * .003;
    const points = [];
    const spurStation = q => station + (end - station) * q + Math.sin(q * 7 + seed) * 34 * q * (1 - q);
    for (let i = 0; i <= 10; i++) {
      const q = i / 10;
      points.push({ x: xAt(spurStation(q), q), y: top + (foot - top) * Math.pow(q, .8),
        width: (6 + 22 * q) / pan.span * width * (1 + .1 * q) });
    }
    const branches = [];
    for (const index of [3, 5, 7]) {
      const root = points[index], q = index / 10;
      const direction = index === 5 ? -side : side;
      const reach = 25 + 26 * q;
      const tipY = root.y + (foot - root.y) * .66;
      const branch = [];
      for (let i = 0; i <= 6; i++) {
        const u = i / 6;
        const depth = q + (1 - q) * u * .66;
        branch.push({ x: xAt(spurStation(q) + direction * reach * u, depth),
          y: root.y + (tipY - root.y) * Math.pow(u, .78),
          width: (3 + 13 * u) / pan.span * width * (1 + .1 * depth) });
      }
      branches.push(branch);
    }
    spurs.push({ station, points, branches });
  }
  return { pts, bottomY, reliefPx, growth01, pan, yAt, shoreline, foothills, spurs };
}

function trace(ctx, points) {
  for (const [i, p] of points.entries()) {
    if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
  }
}

function landPath(ctx, crest, shore) {
  ctx.beginPath(); trace(ctx, crest);
  for (let i = shore.length - 1; i >= 0; i--) ctx.lineTo(shore[i].x, shore[i].y);
  ctx.closePath();
}

// A winding divide with broad lit shoulders and a narrow shaded drainage.
// Several linked points per branch avoid the old summit-to-flat-floor wedges.
function paintSpur(ctx, points, light, dark, alpha) {
  ctx.beginPath(); trace(ctx, points);
  for (let i = points.length - 1; i >= 0; i--) {
    const p = points[i]; ctx.lineTo(p.x - p.width, p.y);
  }
  ctx.closePath(); ctx.fillStyle = light; ctx.globalAlpha = alpha; ctx.fill();
  ctx.beginPath(); trace(ctx, points);
  for (let i = points.length - 1; i >= 0; i--) {
    const p = points[i]; ctx.lineTo(p.x + p.width * 1.3, p.y);
  }
  ctx.closePath(); ctx.fillStyle = dark; ctx.globalAlpha = alpha * .8; ctx.fill();
}

export function drawTouringRange(ctx, viewport, range, {
  timeMs, durationMs, airColor = '#bdccd3', baseColor = '#747d7c', quality = 0,
  night01 = 0, lightX = .75, drawDancingRidge = null,
}) {
  const geom = rangeGeometry(range, timeMs, durationMs, viewport);
  const { pts, bottomY, pan, yAt, shoreline, foothills, spurs } = geom;
  const night = Number.isFinite(night01) ? Math.max(0, Math.min(1, night01)) : 0;
  const base = hexLerp(baseColor, airColor, .10);
  const lit = hexLerp('#b3b3a5', '#718ba1', night * .70);
  const shade = hexLerp('#394f61', '#20394f', night * .7);
  const snow = hexLerp('#eef0e7', '#9ebbd5', night * .7);
  const snowShade = hexLerp('#93adc9', '#58799c', night * .7);
  const keyX = Number.isFinite(lightX) ? Math.max(0, Math.min(1, lightX)) : .75;
  const stride = quality >= 4 ? 72 : 12;
  const xAt = station => (station - pan.start) / pan.span * viewport.width;
  ctx.save();
  try {
    ctx.globalCompositeOperation = 'source-over';
    landPath(ctx, pts, shoreline);
    ctx.fillStyle = base; ctx.fill();
    ctx.save(); ctx.clip();
    // Source-space facets and snow gullies move with the measured crest.
    // Material artwork is not a claim of measured slope/aspect or snow cover.
    for (let station = Math.floor(pan.start / stride) * stride; station <= pan.end; station += stride) {
      // Quality shedding skips source-space facets; it must not stretch a
      // snow patch across unrelated summits or invent broad horizontal ledges.
      const next = station + 12;
      const x = xAt(station), nx = xAt(next), y = yAt(station), ny = yAt(next);
      const center = (x + nx) / 2;
      const facing = Math.max(0, Math.min(1, .5 + (ny - y) / Math.max(1, nx - x) * (2 * keyX - 1)));
      const downhill = Math.sign(ny - y) || 1;
      const run = (nx - x) * 1.4 + (bottomY - (y + ny) / 2) * .42;
      const footX = center + downhill * run;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(nx, ny);
      ctx.lineTo(footX + (nx - x) * .65, bottomY);
      ctx.lineTo(footX - (nx - x) * .65, bottomY); ctx.closePath();
      ctx.fillStyle = hexLerp(shade, lit, facing); ctx.fill();
      // Broken, altitude-limited snow rather than a translucent white wash.
      const snowFloor = bottomY - geom.reliefPx * .36;
      if (Math.min(y, ny) < snowFloor) {
        const edgeY = Math.min(snowFloor, Math.max(y, ny) + geom.reliefPx * .23);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(nx, ny);
        const snowRun = downhill * run * .25;
        ctx.lineTo(nx + snowRun - (nx - x) * .18, Math.max(ny, edgeY - geom.reliefPx * .10));
        ctx.lineTo(center + snowRun, Math.max((y + ny) / 2, edgeY));
        ctx.lineTo(x + snowRun + (nx - x) * .20, Math.max(y, edgeY - geom.reliefPx * .15));
        ctx.closePath(); ctx.fillStyle = hexLerp(snowShade, snow, facing); ctx.fill();
      }
    }
    // The musical ridge lives behind the nearer spurs, as in the original
    // L2/L3 stack. Its body must not blanket their branching relief.
    drawDancingRidge?.(ctx, geom);
    for (const spur of spurs) {
      for (const branch of spur.branches) paintSpur(ctx, branch, lit, shade, .42);
      paintSpur(ctx, spur.points, lit, shade, .42);
    }
    ctx.globalAlpha = 1;
    const shadow = ctx.createLinearGradient(0, bottomY - geom.reliefPx, 0, bottomY);
    shadow.addColorStop(0, 'rgba(30,54,42,0)');
    shadow.addColorStop(1, `rgba(24,49,40,${.52 - .12 * night})`);
    ctx.fillStyle = shadow; ctx.fillRect(0, bottomY - geom.reliefPx - viewport.height * .04, viewport.width, geom.reliefPx * 1.5);
    ctx.restore();
    // Successive low shoulders conceal the foot of the range. Their coves
    // keep open water between headlands rather than a ruler-straight baseline.
    for (let i = quality >= 4 ? 1 : 0; i < foothills.length; i++) {
      landPath(ctx, foothills[i], shoreline);
      ctx.fillStyle = hexLerp(base, '#102b32', .32 + i * .16); ctx.fill();
    }
    ctx.globalAlpha = .28; ctx.strokeStyle = hexLerp(base, airColor, .7); ctx.lineWidth = 1;
    ctx.beginPath(); trace(ctx, shoreline); ctx.stroke();
  } finally { ctx.restore(); }
  return { id: range.id, timeMs, startM: pan.start * range.spacingM,
    endM: pan.end * range.spacingM, reliefPx: geom.reliefPx, growth01: geom.growth01, samples: pts.length,
    shoreline, viewport: { width: viewport.width, height: viewport.height },
    waterY: bottomY, spurs: spurs.length, branches: spurs.length * 3 };
}
