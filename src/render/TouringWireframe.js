import { TONE_LIBRARY } from '../audio/songprint/backdropPrint.js';

export const TOURING_WIRE_HUE = 196;

// Songprint's tone axes are rose/green and warm/cool in the OKLab a/b
// plane. Give near-neutral prints a cool bias, then take the angle so
// different recordings can light the whole stage in distinct colors.
function calibratedTone(print) {
  if (!Number.isFinite(print?.tilt) || !Number.isFinite(print?.curve)) return null;
  return {
    warm: Math.tanh((print.tilt - TONE_LIBRARY.tilt[0]) / TONE_LIBRARY.tilt[1]),
    rose: Math.tanh((print.curve - TONE_LIBRARY.curve[0]) / TONE_LIBRARY.curve[1]),
  };
}

const wrapHue = hue => (hue + 360) % 360;

function wireHueForTone(tone) {
  if (!tone) return TOURING_WIRE_HUE;
  const { warm, rose } = tone;
  const bias = TOURING_WIRE_HUE * Math.PI / 180;
  const radians = Math.atan2(warm + .3 * Math.sin(bias), rose + .3 * Math.cos(bias));
  return wrapHue(radians * 180 / Math.PI);
}

export function songprintWireHue(print) {
  return wireHueForTone(calibratedTone(print));
}

// The measured recording rotates the whole palette. Stronger tone extends
// the range, while distant wires stay softer than the nearer scenery.
export function songprintDepthPalette(print) {
  const tone = calibratedTone(print);
  const hue = wireHueForTone(tone);
  const spread = tone ? 1 + .18 * Math.hypot(tone.warm, tone.rose) / Math.SQRT2 : 1;
  const band = (crestOffset, bodyOffset, style) => ({
    crestHue: wrapHue(hue + crestOffset * spread),
    bodyHue: wrapHue(hue + bodyOffset * spread),
    ...style,
  });
  return {
    hue,
    far: band(43, 55, { saturation: 57, crestLight: 64, webLight: 49, fillLight: 10, fillSaturation: 39 }),
    near: band(8, 20, { saturation: 78, crestLight: 73, webLight: 55, fillLight: 8.5, fillSaturation: 53 }),
    foothills: band(-33, -44, { saturation: 84, crestLight: 75, webLight: 57, fillLight: 6.6, fillSaturation: 58 }),
    ridge: band(-12, -2, { saturation: 88, crestLight: 78, webLight: 62 }),
  };
}

// Reuse the current path for the halo and core. These bounded strokes
// stay antialiased at the output size without a blur or scratch surface.
export function strokeTouringWire(ctx, hue, { width = 1, alpha = 1, light = 68, glow = 1, saturation = 84 } = {}) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (glow > 0) {
    ctx.strokeStyle = `hsl(${hue} ${Math.min(100, saturation + 12)}% 58% / ${alpha * glow * .07})`;
    ctx.lineWidth = width + 4;
    ctx.stroke();
    ctx.strokeStyle = `hsl(${hue} ${Math.min(100, saturation + 10)}% 62% / ${alpha * glow * .15})`;
    ctx.lineWidth = width + 1.6;
    ctx.stroke();
  }
  ctx.strokeStyle = `hsl(${hue} ${saturation}% ${light}% / ${alpha})`;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.restore();
}

function trace(ctx, points, step, depth) {
  ctx.moveTo(points[0].x, points[0].y + (points[0].shoreY - points[0].y) * depth);
  for (let i = step; i < points.length; i += step) {
    const p = points[i];
    ctx.lineTo(p.x, p.y + (p.shoreY - p.y) * depth);
  }
  const end = points.at(-1);
  ctx.lineTo(end.x, end.y + (end.shoreY - end.y) * depth);
}

export function paintTouringRidgeMesh(ctx, points, {
  alpha, divisions, rows, fill = null, glow = .7,
  crestHue, bodyHue, saturation, crestLight, webLight,
}) {
  if (fill) {
    ctx.beginPath(); trace(ctx, points, 1, 0);
    for (let i = points.length - 1; i >= 0; i--) ctx.lineTo(points[i].x, points[i].shoreY);
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
  }
  const step = Math.max(1, Math.round((points.length - 1) / divisions));
  ctx.beginPath();
  for (let row = 1; row <= rows; row++) trace(ctx, points, step, (row / rows) ** 1.25);
  for (let i = 0; i < points.length - 1; i += step) {
    const left = points[i], right = points[Math.min(i + step, points.length - 1)];
    for (let row = 0; row < rows; row++) {
      const top = (row / rows) ** 1.25, bottom = ((row + 1) / rows) ** 1.25;
      const ly = left.y + (left.shoreY - left.y) * top;
      ctx.moveTo(left.x, ly);
      ctx.lineTo(left.x, left.y + (left.shoreY - left.y) * bottom);
      if ((row + i / step) % 2 === 0) {
        ctx.moveTo(left.x, ly);
        ctx.lineTo(right.x, right.y + (right.shoreY - right.y) * bottom);
      }
    }
  }
  strokeTouringWire(ctx, bodyHue, { width: .68, alpha: alpha * .49, light: webLight, saturation, glow: 0 });
  ctx.beginPath(); trace(ctx, points, 1, 0);
  strokeTouringWire(ctx, crestHue, { width: .95, alpha, light: crestLight, saturation, glow });
}

export function paintTouringRidgePleats(ctx, { crest, pleats }, {
  alpha, reflected = false, crestHue, bodyHue, saturation, crestLight, webLight,
}) {
  ctx.beginPath();
  for (let row = reflected ? 2 : 1; row < pleats[0].length; row++) {
    ctx.moveTo(pleats[0][row].x, pleats[0][row].y);
    for (let i = 1; i < pleats.length; i++) ctx.lineTo(pleats[i][row].x, pleats[i][row].y);
  }
  for (const rib of pleats) {
    ctx.moveTo(rib[0].x, rib[0].y);
    for (let i = 1; i < rib.length; i++) ctx.lineTo(rib[i].x, rib[i].y);
  }
  strokeTouringWire(ctx, bodyHue, { width: .82, alpha: alpha * .70, light: webLight, saturation, glow: 0 });
  ctx.beginPath(); trace(ctx, crest, 1, 0);
  strokeTouringWire(ctx, crestHue, { width: 1.14, alpha, light: crestLight, saturation, glow: reflected ? 0 : .92 });
}
