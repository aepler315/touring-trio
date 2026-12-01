import { clamp, smoothstep } from '../utils/math.js';
import { strokeTouringWire, TOURING_WIRE_HUE } from './TouringWireframe.js';

const schedules = new WeakMap();
const NO_TAGS = Object.freeze([]);

function scheduleFor(route, songBeat) {
  if (!route?.landmarks?.length || !(route.durationMs > 0 && route.length > 0)) return NO_TAGS;
  const cached = schedules.get(route);
  if (cached && cached.songBeat === songBeat) return cached.cues;

  const viewportMs = 1280 * (route.scale ?? 1) / route.length * route.durationMs;
  const cues = route.landmarks.map(landmark => {
    const crossingMs = landmark.center / route.length * route.durationMs;
    const after = songBeat?.beatOnOrAfter(crossingMs) ?? crossingMs;
    // At most 30% of a stage width past the origin keeps the landmark in frame.
    const maxWait = Math.min(1400, viewportMs * .30, (route.durationMs - crossingMs) * .5);
    let startMs = crossingMs;
    if (after - crossingMs <= maxWait) startMs = after;
    else {
      const before = songBeat.beatOnOrBefore(crossingMs);
      if (before >= 0 && crossingMs - before <= Math.min(1400, viewportMs * .30)) startMs = before;
    }
    const periodMs = songBeat?.snapshotAt(startMs).periodMs ?? 500;
    const holdMs = clamp(periodMs * 3, 850, 1950);
    return { ...landmark, startMs, endMs: Math.min(startMs + holdMs, route.durationMs) };
  });
  schedules.set(route, { songBeat, cues });
  return cues;
}

function paintTag(ctx, tag, cx, y, slotWidth, scale, hue, timeMs) {
  const elapsed = timeMs - tag.startMs, left = tag.endMs - timeMs;
  const duration = tag.endMs - tag.startMs;
  const attack = smoothstep(0, Math.min(115, duration * .27), elapsed);
  ctx.globalAlpha = (.34 + .66 * attack) * smoothstep(0, Math.min(320, duration * .28), left);
  y += (1 - attack) * 5 * scale;
  const height = 52 * scale, corner = 8 * scale;
  const titleFont = `600 ${20 * scale}px system-ui, sans-serif`;
  const neighborFont = `500 ${13 * scale}px system-ui, sans-serif`;
  const neighbor = tag.neighbor ? `Connects to ${tag.neighbor}` : '';
  ctx.font = titleFont;
  const titleWidth = ctx.measureText(tag.name).width;
  ctx.font = neighborFont;
  const neighborWidth = neighbor ? ctx.measureText(neighbor).width : 0;
  const width = Math.min(slotWidth - 12 * scale,
    Math.max(136 * scale, Math.max(titleWidth, neighborWidth) + 62 * scale));
  const x = cx - width / 2, right = x + width, bottom = y + height;

  ctx.beginPath();
  ctx.moveTo(x + corner, y); ctx.lineTo(right, y);
  ctx.lineTo(right, bottom - corner); ctx.lineTo(right - corner, bottom);
  ctx.lineTo(x, bottom); ctx.lineTo(x, y + corner); ctx.closePath();
  ctx.fillStyle = `hsl(${hue + 9} 48% 7% / .96)`; ctx.fill();
  strokeTouringWire(ctx, hue, { width: Math.max(.65, .8 * scale), alpha: .54, light: 73, glow: .85 });

  ctx.beginPath();
  const symbolX = x + 23 * scale, symbolY = y + height * .48;
  if (tag.kind === 'ridge') {
    ctx.moveTo(symbolX - 12 * scale, symbolY + 6 * scale);
    ctx.lineTo(symbolX - 3 * scale, symbolY - 7 * scale);
    ctx.lineTo(symbolX + 2 * scale, symbolY);
    ctx.lineTo(symbolX + 7 * scale, symbolY - 4 * scale);
    ctx.lineTo(symbolX + 13 * scale, symbolY + 6 * scale);
  } else {
    for (const offset of [-5, 3]) {
      const sy = symbolY + offset * scale;
      ctx.moveTo(symbolX - 11 * scale, sy);
      ctx.quadraticCurveTo(symbolX - 6 * scale, sy - 5 * scale, symbolX, sy);
      ctx.quadraticCurveTo(symbolX + 6 * scale, sy + 5 * scale, symbolX + 11 * scale, sy);
    }
  }
  const textX = x + 44 * scale, textWidth = right - 14 * scale - textX;
  ctx.moveTo(textX, bottom);
  ctx.lineTo(textX + textWidth * (left / duration), bottom);
  strokeTouringWire(ctx, hue, { width: Math.max(.7, 1.25 * scale), alpha: .79, light: 79, glow: .6 });

  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.font = titleFont;
  ctx.fillStyle = `hsl(${hue} 80% 93%)`;
  ctx.fillText(tag.name, textX, y + (neighbor ? 17 : 26) * scale, textWidth);
  if (neighbor) {
    ctx.font = neighborFont;
    ctx.fillStyle = `hsl(${hue} 62% 75%)`;
    ctx.fillText(neighbor, textX, y + 36 * scale, textWidth);
  }
}

export function drawTouringLandmarkTags(ctx, fit, { route, songBeat, timeMs, hue = TOURING_WIRE_HUE }) {
  const schedule = scheduleFor(route, songBeat);
  if (!schedule.length) return NO_TAGS;
  const active = schedule.filter(cue => timeMs >= cue.startMs && timeMs < cue.endMs);
  if (!active.length) return NO_TAGS;

  // Fit to the visible picture so fullscreen cover cropping cannot move a tag off-screen.
  const x = Math.max(fit.x, 0), y = Math.max(fit.y, 0);
  const right = fit.x + fit.width, bottom = fit.y + fit.height;
  const width = Math.min(right, ctx.canvas?.width ?? right) - x;
  const height = Math.min(bottom, ctx.canvas?.height ?? bottom) - y;
  if (!(width > 0 && height > 0)) return NO_TAGS;
  const columns = Math.min(Math.ceil(active.length / 3), Math.max(1, Math.floor(width / 280)));
  const rows = Math.ceil(active.length / columns);
  const scale = Math.min(width / (310 * columns), height / 720, height * .23 / (rows * 61));
  const slotWidth = Math.min(width / columns, 310 * scale);
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const [i, tag] of active.entries()) {
      const row = Math.floor(i / columns), rowCount = Math.min(columns, active.length - row * columns);
      const cx = x + width / 2 + (i % columns - (rowCount - 1) / 2) * slotWidth;
      paintTag(ctx, tag, cx, y + height * .17 + row * 61 * scale, slotWidth, scale, hue, timeMs);
    }
  } finally { ctx.restore(); }
  return active;
}
