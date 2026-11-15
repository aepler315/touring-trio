import { hexLerp } from '../utils/color.js';

const SOURCE_CHECKSUM = '410a076df6025bb165b14afa7983e962ddf46e681b82162041f01ec1bc83443c';
const loadTetonScan = () => import('./terrain/ranges/tetons.js');
let cachedRange = null;

export function createTouringRange(raw) {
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
  return Object.freeze({ id: 'tetons', name: 'Teton Range', region: 'Wyoming, USA', units,
    lengthM: (units.length - 1) * scan.spacingM, spacingM: scan.spacingM,
    source: raw.meta.source, sourceChecksum: raw.meta.sourceChecksum,
    caption: Object.freeze({ rows: [{ label: 'Pixel backdrop', name: 'Teton Range', region: 'Wyoming, USA' }],
      stats: 'Scanned skyline · horizontal pan · artistic relief and shading',
      credit: 'Elevation source: Mapzen / AWS Terrain Tiles (Terrarium)' }),
  });
}

export async function loadTouringRange(load = loadTetonScan) {
  if (load === loadTetonScan && cachedRange) return cachedRange;
  try {
    const raw = (await load()).default;
    if (raw?.meta?.sourceChecksum !== SOURCE_CHECKSUM) return null;
    const range = createTouringRange(raw);
    if (load === loadTetonScan) cachedRange = range;
    return range;
  } catch { return null; }
}

export function rangePanAt(range, timeMs, durationMs) {
  const progress = Number.isFinite(timeMs) && durationMs > 0 ? Math.max(0, Math.min(1, timeMs / durationMs)) : 0;
  const last = range.units.length - 1, span = last * .38;
  const start = (last - span) * progress;
  return { start, end: start + span, span, progress };
}

function sample(range, station) {
  const p = Math.max(0, Math.min(range.units.length - 1, station));
  const i = Math.floor(p), f = p - i;
  return range.units[i] * (1 - f) + range.units[Math.min(i + 1, range.units.length - 1)] * f;
}

export function rangeGeometry(range, timeMs, durationMs, { width, height }) {
  const pan = rangePanAt(range, timeMs, durationMs);
  const count = Math.min(512, Math.max(48, Math.ceil(width / 4)));
  const bottomY = height * .56, reliefPx = height * .235;
  const yAt = station => bottomY - height * .035 - sample(range, station) * reliefPx;
  const pts = Array.from({ length: count + 1 }, (_, i) => {
    const x = i * width / count, station = pan.start + i * pan.span / count;
    return { x, y: yAt(station) };
  });
  return { pts, bottomY, reliefPx, pan, yAt };
}

export function drawTouringRange(ctx, viewport, range, {
  timeMs, durationMs, airColor = '#bdccd3', baseColor = '#747d7c', quality = 0, night01 = 0, lightX = .75,
}) {
  const geom = rangeGeometry(range, timeMs, durationMs, viewport);
  const { pts, bottomY, pan, yAt } = geom;
  const night = Number.isFinite(night01) ? Math.max(0, Math.min(1, night01)) : 0;
  const base = hexLerp(baseColor, airColor, .10);
  const lit = hexLerp('#b3b3a5', '#718ba1', night * .70);
  const shade = hexLerp('#394f61', '#20394f', night * .7);
  const snow = hexLerp('#eef0e7', '#9ebbd5', night * .7);
  const snowShade = hexLerp('#93adc9', '#58799c', night * .7);
  const keyX = Number.isFinite(lightX) ? Math.max(0, Math.min(1, lightX)) : .75;
  const stride = quality >= 4 ? 72 : 12;
  const xAt = station => (station - pan.start) / pan.span * viewport.width;
  const paint = () => {
    ctx.beginPath(); ctx.moveTo(0, bottomY);
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.lineTo(viewport.width, bottomY); ctx.closePath();
    ctx.fillStyle = base; ctx.fill(); ctx.clip();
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
    const foothill = ctx.createLinearGradient(0, bottomY - geom.reliefPx * .5, 0, bottomY);
    foothill.addColorStop(0, 'rgba(30,54,42,0)');
    foothill.addColorStop(1, `rgba(24,49,40,${.52 - .12 * night})`);
    ctx.fillStyle = foothill;
    ctx.fillRect(0, bottomY - geom.reliefPx * .5, viewport.width, geom.reliefPx * .5);
  };
  ctx.save();
  try {
    ctx.globalCompositeOperation = 'source-over';
    // Repaint the same finite skyline inverted into the lake: no texture,
    // readback, panorama bitmap or additional GPU allocation.
    ctx.save();
    try {
      ctx.translate(0, bottomY * 2); ctx.scale(1, -1);
      ctx.globalAlpha *= .30;
      paint();
    } finally { ctx.restore(); }
    paint();
  } finally { ctx.restore(); }
  return { id: range.id, timeMs, startM: pan.start * range.spacingM,
    endM: pan.end * range.spacingM, reliefPx: geom.reliefPx, samples: pts.length };
}
