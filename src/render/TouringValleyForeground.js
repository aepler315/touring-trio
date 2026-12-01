import { clamp, hashSeed } from '../utils/math.js';

export function valleyCreekFlare(width) {
  return clamp(width * .11, 12, 44);
}

export function paintValleyCreek(ctx, { start, end, bottom, startY, endY, flare, timeMs, quality, color }) {
  ctx.save();
  try {
    ctx.beginPath();
    ctx.moveTo(start, startY); ctx.lineTo(end, endY);
    ctx.lineTo(end + flare, bottom); ctx.lineTo(start - flare, bottom); ctx.closePath();
    ctx.clip();
    const mouthY = (startY + endY) / 2;
    const water = ctx.createLinearGradient(0, mouthY, 0, bottom);
    // The incoming current is darker than the river beyond it. Let those
    // wider river reflections remain visible through the mouth and the wake.
    water.addColorStop(0, `${color('#355e68', '#182d43')}28`);
    water.addColorStop(.55, `${color('#376470', '#203a4e')}ba`);
    water.addColorStop(1, `${color('#203e51', '#102136')}ed`);
    ctx.fillStyle = water; ctx.fill();

    const rows = quality < 4 ? 10 : 5;
    const width = end - start;
    const t = timeMs / 1000;
    ctx.beginPath();
    for (let i = 0; i < rows; i++) {
      const depth = (i * .617 + t * .22) % 1;
      const across = (i * .389 + .15) % 1;
      const x = start + across * width + (across * 2 - 1) * depth * flare;
      const y = mouthY + depth * (bottom - mouthY);
      const length = Math.min(58, width * .23) * (.45 + depth * .55);
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + length * .52, y - 2 - depth, x + length, y + 1);
    }
    ctx.strokeStyle = `${color('#a9ced0', '#647f9c')}55`;
    ctx.lineWidth = 1.25; ctx.stroke();
  } finally { ctx.restore(); }
}

export function paintValleyTrees(ctx, ridge, { w, surface, toScreen, quality, color }) {
  const width = ridge.end - ridge.start;
  const count = clamp(Math.round(width / 24), 4, 72);
  const stride = quality < 4 ? 1 : 2;
  // Two stands, with the nearer stand set just below the contact edge. Index
  // both in world space so their density and placement survive seek and pan.
  for (let stand = 0; stand < 2; stand++) {
    const fill = stand === 0 ? color('#32564d', '#1a333c') : color('#243f38', '#142a32');
    const light = stand === 0 ? color('#578074', '#2f5260') : color('#496b58', '#294451');
    ctx.beginPath();
    const trees = [];
    for (let i = stand; i < count; i += stride) {
      const seed = hashSeed(Math.round(ridge.center) + i + stand * 2957);
      const at = (i + .28 + (seed & 31) / 72) / count;
      const x = toScreen(ridge.start + at * width);
      if (x < -40 || x > w + 40) continue;
      const edge = Math.min(1, Math.sin(Math.PI * at) * 2.7);
      const h = (23 + ridge.height * .29 + ((seed >>> 5) & 31)) * (.53 + .47 * edge) * (.77 + .23 * stand);
      const y = surface(x) + (stand ? 3 : -1);
      const radius = h * (.17 + ((seed >>> 10) & 7) * .009);
      trees.push({ x, y, h, radius });
      ctx.moveTo(x, y - h);
      ctx.lineTo(x + radius * .56, y - h * .61); ctx.lineTo(x + radius * .27, y - h * .63);
      ctx.lineTo(x + radius * .82, y - h * .37); ctx.lineTo(x + radius * .45, y - h * .39);
      ctx.lineTo(x + radius, y - h * .14); ctx.lineTo(x + 1.5, y - h * .18);
      ctx.lineTo(x + 1.5, y); ctx.lineTo(x - 1.5, y); ctx.lineTo(x - 1.5, y - h * .18);
      ctx.lineTo(x - radius, y - h * .13); ctx.lineTo(x - radius * .43, y - h * .4);
      ctx.lineTo(x - radius * .78, y - h * .37); ctx.lineTo(x - radius * .27, y - h * .65);
      ctx.lineTo(x - radius * .56, y - h * .6); ctx.closePath();
    }
    ctx.fillStyle = fill; ctx.fill();
    ctx.beginPath();
    for (const { x, y, h, radius } of trees) {
      ctx.moveTo(x, y - h); ctx.lineTo(x - radius * .56, y - h * .6);
      ctx.moveTo(x - radius * .27, y - h * .65); ctx.lineTo(x - radius * .78, y - h * .37);
      ctx.moveTo(x - radius * .43, y - h * .4); ctx.lineTo(x - radius, y - h * .13);
    }
    ctx.strokeStyle = light; ctx.lineWidth = .86; ctx.stroke();
  }
}

export function paintValleyRock(ctx, contour, height, color) {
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
  ctx.fillStyle = color('#626a62', '#3d4f54'); ctx.fill();
  ctx.strokeStyle = color('#a1b0a0', '#6b8c98'); ctx.lineWidth = 1.3; ctx.stroke();
  ctx.beginPath();
  const top = contour.reduce((a, b) => a.y <= b.y ? a : b);
  ctx.moveTo(top.x, top.y); ctx.lineTo(first.x + width * .62, ledgeY - height * .14);
  ctx.lineTo(first.x + width * .47, ledgeY + height * .37);
  ctx.moveTo(first.x + width * .62, ledgeY - height * .14); ctx.lineTo(last.x, last.y);
  ctx.strokeStyle = color('#374e47', '#1d353e'); ctx.lineWidth = 1.05; ctx.stroke();
}

export function paintValleyBankDetail(ctx, { left, right, worldOffset, surface, color, detailed }) {
  const stride = detailed ? 43 : 86;
  ctx.beginPath();
  for (let tile = Math.ceil((left + worldOffset) / stride); tile * stride - worldOffset < right; tile++) {
    const seed = hashSeed(tile);
    const x = tile * stride - worldOffset + (seed & 15);
    if (x - 11 < left || x + 11 > right) continue;
    const y = surface(x);
    if (seed & 16) {
      ctx.moveTo(x - 4, y + 1); ctx.lineTo(x - 7, y - 6); ctx.lineTo(x + 1, y + 1);
      ctx.lineTo(x + 3, y - 9); ctx.lineTo(x + 4, y + 1);
      ctx.lineTo(x + 9, y - 4); ctx.lineTo(x + 6, y + 3); ctx.closePath();
    } else {
      const nearY = y + 8 + ((seed >>> 6) & 7);
      const h = 2 + ((seed >>> 7) & 3);
      ctx.moveTo(x - 9, nearY); ctx.lineTo(x - 4, nearY - h); ctx.lineTo(x + 3, nearY - h);
      ctx.lineTo(x + 10, nearY); ctx.lineTo(x + 2, nearY + 2); ctx.closePath();
    }
  }
  ctx.fillStyle = color('#596b51', '#304944'); ctx.fill();
}

function vesselProfile(ctx, x, y, width, keel, houseboat, color, reflected) {
  const poly = (points, style) => {
    ctx.beginPath();
    for (let i = 0; i < points.length; i++) {
      const [px, py] = points[i];
      if (i === 0) ctx.moveTo(x + px * width, y + py);
      else ctx.lineTo(x + px * width, y + py);
    }
    ctx.closePath(); ctx.fillStyle = style; ctx.fill();
  };
  const wood = color('#947055', '#5a5050');
  const hull = houseboat ? color('#557970', '#345567') : wood;
  poly([[-.50, 0], [.5, 0], [.44, keel], [-.39, keel]], hull);
  if (houseboat) {
    const cabin = color('#ddd0a4', '#7b8182');
    poly([[-.16, 0], [-.16, -33], [.087, -33], [.157, -27], [.157, 0]], cabin);
    poly([[-.19, -33], [-.13, -41], [.058, -43], [.17, -33], [.178, -31], [-.18, -31]], hull);
    if (!reflected) {
      const window = color('#33535b', '#253849');
      poly([[-.132, -25], [-.04, -25], [-.04, -11], [-.132, -11]], window);
      poly([[-.012, -25], [.071, -25], [.125, -21], [.125, -11], [-.012, -11]], window);
      poly([[.17, -3], [.43, -3], [.45, -1], [.17, -1]], color('#b4bda8', '#7f919a'));
      poly([[-.484, 3], [.487, 3], [.478, 6], [-.466, 6]], color('#9bbbaf', '#648b9b'));
      poly([[-.391, keel - 4], [.451, keel - 4], [.44, keel], [-.39, keel]], color('#365853', '#223e4b'));
      ctx.beginPath();
      for (const rail of [-.435, -.338, -.203, .182, .31, .432]) {
        ctx.moveTo(x + rail * width, y); ctx.lineTo(x + rail * width, y - 9);
      }
      ctx.moveTo(x - width * .435, y - 9); ctx.lineTo(x - width * .203, y - 9);
      ctx.moveTo(x + width * .182, y - 9); ctx.lineTo(x + width * .432, y - 9);
      ctx.strokeStyle = color('#aebcbc', '#617e93'); ctx.lineWidth = 1; ctx.stroke();
    }
  } else if (!reflected) {
    poly([[-.49, 1], [.48, 1], [.46, 5], [-.45, 5]], color('#c39564', '#79675d'));
    poly([[.42, 3], [.485, 3], [.465, 7], [.403, 7]], color('#bb865b', '#8d7260'));
    poly([[.392, 8], [.46, 8], [.44, 12], [.374, 12]], color('#ae744c', '#79605a'));
    ctx.beginPath();
    for (const plank of [5, 8, 11]) {
      if (plank >= keel) break;
      ctx.moveTo(x - width * (.48 - plank * .007), y + plank);
      ctx.lineTo(x + width * (.49 - plank * .005), y + plank);
    }
    for (const strap of [-.29, .22]) {
      ctx.moveTo(x + width * strap, y - 1);
      ctx.lineTo(x + width * (strap + .012), y + keel);
      ctx.lineTo(x + width * (strap + .03), y + keel);
    }
    ctx.strokeStyle = color('#664636', '#46393d'); ctx.lineWidth = 1.6; ctx.stroke();
  }
  if (!reflected) {
    ctx.beginPath();
    ctx.moveTo(x - width * .50, y); ctx.lineTo(x + width * .5, y);
    ctx.strokeStyle = color('#ded2ab', '#9c9c92'); ctx.lineWidth = 1.6; ctx.stroke();
  }
}

export function paintValleyVessel(ctx, { kind, x, waterY, width, deckY = waterY - 12 }, color) {
  const keel = Math.max(4, waterY - deckY + 2);
  const houseboat = kind === 'houseboat';
  // Mirror just the vessel's silhouette so the water pass still reads only
  // the completed background, never a performer or stale foreground frame.
  ctx.save();
  try {
    ctx.translate(x, waterY); ctx.scale(1, -.56);
    ctx.globalAlpha = .25;
    vesselProfile(ctx, 0, deckY - waterY, width, keel, houseboat, color, true);
  } finally { ctx.restore(); }
  ctx.beginPath();
  ctx.moveTo(x - width * .66, waterY + 9); ctx.quadraticCurveTo(x - width * .28, waterY + 15, x + width * .43, waterY + 6);
  ctx.moveTo(x - width * .81, waterY + 17); ctx.quadraticCurveTo(x - width * .41, waterY + 21, x + width * .10, waterY + 15);
  ctx.strokeStyle = `${color('#bed6d1', '#668094')}9c`; ctx.lineWidth = 1.25; ctx.stroke();
  vesselProfile(ctx, x, deckY, width, keel, houseboat, color, false);
}
