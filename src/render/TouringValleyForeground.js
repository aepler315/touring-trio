import { clamp, hashSeed } from '../utils/math.js';
import { strokeTouringWire } from './TouringWireframe.js';

export function valleyCreekFlare(width) {
  return clamp(width * .11, 12, 44);
}

export function paintValleyCreek(ctx, { start, end, bottom, startY, endY, flare, timeMs, quality, hue }) {
  ctx.save();
  try {
    ctx.beginPath();
    ctx.moveTo(start, startY); ctx.lineTo(end, endY);
    ctx.lineTo(end + flare, bottom); ctx.lineTo(start - flare, bottom); ctx.closePath();
    ctx.clip();
    const water = ctx.createLinearGradient(0, (startY + endY) / 2, 0, bottom);
    water.addColorStop(0, `hsl(${hue} 62% 8% / .08)`);
    water.addColorStop(1, `hsl(${hue} 62% 8% / .84)`);
    ctx.fillStyle = water; ctx.fill();

    const rows = quality < 4 ? 7 : 4;
    const cols = quality < 4 ? 6 : 4;
    const phase = (timeMs / 4200 * rows) % 1;
    const vertex = (c, d) => {
      const t = c / cols;
      const surface = startY + (endY - startY) * t;
      const x = start + (end - start) * t + (t * 2 - 1) * d * flare;
      return [x, surface + (bottom - surface) * d];
    };
    ctx.beginPath();
    for (let c = 1; c < cols; c++) {
      ctx.moveTo(...vertex(c, 0)); ctx.lineTo(...vertex(c, 1));
    }
    strokeTouringWire(ctx, hue, { width: .8, alpha: .22, light: 64, glow: .35 });
    ctx.beginPath();
    for (let r = 0; r < rows; r++) {
      const band = (r + phase) / rows;
      const depth = .2 * band + .8 * band * band;
      ctx.moveTo(...vertex(0, depth));
      for (let c = 1; c <= cols; c++) {
        const ripple = Math.sin(c * 2 + r * .86 + timeMs * .0015) * .02 * depth;
        ctx.lineTo(...vertex(c, depth + ripple));
      }
    }
    strokeTouringWire(ctx, hue, { width: .9, alpha: .42, light: 72, glow: .5 });
  } finally { ctx.restore(); }
}

export function paintValleyTrees(ctx, ridge, { w, surface, toScreen, quality, hue }) {
  const width = ridge.end - ridge.start;
  const count = clamp(Math.round(width / 24), 4, 72);
  const stride = quality < 4 ? 1 : 2;
  // Two stable world-space stands of triangulated conifers.
  for (let stand = 0; stand < 2; stand++) {
    ctx.beginPath();
    for (let i = stand; i < count; i += stride) {
      const seed = hashSeed(Math.round(ridge.center) + i + stand * 2957);
      const at = (i + .28 + (seed & 31) / 72) / count;
      const x = toScreen(ridge.start + at * width);
      if (x < -40 || x > w + 40) continue;
      const edge = Math.min(1, Math.sin(Math.PI * at) * 2.7);
      const h = (23 + ridge.height * .29 + ((seed >>> 5) & 31)) * (.53 + .47 * edge) * (.77 + .23 * stand);
      const y = surface(x) + (stand ? 3 : -1);
      const radius = h * (.17 + ((seed >>> 10) & 7) * .009);
      ctx.moveTo(x, y - h);
      ctx.lineTo(x, y);
      for (let tier = 0; tier < 3; tier++) {
        const tip = y - h * (1 - .24 * tier), base = tip + h * .37;
        const widthAtBase = radius * (.56 + .22 * tier);
        ctx.moveTo(x, tip);
        ctx.lineTo(x - widthAtBase, base);
        ctx.lineTo(x, base + h * .055);
        ctx.lineTo(x + widthAtBase, base);
        ctx.closePath();
      }
    }
    strokeTouringWire(ctx, hue, { width: .82, alpha: stand ? .57 : .36, light: 69, glow: .45 });
  }
}

export function paintValleyRock(ctx, contour, height, hue) {
  const first = contour[0], last = contour.at(-1);
  const width = last.x - first.x;
  const ledgeY = (first.y + last.y) / 2;
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  for (let i = 1; i < contour.length; i++) ctx.lineTo(contour[i].x, contour[i].y);
  ctx.lineTo(last.x - width * .09, last.y + height * .24);
  ctx.lineTo(first.x + width * .47, ledgeY + height * .37);
  ctx.lineTo(first.x + width * .09, first.y + height * .21);
  ctx.closePath();
  ctx.fillStyle = `hsl(${hue} 50% 9%)`; ctx.fill();
  const top = contour.reduce((a, b) => a.y <= b.y ? a : b);
  ctx.moveTo(top.x, top.y); ctx.lineTo(first.x + width * .62, ledgeY - height * .14);
  ctx.lineTo(first.x + width * .47, ledgeY + height * .37);
  ctx.moveTo(first.x + width * .62, ledgeY - height * .14); ctx.lineTo(last.x, last.y);
  ctx.moveTo(first.x + width * .62, ledgeY - height * .14);
  ctx.lineTo(first.x + width * .09, first.y + height * .21);
  strokeTouringWire(ctx, hue, { width: 1.15, alpha: .7, light: 76, glow: .65 });
}

function vesselProfile(ctx, x, y, width, keel, houseboat, hue, reflected) {
  const left = x - width * .5, right = x + width * .5;
  ctx.beginPath();
  ctx.moveTo(left, y); ctx.lineTo(right, y);
  ctx.lineTo(x + width * .44, y + keel); ctx.lineTo(x - width * .39, y + keel);
  ctx.closePath();
  if (houseboat) {
    const cabinHeight = Math.min(33, width * .24);
    ctx.moveTo(x - width * .16, y);
    ctx.lineTo(x - width * .16, y - cabinHeight);
    ctx.lineTo(x + width * .09, y - cabinHeight);
    ctx.lineTo(x + width * .16, y - cabinHeight * .76);
    ctx.lineTo(x + width * .16, y);
    ctx.closePath();
  }
  if (reflected) {
    strokeTouringWire(ctx, hue, { width: 1.2, alpha: .26, light: 72, glow: .45 });
    return;
  }
  ctx.fillStyle = `hsl(${hue} 53% 8% / .88)`; ctx.fill();
  strokeTouringWire(ctx, hue, { width: 1, alpha: .65, light: 73, glow: .65 });
  ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y);
  strokeTouringWire(ctx, hue, { width: 1.6, alpha: .96, light: 86, glow: 1.2 });
}

export function paintValleyVessel(ctx, { kind, x, waterY, width, deckY = waterY - 12 }, hue) {
  const keel = Math.max(4, waterY - deckY + 2);
  const houseboat = kind === 'houseboat';
  // The local reflection uses the same deck and keel around the waterline.
  ctx.save();
  try {
    ctx.translate(x, waterY); ctx.scale(1, -.56);
    vesselProfile(ctx, 0, deckY - waterY, width, keel, houseboat, hue, true);
  } finally { ctx.restore(); }
  ctx.beginPath();
  ctx.moveTo(x - width * .66, waterY + 9); ctx.quadraticCurveTo(x - width * .28, waterY + 15, x + width * .43, waterY + 6);
  strokeTouringWire(ctx, hue, { width: 1, alpha: .45, light: 75, glow: .55 });
  vesselProfile(ctx, x, deckY, width, keel, houseboat, hue, false);
}
