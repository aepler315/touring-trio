// Finite drawing geometry, independent of decorative trail age/frame sampling.
// Closed recipes traverse their actual period; the Thomas trace stays open.
export const SKY_DRAWING_MAX_POINTS = 2049;
const TAU = Math.PI * 2;
const gcd = (a, b) => b ? gcd(b, a % b) : Math.abs(a);

export function skyFigurePeriod(recipe) {
  const rate = recipe.rate ?? 1.6;
  if (recipe.kind === 'thomas') return null;
  if (recipe.kind === 'lyricText' || recipe.kind === 'lyricGlyph') return 3.2 * .82;
  if (recipe.kind === 'hypotrochoid') return TAU * (recipe.r ?? 3) / gcd(recipe.R ?? 5, recipe.r ?? 3) / (.55 * rate);
  if (recipe.kind === 'spiral') return TAU * (recipe.turns ?? 3) / rate;
  if (recipe.kind === 'superformula' && (recipe.m ?? 6) % 2) return TAU * 2 / rate;
  return TAU / rate;
}

export function buildSkyDrawing(recipe, pointAt, station, radius, time0 = 0) {
  const period = skyFigurePeriod(recipe);
  if (period == null) return null;
  const authored = recipe.kind === 'lyricText' || recipe.kind === 'lyricGlyph';
  const anchors = authored ? recipe.textPath || [] : Array.from({ length: 1025 }, (_, i) => pointAt(time0 + period * i / 1024));
  if (anchors.length < 2 || anchors.length > SKY_DRAWING_MAX_POINTS) return null;
  // Some superformula lobes exceed the nominal unit radius. Fit the entire
  // figure uniformly into the radius used by station placement; clipping
  // individual points would deform the curve and leave unfinished edges.
  let extent = 1;
  for (const p of anchors) extent = Math.max(extent, Math.abs(p.x), Math.abs(p.y));
  const fittedRadius = radius / extent;
  const stroke = [];
  for (let i = 0; i < anchors.length; i++) {
    const b = { x: station.x + anchors[i].x * fittedRadius, y: station.y + anchors[i].y * fittedRadius, gap: i === 0 || !!anchors[i].gap };
    const a = stroke.at(-1);
    // Dense curve samples rarely need subdivision; authored straight strokes
    // do. Reserve space for every remaining authored endpoint and pen lift.
    const room = SKY_DRAWING_MAX_POINTS - stroke.length - (anchors.length - i);
    const steps = a && !b.gap ? Math.min(1 + Math.max(0, room), Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 12))) : 1;
    for (let j = 1; j < steps; j++) stroke.push({ x: a.x + (b.x - a.x) * j / steps, y: a.y + (b.y - a.y) * j / steps, gap: false });
    stroke.push(b);
  }
  const lengths = [0];
  for (let i = 1; i < stroke.length; i++) lengths.push(lengths.at(-1) + Math.hypot(stroke[i].x - stroke[i - 1].x, stroke[i].y - stroke[i - 1].y));
  return { stroke, lengths, length: lengths.at(-1) };
}

// Arc-length pacing follows the whole source path once. Explicit lifts consume
// travel time but never become ink, even when the lift is only a few pixels.
export function skyDrawingPosition(drawing, progress) {
  const { stroke, lengths, length } = drawing;
  const distance = Math.max(0, Math.min(1, progress)) * length;
  let lo = 0, hi = stroke.length - 1;
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (lengths[mid] <= distance) lo = mid; else hi = mid - 1; }
  const a = stroke[lo], b = stroke[Math.min(lo + 1, stroke.length - 1)];
  const span = lengths[Math.min(lo + 1, lengths.length - 1)] - lengths[lo];
  const u = span > 0 ? (distance - lengths[lo]) / span : 0;
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, count: lo + 1, gap: u > 0 && !!b.gap };
}
