import { clamp01, mulberry32 } from '../utils/math.js';
import { glyphTracePath, layoutTextPath } from './LyricGlyph.js';

const PERIOD_MS = 96000;
const WINDOW_MS = 18000;
const PHRASES = ['LISTEN CLOSER', 'WE ARE HERE', 'KEEP GOING'];
const SYMBOLS = ['wave', 'infinity', 'heart'];
// Recognizable artist arrangements, not celestial coordinates or an astronomy
// chart. Short local links leave the sky open instead of triangulating it.
const FIGURES = [
  { name: 'dipper', cx: .16, cy: .20, width: .16, height: .10,
    points: [[-.5, -.15], [-.27, -.35], [-.03, -.20], [.18, .08], [.45, 0], [.40, .40], [.13, .35]],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]] },
  { name: 'cassiopeia', cx: .50, cy: .16, width: .16, height: .08,
    points: [[-.5, -.35], [-.28, .45], [0, -.15], [.23, .35], [.5, -.45]],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4]] },
  { name: 'orion', cx: .83, cy: .218, width: .10, height: .14,
    points: [[-.40, -.45], [.35, -.50], [-.15, -.04], [0, 0], [.15, .05], [-.35, .50], [.43, .45]],
    edges: [[0, 2], [1, 4], [2, 3], [3, 4], [2, 5], [4, 6]] },
];

function compile(path, random) {
  const nodes = [], edges = [], known = new Map();
  let previous = null;
  for (const p of path) {
    const key = `${p.x}:${p.y}`;
    let index = known.get(key);
    if (index == null) {
      index = nodes.length; known.set(key, index);
      nodes.push({ x: p.x + (random() - .5) * .008,
        y: p.y + .012 * Math.sin(p.x * 4.7) + (random() - .5) * .008,
        weight: random(), phase: random() * Math.PI * 2 });
    }
    if (previous != null && !p.gap && previous !== index) edges.push([previous, index]);
    previous = index;
  }
  return { nodes, edges };
}

function reveal(phase) {
  return Math.min(clamp01(phase / .16), clamp01((1 - phase) / .24));
}

export class TouringSkyMessages {
  constructor(seed = 315) {
    const random = mulberry32(((seed >>> 0) ^ 0x517ac0de) >>> 0);
    this.firstStartMs = 16000 + Math.floor(random() * 18000);
    const phraseOffset = Math.floor(random() * PHRASES.length);
    this.windows = Array.from({ length: 12 }, (_, index) => {
      const phrase = index % 3 === 0 ? PHRASES[(phraseOffset + index / 3) % PHRASES.length] : null;
      const symbol = phrase ? null : SYMBOLS[(index + phraseOffset) % SYMBOLS.length];
      return { phrase, symbol,
        cx: phrase ? (index % 2 ? .755 : .245) : (index % 2 ? .66 : .34),
        cy: phrase ? .112 + random() * .012 : .205 + random() * .008,
        ...compile(phrase ? layoutTextPath(phrase) : glyphTracePath(symbol), random) };
    });
    this.figures = FIGURES.map(figure => ({ ...figure,
      cx: figure.cx + (random() - .5) * .012, cy: figure.cy + (random() - .5) * .012,
      nodes: figure.points.map(([x, y]) => ({ x, y, weight: random(), phase: random() * Math.PI * 2 })) }));
  }

  stateAt(timeMs) {
    if (!Number.isFinite(timeMs) || timeMs < this.firstStartMs) return { active: false };
    const elapsed = timeMs - this.firstStartMs;
    const index = Math.floor(elapsed / PERIOD_MS), local = elapsed - index * PERIOD_MS;
    if (local >= WINDOW_MS) return { active: false };
    const window = this.windows[index % this.windows.length];
    return { active: true, index, startMs: this.firstStartMs + index * PERIOD_MS,
      phase: local / WINDOW_MS, phrase: window.phrase, symbol: window.symbol, cx: window.cx, cy: window.cy };
  }

  draw(ctx, viewport, { timeMs = 0, night = 1, melody = 0, opacity = 1, hue = null } = {}) {
    const state = this.stateAt(timeMs);
    const diagnostic = { active: state.active, phrase: state.phrase || null, symbol: state.symbol || null,
      constellations: 0, constellationStars: 0, points: 0, segments: 0, extraCanvasBytes: 0 };
    if (!(viewport?.width > 0 && viewport?.height > 0) || !ctx) return diagnostic;
    const w = viewport.width, h = viewport.height, scale = h / 720;
    const dark = clamp01(night), visibility = clamp01(opacity) * (.07 + .93 * dark);
    if (visibility < .005) return diagnostic;
    const time = Number.isFinite(timeMs) ? timeMs / 1000 : 0;
    ctx.save();
    try {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = hue === null ? '#b6ccdf' : `hsl(${hue} 76% 72%)`;
      ctx.fillStyle = hue === null ? '#e2eaf0' : `hsl(${hue} 85% 85%)`;
      ctx.lineWidth = Math.max(.35, .45 * scale);
      ctx.globalAlpha = .10 * visibility;
      ctx.beginPath();
      for (const figure of this.figures) {
        for (const [a, b] of figure.edges) {
          ctx.moveTo((figure.cx + figure.nodes[a].x * figure.width) * w,
            (figure.cy + figure.nodes[a].y * figure.height) * h);
          ctx.lineTo((figure.cx + figure.nodes[b].x * figure.width) * w,
            (figure.cy + figure.nodes[b].y * figure.height) * h);
        }
      }
      ctx.stroke();
      for (let bucket = 0; bucket < 3; bucket++) {
        ctx.beginPath();
        ctx.globalAlpha = (.34 + bucket * .18) * visibility;
        for (const figure of this.figures) for (const node of figure.nodes) {
          if (Math.min(2, Math.floor(node.weight * 3)) !== bucket) continue;
          const radius = (1 + .65 * node.weight + .12 * Math.sin(time * .7 + node.phase)) * scale;
          const x = (figure.cx + node.x * figure.width) * w, y = (figure.cy + node.y * figure.height) * h;
          ctx.moveTo(x + radius, y); ctx.arc(x, y, radius, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      diagnostic.constellations = this.figures.length;
      diagnostic.constellationStars = this.figures.reduce((count, figure) => count + figure.nodes.length, 0);
      if (!state.active) return diagnostic;
      const window = this.windows[state.index % this.windows.length];
      const envelope = reveal(state.phase), pulse = .9 + .1 * clamp01(melody);
      const halfWidth = window.phrase ? Math.min(w * .145, h * .29) : Math.min(w * .048, h * .085);
      const xAt = node => window.cx * w + node.x * halfWidth;
      const yAt = node => window.cy * h + node.y * halfWidth * (window.phrase ? 1.55 : .85);
      const nodeCount = Math.min(window.nodes.length, Math.ceil(window.nodes.length * clamp01(state.phase / .23)));
      const edgeCount = Math.min(window.edges.length, Math.floor(window.edges.length * clamp01((state.phase - .15) / .4)));
      ctx.globalAlpha = .15 * visibility * envelope * pulse;
      ctx.lineWidth = Math.max(.3, .42 * scale);
      ctx.beginPath();
      for (let i = 0; i < edgeCount; i++) {
        const [a, b] = window.edges[i];
        if (a >= nodeCount || b >= nodeCount) continue;
        ctx.moveTo(xAt(window.nodes[a]), yAt(window.nodes[a]));
        ctx.lineTo(xAt(window.nodes[b]), yAt(window.nodes[b]));
        diagnostic.segments++;
      }
      ctx.stroke();
      for (let bucket = 0; bucket < 3; bucket++) {
        ctx.beginPath(); ctx.globalAlpha = (.26 + .13 * bucket) * visibility * envelope * pulse;
        for (let i = 0; i < nodeCount; i++) {
          const node = window.nodes[i];
          if (Math.min(2, Math.floor(node.weight * 3)) !== bucket) continue;
          const radius = (.75 + .6 * node.weight + .10 * Math.sin(time * .9 + node.phase)) * scale;
          const x = xAt(node), y = yAt(node);
          ctx.moveTo(x + radius, y); ctx.arc(x, y, radius, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      diagnostic.points = nodeCount;
    } finally { ctx.restore(); }
    return diagnostic;
  }
}
