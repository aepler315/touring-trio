import { clamp01 } from '../utils/math.js';
import { hexLerp } from '../utils/color.js';
import { DANCE_LAYERS, danceOffset } from './MountainChoreo.js';

// The inherited L2 dance moves a 1,000px-wide strip ±2px: invisible on this
// supporting ridge. The touring ridge keeps L2's wavelength/phase but swings
// and kicks hard enough to read as the Dancing Ridge again.
export const TOURING_RIDGE_DANCE = Object.freeze({ ...DANCE_LAYERS.L2, waveAmp: 9, bounceAmp: 7, waveHz: .16 });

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
  shorelineYAt = null, sourceCrest = null, crestYAt = null, seed = 1, sky = false,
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
    const mass = clamp01(.9 * clamp01(.5 + (broad - .5) * (sky ? .9 : 1.8)) + .1 * spectrum);
    const shoreY = sky ? height * (.255 + .008 * Math.sin(u * 8.2 + phase))
      : (shorelineYAt ? shorelineYAt(u) : height * .585);
    const sourceY = sourceHeightAt(sourceCrest, u);
    // The musical ridge has its own seeded relief. The measured skyline
    // only limits occlusion; copying its profile at 45% height made every
    // summit appear twice in the same scene.
    const composedY = sky ? height * (.232 - .070 * mass)
      : (crestYAt ? crestYAt(u) : height * (.535 - .175 * mass));
    const restingY = composedY;
    const aboveFoot = shoreY - restingY;
    const sharpen = .10 * clamp01(kick) * mass * mass + .06 * clamp01(sustain) * mass
      + .05 * clamp01(groove) * mass * Math.sin(sourceX / 61 - nowSec * 2.4 + phase);
    const wave = danceOffset(sourceX, nowSec, groove, kick, TOURING_RIDGE_DANCE) * scale;
    const dancedY = shoreY - aboveFoot * (1 + sharpen) + wave;
    // Under a low stretch of the far crest, compress the ridge smoothly into
    // the room left instead of clamping it flat against the skyline.
    const room = sourceY == null ? Infinity : shoreY - (sourceY + height * .01);
    const want = shoreY - dancedY;
    // Untouched while it clears the skyline by a quarter of the room.
    const knee = .75 * room;
    const rise = !(room > 0) ? 0 : want <= knee ? want
      : knee + (room - knee) * Math.tanh((want - knee) / (room - knee));
    pts.push({ x, y: Math.min(shoreY - height * .02, shoreY - rise), shoreY });
  }
  return { pts };
}

export function drawTouringDancingRidge(ctx, viewport, {
  baseColor = '#405766', airColor = '#718c9c', night01 = 0, sky = false, ...music
} = {}) {
  const { pts } = touringDancingRidgeGeometry(viewport, { ...music, sky });
  paintTouringDancingRidge(ctx, viewport, pts, { baseColor, airColor, night01, sky });
  return { samples: pts.length, timeMs: music.timeMs || 0, ...(sky ? { placement: 'sky' } : {}) };
}

// The output compositor paints the same frozen geometry directly at its fit.
export function paintTouringDancingRidge(ctx, viewport, pts, { baseColor, airColor, night01 = 0, sky = false }) {
  const night = Number.isFinite(night01) ? clamp01(night01) : 0;
  // Nearer snow stays a touch dimmer than the far snowpack, day and night.
  const capColor = hexLerp(hexLerp('#e2eaef', '#9db6cc', night * .7), airColor, .14);
  const base = sky ? hexLerp(hexLerp('#728fad', '#506685', night), airColor, .32)
    : hexLerp(hexLerp(baseColor, '#24434c', .5), airColor, .08);
  ctx.save();
  try {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const h = viewport.height;
    const volume = ctx.createLinearGradient(0, h * (sky ? .1 : .36), 0, h * (sky ? .259 : .6));
    if (sky) {
      volume.addColorStop(0, `${base}dd`);
      volume.addColorStop(.57, `${base}aa`);
      volume.addColorStop(1, `${base}00`);
    } else {
      volume.addColorStop(0, hexLerp(base, airColor, .12));
      volume.addColorStop(1, hexLerp(base, '#0a1b27', .35));
    }
    ctx.fillStyle = volume;
    ctx.beginPath();
    pts.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
    for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i].x, pts[i].shoreY);
    ctx.closePath(); ctx.fill();
    // Snow caps ride the dancing crest, so they move with every kick.
    const caps = ridgeSnowCaps(viewport, pts, sky);
    if (caps) {
      if (sky) ctx.globalAlpha = .6;
      ctx.fillStyle = capColor;
      ctx.beginPath();
      caps.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.top); else ctx.lineTo(p.x, p.top); });
      for (let i = caps.length - 1; i >= 0; i--) ctx.lineTo(caps[i].x, caps[i].y);
      ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = .4;
    ctx.lineWidth = Math.max(.6, viewport.height / 720 * 1.2);
    ctx.strokeStyle = hexLerp(base, capColor, .6);
    ctx.beginPath();
    pts.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
    ctx.stroke();
  } finally { ctx.restore(); }
}

// Snow from the crest down to a fixed altitude band above the shore, with
// a gently rolling edge, so the caps ride the dancing crest without teeth.
export function ridgeSnowCaps(viewport, pts, sky = false) {
  const h = viewport.height;
  let any = false;
  const caps = pts.map(p => {
    // Low-frequency in screen space: a per-sample term made a sawtooth.
    const u = p.x / h;
    const line = h * ((sky ? .174 : .465) + .016 * Math.sin(u * 7.3 + 1.3) + .008 * Math.sin(u * 17.9 + .4));
    const y = Math.max(p.y, Math.min(line, p.y + h * (sky ? .024 : .055)));
    if (y > p.y + .5) any = true;
    return { x: p.x, top: p.y, y };
  });
  return any ? caps : null;
}
