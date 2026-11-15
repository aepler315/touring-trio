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

export function drawTouringRange(ctx, viewport, range, { timeMs, durationMs, airColor = '#718c9c', baseColor = '#5e7383', quality = 0 }) {
  const geom = rangeGeometry(range, timeMs, durationMs, viewport);
  const { pts, bottomY, pan, yAt } = geom;
  const base = hexLerp(baseColor, airColor, .3);
  ctx.save();
  try {
    ctx.globalCompositeOperation = 'source-over';
    ctx.beginPath(); ctx.moveTo(0, bottomY);
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.lineTo(viewport.width, bottomY); ctx.closePath();
    ctx.fillStyle = base; ctx.fill(); ctx.clip();
    // Facets are artwork anchored in source station space. They travel with
    // the mountain instead of crawling across it or inventing new peaks.
    const stride = quality >= 4 ? 72 : 36;
    const xAt = station => (station - pan.start) / pan.span * viewport.width;
    for (let station = Math.floor(pan.start / stride) * stride; station <= pan.end; station += stride) {
      const x = xAt(station), nextX = xAt(station + stride);
      ctx.beginPath(); ctx.moveTo(x, yAt(station));
      ctx.lineTo(nextX, yAt(station + stride)); ctx.lineTo(x + (nextX - x) * .55, bottomY); ctx.closePath();
      ctx.fillStyle = hexLerp(base, station / stride % 2 === 0 ? '#d0dfe5' : '#1e3444', .12);
      ctx.fill();
    }
    const shadow = ctx.createLinearGradient(0, bottomY - geom.reliefPx, 0, bottomY);
    shadow.addColorStop(0, 'rgba(5,14,25,0)'); shadow.addColorStop(1, 'rgba(5,14,25,.48)');
    ctx.fillStyle = shadow; ctx.fillRect(0, bottomY - geom.reliefPx - viewport.height * .04, viewport.width, geom.reliefPx + viewport.height * .04);
  } finally { ctx.restore(); }
  return { id: range.id, timeMs, startM: pan.start * range.spacingM,
    endM: pan.end * range.spacingM, reliefPx: geom.reliefPx, samples: pts.length };
}
