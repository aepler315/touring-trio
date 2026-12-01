import { hexLerp, oklabShiftHex } from '../utils/color.js';
import {
  TOURING_RANGES, selectTouringRange, touringRangeRoute, selectTouringRangeForPrint, touringRangeRouteForPrint,
} from './TouringRangeCatalog.js';
import { touringToneCast } from './TouringAtmosphere.js';
import { isBackdropPrint } from '../audio/songprint/backdropPrint.js';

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
  return Object.freeze({ id, name, region, units, relief: paintedRelief(units),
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

// The song's Songprint picks the range and frames the pan (shape, from the
// composition) and casts the light (from the recording). See
// TouringRangeCatalog.js and src/audio/songprint/backdropPrint.js.
export async function loadTouringRangeForPrint(print, load = null) {
  if (!isBackdropPrint(print)) return null;
  const range = await loadProfile(selectTouringRangeForPrint(print), load);
  if (!range) return null;
  return Object.freeze({ ...range, route: touringRangeRouteForPrint(print), tone: touringToneCast(print),
    caption: Object.freeze({ ...range.caption,
      stats: `${range.caption.stats} · range, framing and light read from the song's Songprint` }) });
}

export function rangePanAt(range, timeMs, durationMs) {
  const progress = Number.isFinite(timeMs) && durationMs > 0 ? Math.max(0, Math.min(1, timeMs / durationMs)) : 0;
  const route = range.route;
  const last = range.units.length - 1, span = last * (route?.spanFrac ?? .38);
  const travel = route ? route.fromFrac + (route.toFrac - route.fromFrac) * progress : progress;
  const start = (last - span) * travel;
  return { start, end: start + span, span, progress };
}

// The painted crest, derived once per decoded profile; `units` stays the
// untouched geographic scan. Relief is amplified several-fold for the pixel
// backdrop, so a one- or two-station summit (Whitney's 0.17-unit spike, or
// any steep notch) became a screen-tall needle. A light binomial smooth and a
// source-space slope cap keep every summit a broad, pointed mountain. The cap
// is in units/station scaled by profile length, so it reads the same ~60°
// maximum flank at the 16:9 stage for every catalog range, whatever the pan.
export function paintedRelief(units, maxFlank = 1.7) {
  const n = units.length;
  let a = Float32Array.from(units), b = new Float32Array(n);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) b[i] = (a[Math.max(0, i - 1)] + 2 * a[i] + a[Math.min(n - 1, i + 1)]) / 4;
    [a, b] = [b, a];
  }
  // Stage-space flank slope = m * relief(.46h) / (width / (stations * .36)).
  const m = maxFlank * (1280 / ((n - 1) * .36)) / (720 * .46);
  for (let i = 1; i < n; i++) a[i] = Math.min(a[i], a[i - 1] + m);
  for (let i = n - 2; i >= 0; i--) a[i] = Math.min(a[i], a[i + 1] + m);
  // Restore the scan's full 0..1 span so the tallest summit stays massive.
  let lo = Infinity, hi = -Infinity;
  for (const v of a) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (hi - lo > 1e-6) for (let i = 0; i < n; i++) a[i] = (a[i] - lo) / (hi - lo);
  return a;
}

function sample(range, station) {
  const units = range.relief || range.units;
  const p = Math.max(0, Math.min(units.length - 1, station));
  const i = Math.floor(p), f = p - i;
  return units[i] * (1 - f) + units[Math.min(i + 1, units.length - 1)] * f;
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
  const pts = [], stations = [], shoreline = [], foothills = [[], []];
  for (let i = 0; i <= count; i++) {
    const x = i * width / count, station = pan.start + i * pan.span / count;
    const shore = shoreAt(stationAt(x, 1));
    pts.push({ x, y: yAt(station) }); stations.push(station);
    shoreline.push({ x, y: shore });
    foothills[0].push({ x, y: Math.max(yAt(station) + height * .025,
      shore - height * (.04 + foldsAt(stationAt(x, .4)) * .025)) });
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
  return { pts, stations, bottomY, reliefPx, growth01, pan, yAt, shoreline, foothills, spurs };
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

const smoothNoise = s => .5 + .32 * Math.sin(s * .061 + .7) + .18 * Math.sin(s * .173 + 2.3);

// Snow lies from each crest point down to a ragged line. Its depth and the
// broad couloir fingers are functions of the source station, so they pan with
// the range and repeat exactly on a seek. Altitude limits it to the upper
// ~70% of the relief: "hella snow", but the forested feet stay dark.
export function snowpackGeometry(geom) {
  const { pts, stations, bottomY, reliefPx } = geom;
  return pts.map((p, i) => {
    const s = stations?.[i] ?? i;
    const finger = Math.pow(Math.max(0, Math.sin(s * .19 + 1.1)), 6) * .16
      + Math.pow(Math.max(0, Math.sin(s * .083 + 4.2)), 8) * .12;
    const depth = reliefPx * (.24 + .14 * smoothNoise(s) + finger);
    const floor = bottomY - reliefPx * (.30 + .08 * smoothNoise(s * 1.7 + 40));
    return { x: p.x, top: p.y, y: Math.max(p.y, Math.min(p.y + depth, floor)) };
  });
}

function snowShadeRuns(line, direction) {
  // Contiguous away-facing segments become one polygon each; abutting
  // per-segment quads left antialiased vertical seams across the flank.
  const runs = [];
  // Slope over a few samples with a dead band: on a near-flat crest the
  // per-segment sign flickered and painted vertical stripes.
  const n = line.length;
  const slope = i => {
    const a = line[Math.max(0, i - 3)], b = line[Math.min(n - 1, i + 4)];
    return (b.top - a.top) / Math.max(1e-6, b.x - a.x);
  };
  // Canvas y grows downward: slope > 0 falls to the right and so faces a
  // right-hand sun. Shade the flanks falling toward the far side.
  const shaded = i => slope(i) * direction < -.18
    && (line[i].y - line[i].top) + (line[i + 1].y - line[i + 1].top) >= 1;
  for (let first = 0; first < n - 1; first++) {
    if (!shaded(first)) continue;
    let last = first + 1;
    while (last < n - 1 && shaded(last)) last++;
    runs.push(Object.freeze({ first, last }));
    first = last - 1;
  }
  return runs;
}

function prepareSnowpack(geom, { snow, snowShade, keyX, quality }) {
  const line = snowpackGeometry(geom);
  if (!line.some(p => p.y > p.top + .5)) return null;
  // The side flip at noon is hidden by fading shade to zero around it.
  const direction = keyX >= .5 ? 1 : -1, strength = Math.abs(2 * keyX - 1);
  const runs = quality < 6 && strength >= .02 ? snowShadeRuns(line, direction) : [];
  for (const point of line) Object.freeze(point);
  return Object.freeze({ line: Object.freeze(line), runs: Object.freeze(runs),
    snow, snowShade, direction, shadeAlpha: .85 * Math.min(1, strength * 1.6) });
}

export function paintTouringSnowpack(ctx, snowpack) {
  if (!snowpack) return;
  const { line, runs, snow, snowShade, direction, shadeAlpha } = snowpack;
  ctx.beginPath();
  line.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.top); else ctx.lineTo(p.x, p.top); });
  for (let i = line.length - 1; i >= 0; i--) ctx.lineTo(line[i].x, line[i].y);
  ctx.closePath(); ctx.fillStyle = snow; ctx.globalAlpha = 1; ctx.fill();
  if (!runs.length) return;
  ctx.beginPath();
  for (const { first, last } of runs) {
    ctx.moveTo(line[first].x, line[first].top);
    for (let i = first + 1; i <= last; i++) ctx.lineTo(line[i].x, line[i].top);
    // Lean the lower edge toward the sun so a run meets its summit on a
    // diagonal instead of a vertical column edge.
    for (let i = last; i >= first; i--) ctx.lineTo(line[i].x - direction * (line[i].y - line[i].top) * .45, line[i].y);
    ctx.closePath();
  }
  ctx.fillStyle = snowShade; ctx.globalAlpha = shadeAlpha; ctx.fill(); ctx.globalAlpha = 1;
}

export function drawTouringRange(ctx, viewport, range, {
  timeMs, durationMs, airColor = '#bdccd3', baseColor = '#747d7c', quality = 0,
  night01 = 0, lightX = .75, drawDancingRidge = null,
}) {
  const geom = rangeGeometry(range, timeMs, durationMs, viewport);
  const { pts, bottomY, pan, shoreline, foothills, spurs } = geom;
  const night = Number.isFinite(night01) ? Math.max(0, Math.min(1, night01)) : 0;
  const base = hexLerp(baseColor, airColor, .10);
  // The recording's cast (range.tone) reaches the snow at half strength:
  // white snow takes the light's colour less than rock and sky do.
  const cast = range.tone;
  const snow = oklabShiftHex(hexLerp('#f5f7f3', '#a8c1d8', night * .7), (cast?.da ?? 0) * .5, (cast?.db ?? 0) * .5);
  const snowShade = oklabShiftHex(hexLerp('#a9bfd6', '#5f80a3', night * .7), (cast?.da ?? 0) * .5, (cast?.db ?? 0) * .5);
  const keyX = Number.isFinite(lightX) ? Math.max(0, Math.min(1, lightX)) : .75;
  ctx.save();
  try {
    ctx.globalCompositeOperation = 'source-over';
    landPath(ctx, pts, shoreline);
    ctx.fillStyle = base; ctx.fill();
    ctx.save(); ctx.clip();
    // Heavy, opaque snowpack. One lit body and one shaded body, each a
    // single path: the old per-station summit-to-floor facets drew long
    // diagonal shards and came back through a merge after PR #3 removed them.
    const snowpack = prepareSnowpack(geom, { snow, snowShade, keyX, quality });
    paintTouringSnowpack(ctx, snowpack);
    // The translucent divide wedges (spurs) are no longer painted: over
    // bright snow and the ridge they read as ghost ribbons. Their geometry
    // stays in rangeGeometry for depth/pan evidence.
    // The Dancing Ridge stands in front of the far range. The deferred
    // output path restores those materials where it opens the native layer.
    drawDancingRidge?.(ctx, Object.assign(geom, { baseFill: base, snowpack, night01: night }));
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
      ctx.fillStyle = hexLerp(hexLerp(base, '#1f3d36', .62), '#0d2229', .18 + i * .2); ctx.fill();
    }
    ctx.globalAlpha = .28; ctx.strokeStyle = hexLerp(base, airColor, .7); ctx.lineWidth = 1;
    ctx.beginPath(); trace(ctx, shoreline); ctx.stroke();
  } finally { ctx.restore(); }
  return { id: range.id, timeMs, startM: pan.start * range.spacingM,
    endM: pan.end * range.spacingM, reliefPx: geom.reliefPx, growth01: geom.growth01, samples: pts.length,
    shoreline, viewport: { width: viewport.width, height: viewport.height },
    waterY: bottomY, spurs: spurs.length, branches: spurs.length * 3 };
}
