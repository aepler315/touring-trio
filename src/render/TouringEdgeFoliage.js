import { lerp } from '../utils/math.js';
import { strokeTouringWire } from './TouringWireframe.js';

function taperedBranch(points) {
  const sides = [[], []];
  for (const [i, [x, y, radius]] of points.entries()) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], scale = radius / Math.hypot(dx, dy);
    sides[0].push([x - dy * scale, y + dx * scale]);
    sides[1].push([x + dy * scale, y - dx * scale]);
  }
  return sides[0].concat(sides[1].reverse());
}

function leafAt(x, y, angle, length, detail) {
  const dx = Math.cos(angle) * length, dy = Math.sin(angle) * length;
  const base = [x, y], tip = [x + dx, y + dy];
  const left = [x + .43 * dx - .22 * dy, y + .43 * dy + .22 * dx];
  const right = [x + .57 * dx + .16 * dy, y + .57 * dy - .16 * dx];
  const vein = [x + .5 * dx, y + .5 * dy];
  return { blade: [base, left, tip, right], veins: [[base, tip], [left, vein, right]], detail };
}

function makeBough(side, height, stem, forks, leafSize) {
  const branches = [stem, ...forks.map(([node, x, y, tipX, tipY]) => {
    const [startX, startY, radius] = stem[node];
    return [[startX, startY, radius * .53], [x, y, radius * .29], [tipX, tipY, 0]];
  })];
  const leaves = branches.flatMap((branch, i) => {
    const a = branch.at(-2), b = branch.at(-1);
    const heading = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const length = leafSize * (1 + .16 * Math.sin(i * 4.3));
    return [[.32, -.91, .88, true], [.42, 1.24, 1.15, false], [.63, -1.13, 1.03, false],
      [.79, .82, .78, true], [1, .19, .96, false]].map(([t, turn, size, detail]) =>
      leafAt(lerp(a[0], b[0], t), lerp(a[1], b[1], t), heading + turn, length * size, detail));
  });
  return { side, height, branches: branches.map(taperedBranch), leaves };
}

const BOUGHS = [
  makeBough(1, .059, [[-29, -2, 12], [30, 10, 8.5], [73, 31, 6.5], [114, 37, 4.6],
    [157, 57, 2.8], [211, 55, 0]], [[1, 49, 47, 61, 61], [2, 91, 17, 124, 12],
    [3, 129, 64, 150, 89], [4, 175, 45, 189, 25], [4, 180, 76, 197, 82]], 24),
  makeBough(-1, .120, [[-32, -44, 14], [21, -13, 10], [59, 17, 6.3], [105, 24, 4.7],
    [146, 54, 2.3], [191, 65, 0]], [[1, 37, 24, 42, 55], [2, 73, -1, 103, -12],
    [3, 124, 20, 151, 25], [4, 157, 72, 168, 96]], 25),
  makeBough(1, .49, [[-26, 27, 7], [18, 6, 4.2], [42, -5, 2.2], [67, -27, 0]],
    [[1, 26, 21, 47, 20], [2, 56, -4, 75, -7]], 18),
  makeBough(-1, .575, [[-27, 32, 9], [23, 7, 6.2], [48, -21, 3.2], [69, -33, 1.6], [94, -57, 0]],
    [[1, 45, 12, 64, 2], [2, 50, -40, 60, -62], [3, 87, -35, 103, -38]], 19),
];

// Paths use stage coordinates under the output transform. A cover fit can
// crop the authored stage, so roots start beyond the actual visible edges.
export function paintTouringEdgeFoliage(ctx, stage, fit, { hue, seed = 0, timeMs = 0, worldX = 0, quality = 0 }) {
  const left = Math.max(0, -(fit.x || 0) / (fit.scale || 1));
  const top = Math.max(0, -(fit.y || 0) / (fit.scale || 1));
  const width = stage.width - 2 * left, height = stage.height - 2 * top;
  const scale = Math.min(width / 1280, height / 720);
  const phase = (seed >>> 0) % 751 * .013;
  const placements = BOUGHS.map(({ side, height: at, branches, leaves }, i) => {
    const drift = Math.sin(worldX / 760 + phase + i * 1.93);
    const x = (side > 0 ? left : left + width) + side * 6 * scale * drift;
    const y = top + at * height + 9 * scale * drift;
    const sway = scale * .023 * Math.sin(timeMs / 1440 + phase + i * 2.26);
    return { branches, leaves, x, y, sway, xScale: side * scale };
  });
  const trace = (points, { x, y, sway, xScale }, closed) => {
    const [startX, startY] = points[0];
    ctx.moveTo(x + xScale * startX, y + scale * startY + sway * startX);
    for (let i = 1; i < points.length; i++) {
      const [px, py] = points[i];
      ctx.lineTo(x + xScale * px, y + scale * py + sway * px);
    }
    if (closed) ctx.closePath();
  };
  const visible = leaf => quality < 4 || !leaf.detail;
  ctx.save();
  try {
    ctx.beginPath();
    for (const bough of placements) {
      for (const branch of bough.branches) trace(branch, bough, true);
    }
    ctx.fillStyle = `hsl(${hue + 5} 44% 8% / .96)`; ctx.fill();
    strokeTouringWire(ctx, hue + 5, { width: 1.15, alpha: .63, light: 62, glow: 0 });
    ctx.beginPath();
    for (const bough of placements) {
      for (const leaf of bough.leaves) if (visible(leaf)) trace(leaf.blade, bough, true);
    }
    ctx.fillStyle = `hsl(${hue - 14} 47% 14% / .93)`; ctx.fill();
    strokeTouringWire(ctx, hue - 14, { width: .9, alpha: .63, light: 68, glow: 0 });
    ctx.beginPath();
    for (const bough of placements) {
      for (const leaf of bough.leaves) {
        if (visible(leaf)) for (const vein of leaf.veins) trace(vein, bough, false);
      }
    }
    strokeTouringWire(ctx, hue - 8, { width: .6, alpha: .40, light: 70, glow: 0 });
  } finally { ctx.restore(); }
}
