import { clamp01 } from '../utils/math.js';
import { hexLerp } from '../utils/color.js';
import { DANCE_LAYERS, danceOffset } from './MountainChoreo.js';

function bandAt(bands, position) {
  if (!bands?.length) return .3;
  const p = ((position % bands.length) + bands.length) % bands.length;
  const i = Math.floor(p), mix = (1 - Math.cos((p - i) * Math.PI)) / 2;
  return clamp01((bands[i] || 0) * (1 - mix) + (bands[(i + 1) % bands.length] || 0) * mix);
}

function sourceHeightAt(crest, u) {
  if (!crest?.length) return null;
  const p = u * (crest.length - 1), i = Math.floor(p), mix = p - i;
  const a = crest[i]?.y, b = crest[Math.min(i + 1, crest.length - 1)]?.y;
  return Number.isFinite(a) && Number.isFinite(b) ? a * (1 - mix) + b * mix : null;
}

// A strip-free descendant of the pre-elevation L2 dance: a coherent body,
// travelling wave, delayed heard-kick and foot-anchored summit deformation.
// This is a composed supporting ridge, not surveyed Teton topography. The
// real range's skyline stays untouched behind it; no alternate DEM or tile.
export function touringDancingRidgeGeometry(viewport, {
  timeMs = 0, worldX = 0, groove = 0, sustain = 0, kick = 0, bands = null,
  shorelineYAt = null, sourceCrest = null, crestYAt = null, seed = 1,
} = {}) {
  const { width, height } = viewport;
  const scale = height / 720;
  const pts = [];
  const count = 160;
  const phase = ((seed >>> 0) % 65521) * .0001;
  const nowSec = Number.isFinite(timeMs) ? timeMs / 1000 : 0;
  for (let i = 0; i <= count; i++) {
    const u = i / count, x = u * width;
    const sourceX = (x + worldX * .1) / scale;
    const broad = .5 + .23 * Math.sin(sourceX / 137 + .8 + phase)
      + .17 * Math.sin(sourceX / 57 + 2.1 + phase * 2.17) + .10 * Math.sin(sourceX / 23 + .4 + phase * .71)
      + .045 * Math.sin(sourceX / 9.7 + phase * 3.13);
    const spectrum = bandAt(bands, sourceX / 290);
    const mass = clamp01(.9 * clamp01(.5 + (broad - .5) * 1.8) + .1 * spectrum);
    const shoreY = shorelineYAt ? shorelineYAt(u) : height * .585;
    const sourceY = sourceHeightAt(sourceCrest, u);
    // The musical ridge has its own seeded relief. The measured skyline
    // only limits occlusion; copying its profile at 45% height made every
    // summit appear twice in the same scene.
    const composedY = crestYAt ? crestYAt(u) : height * (.548 - .102 * mass);
    const restingY = sourceY == null ? composedY : Math.max(sourceY + height * .012, composedY);
    const aboveFoot = shoreY - restingY;
    const sharpen = .02 * clamp01(kick) * mass * mass + .02 * clamp01(sustain) * mass;
    const wave = danceOffset(sourceX, nowSec, groove, kick, DANCE_LAYERS.L2) * scale;
    const dancedY = shoreY - aboveFoot * (1 + sharpen) + wave;
    pts.push({ x, y: sourceY == null ? dancedY : Math.max(sourceY + height * .01, dancedY), shoreY });
  }
  return { pts };
}

export function drawTouringDancingRidge(ctx, viewport, {
  baseColor = '#405766', airColor = '#718c9c', ...music
} = {}) {
  const { pts } = touringDancingRidgeGeometry(viewport, music);
  paintTouringDancingRidge(ctx, viewport, pts, { baseColor, airColor });
  return { samples: pts.length, timeMs: music.timeMs || 0 };
}

// The output compositor paints the same frozen geometry directly at its fit.
export function paintTouringDancingRidge(ctx, viewport, pts, { baseColor, airColor }) {
  const base = hexLerp(baseColor, airColor, .14);
  ctx.save();
  try {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const volume = ctx.createLinearGradient(0, viewport.height * .46, 0, viewport.height * .63);
    volume.addColorStop(0, hexLerp(base, airColor, .16));
    volume.addColorStop(1, hexLerp(base, '#0a1b27', .28));
    ctx.fillStyle = volume;
    ctx.beginPath();
    pts.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
    for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i].x, pts[i].shoreY);
    ctx.closePath(); ctx.fill();
    // One quiet material edge rather than the former three aurora strokes.
    ctx.globalAlpha = .19;
    ctx.lineWidth = Math.max(.45, viewport.height / 720);
    ctx.strokeStyle = hexLerp(base, airColor, .55);
    ctx.beginPath();
    pts.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
    ctx.stroke();
  } finally { ctx.restore(); }
}
