import { clamp, clamp01, lerp, smoothstep } from '../utils/math.js';

const HOUSEBOAT_MOUTH_M = 15;
const CREEK_MOUTH_PX_PER_METRE = 100;

// Map the survey to a finite side-scrolling stage and relax the river's tight
// clusters toward regular spacing. The skyline takes the inverse mapping.
function bankStations(creeks, length) {
  return [{ source: 0, x: 0 }, ...creeks.map((creek, i) => ({
    source: creek.position,
    x: lerp(creek.position, (i + 1) / (creeks.length + 1), .75) * length,
  })), { source: 1, x: length }];
}

function mapStation(stations, value, from, to) {
  const i = stations.findIndex(station => station[from] > value);
  if (i < 0) return stations.at(-1)[to];
  if (i === 0) return stations[0][to];
  const a = stations[i - 1], b = stations[i];
  return lerp(a[to], b[to], (value - a[from]) / (b[from] - a[from]));
}

function fittedCreeks(creeks, stations, scale) {
  return creeks.map((creek, i) => {
    const center = stations[i + 1].x;
    const spacing = Math.min(center - stations[i].x, stations[i + 2].x - center);
    const kind = creek.widthM >= HOUSEBOAT_MOUTH_M ? 'houseboat' : 'raft';
    const vesselWidth = (kind === 'houseboat' ? 207 : 144) * scale;
    const width = Math.min(spacing * .64, creek.widthM * CREEK_MOUTH_PX_PER_METRE * scale);
    return { name: creek.name, center, width, kind, vesselWidth: Math.min(vesselWidth, width * .81),
      start: center - width / 2, end: center + width / 2 };
  });
}

function fittedSpurs(spurs, names, creeks, stations, pixelsPerMetre, scale) {
  const ridges = [];
  for (const spur of spurs) {
    const center = mapStation(stations, spur.position, 'source', 'x');
    let leftRoom = Infinity, rightRoom = Infinity;
    // Ordered mouths bound each shoulder separately. If the crest is in a
    // mouth, the negative room also rules out that spur.
    for (const creek of creeks) {
      if (creek.end > center) {
        rightRoom = creek.start - center;
        break;
      }
      leftRoom = center - creek.end;
    }
    const halfWidth = clamp(spur.widthM * pixelsPerMetre * .8, 165 * scale, 520 * scale);
    const leftWidth = Math.min(halfWidth, leftRoom * .92);
    const rightWidth = Math.min(halfWidth, rightRoom * .92);
    if (Math.min(leftWidth, rightWidth) < 36 * scale) continue;
    const height = clamp(spur.reliefM * .63, 22, 142) * scale;
    const obstacles = height >= 58 * scale
      ? [{ x: center - leftWidth * .37, width: Math.min(leftWidth * .21, 45 * scale), height: height * .18 }]
      : [];
    if (height > 106 * scale) {
      obstacles.push({ x: center + rightWidth * .31, width: Math.min(rightWidth * .21, 36 * scale), height: height * .12 });
    }
    const label = names.find(label => label.position === spur.position);
    ridges.push({ start: center - leftWidth, end: center + rightWidth, center, height, obstacles,
      name: label?.name, neighbor: label?.neighbor });
  }
  return ridges;
}

function fittedStretches(stretches, stations, exclusions, padding, minimum) {
  const blocked = [...exclusions].sort((a, b) => a.start - b.start);
  return stretches.flatMap(stretch => {
    const end = mapStation(stations, stretch.end, 'source', 'x');
    let start = mapStation(stations, stretch.start, 'source', 'x');
    const open = [];
    for (const feature of blocked) {
      const limit = feature.start - padding;
      if (limit >= end) break;
      const resume = feature.end + padding;
      if (resume <= start) continue;
      if (limit - start >= minimum) open.push({ start, end: limit });
      start = resume;
    }
    if (end - start >= minimum) open.push({ start, end });
    return open;
  });
}

function triangularRise(x, start, peak, end, height) {
  if (x <= start || x >= end) return 0;
  return height * (x < peak ? (x - start) / (peak - start) : (end - x) / (end - peak));
}

export class TouringValleyRoute {
  constructor(valley, durationMs, stageWidth, baseGroundY) {
    this.durationMs = durationMs;
    this.scale = stageWidth / 1280;
    this.baseGroundY = baseGroundY;
    this.length = clamp(valley.routeLengthM * .8, 12_000, 34_000) * this.scale;
    const pixelsPerMetre = this.length / valley.routeLengthM;
    this.stations = bankStations(valley.creeks, this.length);
    this.creeks = fittedCreeks(valley.creeks, this.stations, this.scale);
    for (const [i, creek] of this.creeks.entries()) {
      const previous = this.creeks[i - 1];
      const next = this.creeks[i + 1];
      creek.approach = creek.start - Math.min(800 * this.scale, (creek.start - (previous?.end ?? 0)) * .47);
      creek.departure = creek.end + Math.min(540 * this.scale, ((next?.start ?? this.length) - creek.end) * .47);
    }
    const { spurs: names = [], fields = [], narrows = [] } = valley.features ?? {};
    this.ridges = fittedSpurs(valley.spurs, names, this.creeks, this.stations, pixelsPerMetre, this.scale);
    this.landmarks = [
      ...this.creeks.map(({ name, center }) => ({ kind: 'creek', name, center })),
      ...this.ridges.filter(ridge => ridge.name).map(({ name, center, neighbor }) => ({ kind: 'ridge', name, center, neighbor })),
    ].sort((a, b) => a.center - b.center);
    this.fields = fittedStretches(fields, this.stations, [...this.creeks, ...this.ridges], 64 * this.scale, 170 * this.scale);
    this.narrows = narrows.map(({ start, end }) => ({
      start: mapStation(this.stations, start, 'source', 'x'),
      end: mapStation(this.stations, end, 'source', 'x'),
    }));
    this.knots = [...new Set(this.ridges.flatMap(ridge => [ridge.start, ridge.center, ridge.end,
      ...ridge.obstacles.flatMap(o => [o.x - o.width / 2, o.x, o.x + o.width / 2])]))].sort((a, b) => a - b);
  }

  travelAt(timeMs) { return this.length * clamp01(timeMs / this.durationMs); }

  progressAt(worldX) { return mapStation(this.stations, worldX, 'x', 'source'); }

  features(left, right) {
    const intersects = feature => feature.start < right && feature.end > left;
    return { creeks: this.creeks.filter(intersects), ridges: this.ridges.filter(intersects),
      fields: this.fields.filter(intersects), narrows: this.narrows.filter(intersects) };
  }

  heightAt(worldX) {
    let rise = 0;
    for (const ridge of this.ridges) {
      if (worldX <= ridge.start || worldX >= ridge.end) continue;
      rise += triangularRise(worldX, ridge.start, ridge.center, ridge.end, ridge.height);
      for (const obstacle of ridge.obstacles) {
        rise += triangularRise(worldX, obstacle.x - obstacle.width / 2, obstacle.x,
          obstacle.x + obstacle.width / 2, obstacle.height);
      }
    }
    return this.baseGroundY - rise;
  }

  supportPoints(left, right) {
    return [left, ...this.knots.filter(x => x > left && x < right), right].map(x => ({ x, y: this.heightAt(x) }));
  }

  // While on foot, roaming is bounded to the connected dry bank the
  // camera is passing. The only way through a mouth is the boat sequence.
  dryBankX(worldX, targetX) {
    let left = -Infinity, right = Infinity;
    for (const creek of this.creeks) {
      if (worldX < creek.start) { right = creek.start - 12 * this.scale; break; }
      left = creek.end + 12 * this.scale;
    }
    return clamp(targetX, left, right);
  }

  crossingAt(worldX, timeMs, originX) {
    const creek = this.creeks.find(c => worldX >= c.approach && worldX <= c.departure);
    if (!creek) return null;
    const { start, end, vesselWidth: width, kind } = creek;
    const ramp = Math.min(112 * this.scale, (start - creek.approach) * .57, (creek.departure - end) * .57);
    const dockLead = ramp * .14;
    const depart = start - dockLead, arrive = end + dockLead;
    const progress = clamp01((worldX - depart) / (arrive - depart));
    const vesselX = lerp(start + width * .32, end - width * .32, smoothstep(0, 1, progress));
    const waterY = this.baseGroundY + 52 * this.scale;
    const deckY = waterY - (kind === 'houseboat' ? 19 : 12) * this.scale
      + Math.sin(timeMs * .004 + creek.center) * 2.4 * this.scale;
    return { creek, kind, width, worldX, originX, x: vesselX - worldX + originX, waterY, deckY, progress,
      board: start - ramp, depart, arrive, leave: end + ramp };
  }

  // This is sampled again at the displayed scroll position so both feet and
  // the vessel stay together between fixed simulation ticks.
  riderAt(crossing, seat, normalX, normalLift) {
    const { creek, worldX, originX, x, width, deckY, board, depart, arrive, leave } = crossing;
    const { start, end, approach, departure } = creek;
    const screenX = routeX => routeX - worldX + originX;
    const waitX = start - (seat > 0 ? 19 : 91) * this.scale;
    const exitX = end + (seat > 0 ? 91 : 19) * this.scale;
    const seatX = x + seat * width * .29;
    if (worldX < board || worldX >= leave) {
      const before = worldX < board;
      const formation = before ? smoothstep(approach, board, worldX) : 1 - smoothstep(leave, departure, worldX);
      const landX = this.dryBankX(worldX, lerp(normalX + worldX - originX, before ? waitX : exitX, formation));
      return { x: screenX(landX), y: this.heightAt(landX), lift: normalLift * (1 - formation) };
    }
    if (worldX >= depart && worldX <= arrive) return { x: seatX, y: deckY, lift: 0 };

    const boarding = worldX < depart;
    const u = boarding ? clamp01((worldX - board) / (depart - board)) : 1 - clamp01((worldX - arrive) / (leave - arrive));
    const landX = boarding ? waitX : exitX;
    const arc = 4 * u * (1 - u);
    const xAt = lerp(screenX(landX), seatX, smoothstep(0, 1, u));
    const y = lerp(this.heightAt(landX), deckY, u);
    const bankX = xAt + worldX - originX;
    const bankClearance = bankX <= start || bankX >= end ? y - this.heightAt(bankX) : 0;
    return { x: xAt, y, lift: Math.max(bankClearance, arc * (seat > 0 ? 90 : 84) * this.scale) };
  }
}
