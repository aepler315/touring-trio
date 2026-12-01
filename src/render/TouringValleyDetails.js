import { hashSeed, lerp } from '../utils/math.js';
import { strokeTouringWire } from './TouringWireframe.js';

// Tile in route space, then reject panels outside the visible stage. Seeds
// are based on nominal stage units so a resize keeps the same silhouettes.
function visiblePanels(stretches, nominalWidth, { w, scale, toScreen }, draw) {
  for (const { start, end } of stretches) {
    const count = Math.ceil((end - start) / (nominalWidth * scale));
    const step = (end - start) / count;
    const first = toScreen(start);
    for (let i = Math.max(0, Math.floor(-first / step)); i < count; i++) {
      const x = first + i * step;
      if (x >= w) break;
      draw(x, step, hashSeed(Math.round((start + i * step) / scale)));
    }
  }
}

export function paintValleyFields(ctx, fields, view) {
  const { baseY, scale, quality, hue } = view;
  visiblePanels(fields, 315, view, (x, width, seed) => {
    const left = x + 7 * scale, right = x + width - 7 * scale;
    const inset = (right - left) * .18;
    const nearY = baseY, farY = nearY - (52 + (seed & 15)) * scale;
    const cropHue = hue - 40;
    ctx.beginPath();
    ctx.moveTo(left, nearY); ctx.lineTo(left + inset * .74, farY);
    ctx.lineTo(right - inset * 1.28, farY); ctx.lineTo(right, nearY); ctx.closePath();
    ctx.fillStyle = `hsl(${cropHue} 52% 12% / .86)`; ctx.fill();
    strokeTouringWire(ctx, cropHue, { width: .8, alpha: .64, light: 70, glow: .4 });

    const rows = quality < 4 ? 14 : 8;
    ctx.beginPath();
    for (let i = 1; i < rows; i++) {
      const t = i / rows;
      ctx.moveTo(lerp(left, right, t), nearY - 2 * scale);
      ctx.lineTo(lerp(left + inset * .74, right - inset * 1.28, t), farY + 2 * scale);
    }
    strokeTouringWire(ctx, cropHue, { width: .9, alpha: .52, light: 72, glow: .38 });
    ctx.beginPath();
    for (const t of [.2, .43, .76]) {
      const y = lerp(nearY, farY, t);
      ctx.moveTo(left + inset * t * .74, y); ctx.lineTo(right - inset * t * 1.28, y);
    }
    strokeTouringWire(ctx, cropHue, { width: .7, alpha: .36, light: 61, glow: 0 });
  });
}

function paintRiverRock(ctx, x, y, width, height, hue, slant) {
  const crown = x + width * slant;
  const ledge = x + width * (.18 - slant * .5);
  ctx.beginPath();
  ctx.moveTo(x - width * .55, y);
  ctx.lineTo(x - width * .31, y - height * .63);
  ctx.lineTo(crown, y - height);
  ctx.lineTo(ledge, y - height * (.77 - slant * .33));
  ctx.lineTo(x + width * .38, y - height * .42);
  ctx.lineTo(x + width * .54, y - height * .09);
  ctx.lineTo(x + width * .12, y + height * .13);
  ctx.closePath();
  ctx.fillStyle = `hsl(${hue} 37% 11%)`; ctx.fill();
  ctx.moveTo(crown, y - height);
  ctx.lineTo(x + width * .01, y - height * .42);
  ctx.lineTo(x + width * .12, y + height * .13);
  ctx.moveTo(x - width * .55, y); ctx.lineTo(x + width * .01, y - height * .42);
  ctx.lineTo(x + width * .38, y - height * .42);
  strokeTouringWire(ctx, hue, { width: 1.05, alpha: .77, light: 76, glow: .53 });
}

function paintDriftwood(ctx, x, y, width, scale, hue, direction) {
  const left = x - width * .5, right = x + width * .5;
  const tailY = y + 13 * scale * direction;
  ctx.beginPath();
  ctx.moveTo(left, y + 5 * scale);
  ctx.lineTo(left + 3 * scale, y - 4 * scale);
  ctx.lineTo(right - 6 * scale, tailY - 6 * scale);
  ctx.lineTo(right, tailY - 2 * scale);
  ctx.lineTo(right + 4 * scale, tailY - 4 * scale);
  ctx.lineTo(right, tailY + 4 * scale);
  ctx.lineTo(right - 9 * scale, tailY + 6 * scale);
  ctx.closePath();
  ctx.fillStyle = `hsl(${hue} 37% 13%)`; ctx.fill();
  ctx.moveTo(left + 5 * scale, y + 1 * scale); ctx.lineTo(right - 9 * scale, tailY - 1 * scale);
  ctx.moveTo(x + width * .11, lerp(y, tailY, .61));
  ctx.lineTo(x + width * .22, lerp(y, tailY, .72) - 12 * scale);
  ctx.lineTo(x + width * .29, lerp(y, tailY, .79) - 15 * scale);
  strokeTouringWire(ctx, hue, { width: 1.1, alpha: .73, light: 79, glow: .57 });
}

export function paintValleyNarrows(ctx, narrows, view) {
  const { baseY, bankTop, waterY, scale, quality, hue, timeMs } = view;
  visiblePanels(narrows, 510, view, (x, width, seed) => {
    const center = x + width * (.38 + (seed & 15) * .009);
    const slant = ((seed >>> 12) & 31) * .013 - .21;
    const highBank = bankTop(x, x + width);
    const mainY = Math.max(waterY + 25 * scale,
      Math.min(baseY - (75 + ((seed >>> 4) & 15)) * scale, highBank - 54 * scale));
    const rockHue = hue + 16;
    ctx.beginPath();
    const waves = quality < 4 ? 5 : 3;
    for (let i = 0; i < waves; i++) {
      const drift = (timeMs * .032 + i * 71 + seed % 59) % 144 / 144;
      const left = x + width * (.12 + .44 * drift);
      const y = mainY + (i * 9 + 5) * scale;
      ctx.moveTo(left, y); ctx.quadraticCurveTo(left + width * .14, y + 7 * scale, left + width * .36, y - 2 * scale);
    }
    strokeTouringWire(ctx, hue, { width: 1.05, alpha: .45, light: 76, glow: .43 });
    paintRiverRock(ctx, center - width * .15, mainY - 8 * scale, width * .20, (23 + (seed & 15)) * scale, rockHue, -.05);
    paintRiverRock(ctx, center, mainY, width * (.21 + Math.abs(slant) * .28), (37 + seed % 21) * scale, rockHue, slant);
    if (quality < 4 && (seed & 2)) {
      paintRiverRock(ctx, center + width * .13, mainY + 12 * scale, width * .14, 22 * scale, rockHue, -.16);
    }
    const logY = Math.min(mainY + 37 * scale, highBank - 24 * scale)
      + 2.3 * scale * Math.sin(timeMs / 560 + seed % 13);
    paintDriftwood(ctx, x + width * .68, logY, width * .31, scale, hue - 31, seed & 1 ? -1 : 1);
  });
}
