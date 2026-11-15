// Bounded, muted production SkyVoyage + BiomeManager.drawDeepSky evidence.
// Canonical diagnostic recipes are forced; this is not whole-app/audio/FPS evidence.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshotSource, serveSnapshot, sha256 } from './lib/visual-evaluation-server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function drawingReviewProblems(run) {
  const problems = [...(run.errors || [])];
  if ((run.externalRequests || []).length) problems.push('unexpected external requests');
  if (run.cases?.length !== 3 || new Set(run.cases.map(c => c.id)).size !== 3) problems.push('expected three diagnostic figures');
  for (const figure of run.cases || []) {
    if (!figure.repeatMatch) problems.push(`${figure.id}: rebuilt fixed-clock pixels changed`);
    if (figure.frames?.length !== 4 || new Set(figure.frames.map(f => f.phase)).size !== 4) problems.push(`${figure.id}: missing lifecycle image`);
    for (const frame of figure.frames || []) {
      if (frame.extraCanvasAllocations !== 0) problems.push(`${figure.id}: production painter allocated another canvas`);
      if (frame.operations?.getImageData || frame.operations?.putImageData) problems.push(`${figure.id}: production painter read back pixels`);
      if (frame.fakePenJoins) problems.push(`${figure.id}: intentional pen lift became ink`);
      if (run.mode === 'target' && frame.plannedStrokePoints > 2049) problems.push(`${figure.id}: unbounded active drawing`);
    }
    if (run.mode !== 'target') continue; // Before is evidence of the original failure.
    if (!figure.completed?.strokePoints || figure.completed.strokePoints > 2049) problems.push(`${figure.id}: missing or unbounded retained stroke`);
    if (!figure.completed?.authoredEndpointsPresent) problems.push(`${figure.id}: missing authored stroke endpoints`);
    if (figure.closed && (!Number.isFinite(figure.completed?.closurePx) || figure.completed.closurePx > .01)) problems.push(`${figure.id}: closed figure was abandoned before returning`);
    if (figure.frames.find(f => f.phase === 'atlas')?.retainedStrokePoints !== figure.completed?.strokePoints) problems.push(`${figure.id}: atlas lost the completed stroke`);
  }
  return problems;
}

function argumentsFor(argv) {
  const args = { source: root };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].slice(2);
    if (!['out', 'source', 'before', 'browser'].includes(key) || !argv[i + 1]) throw Error(`invalid argument ${argv[i]}`);
    args[key] = argv[++i];
  }
  if (!args.out) throw Error('--out NEW_DIRECTORY is required');
  return args;
}

async function capture(browser, source, mode, out) {
  const snapshot = await snapshotSource(path.resolve(source));
  snapshot.files.set('/drawing-review.html', Buffer.from('<!doctype html><meta charset="utf-8"><title>Sky drawing probe</title><body style="margin:0;background:#071526"></body>'));
  const server = await serveSnapshot(snapshot);
  const run = { mode, source: path.resolve(source), sourceDigest: snapshot.digest,
    errors: [], externalRequests: [], cases: [] };
  let context;
  try {
    context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    const origin = new URL(server.url).origin;
    await context.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.origin === origin || ['blob:', 'data:'].includes(u.protocol)) return route.continue();
      run.externalRequests.push(u.href); return route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', error => run.errors.push(error.message));
    page.on('requestfailed', request => run.errors.push(`${request.url()}: ${request.failure()?.errorText}`));
    await page.goto(`${server.url}/drawing-review.html`);
    const data = await page.evaluate(async () => {
      const { SkyVoyage, VoyagePhase } = await import('/src/sim/SkyVoyage.js');
      const { BiomeManager } = await import('/src/world/BiomeManager.js');
      const { layoutTextPath } = await import('/src/world/LyricGlyph.js');
      const textPath = layoutTextPath('HI LOVE');
      const cases = [
        { id: 'rose', closed: true, recipe: { kind: 'rose', rate: 1.25, k: 4, phase: .7, scale: 1, offset: .08, sinMode: false } },
        { id: 'hypotrochoid', closed: true, recipe: { kind: 'hypotrochoid', rate: 1.25, R: 9, r: 4, d: 3.5, phase: .7, scale: 1 } },
        { id: 'text', closed: false, recipe: { kind: 'lyricText', rate: 1, phase: 0, scale: 2.2, textPath } },
      ];
      const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 720; document.body.append(canvas);
      const raw = canvas.getContext('2d');
      let operations = {}, lines = [], cursor = null;
      const ctx = new Proxy(raw, {
        get(target, key) {
          const value = Reflect.get(target, key, target);
          if (typeof value !== 'function') return value;
          return (...parameters) => {
            operations[key] = (operations[key] || 0) + 1;
            if (key === 'beginPath' || key === 'arc') cursor = null;
            if (key === 'moveTo') cursor = { x: parameters[0], y: parameters[1] };
            if (key === 'lineTo') {
              const b = { x: parameters[0], y: parameters[1] };
              if (cursor) lines.push({ a: cursor, b });
              cursor = b;
            }
            return value.apply(target, parameters);
          };
        },
        set(target, key, value) { return Reflect.set(target, key, value, target); },
      });
      const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
      const same = (a, b) => distance(a, b) < 1e-6;
      const picture = (v, nowMs, phase, entry) => {
        raw.setTransform(1, 0, 0, 1, 0, 0); raw.globalCompositeOperation = 'source-over'; raw.globalAlpha = 1;
        raw.fillStyle = '#10223c'; raw.fillRect(0, 0, canvas.width, canvas.height);
        operations = {}; lines = []; cursor = null;
        let extraCanvasAllocations = 0;
        const createElement = document.createElement;
        const Offscreen = globalThis.OffscreenCanvas;
        document.createElement = function (name, ...args) { if (String(name).toLowerCase() === 'canvas') extraCanvasAllocations++; return createElement.call(this, name, ...args); };
        if (Offscreen) globalThis.OffscreenCanvas = new Proxy(Offscreen, { construct(target, args) { extraCanvasAllocations++; return Reflect.construct(target, args); } });
        const start = performance.now();
        try { BiomeManager.prototype.drawDeepSky.call({ world: { kind: 'alpine' }, w: 1280, h: 720, tSec: nowMs / 1000 }, ctx, v, canvas); }
        finally { document.createElement = createElement; if (Offscreen) globalThis.OffscreenCanvas = Offscreen; }
        const submissionWallMs = performance.now() - start;
        const stroke = entry?.stroke || entry?.points || entry?.stars || [];
        const gaps = stroke.flatMap((b, i) => i > 0 && b.gap && distance(stroke[i - 1], b) > 1e-6 ? [{ a: stroke[i - 1], b }] : []);
        const fakePenJoins = gaps.filter(g => lines.some(l => same(g.a, l.a) && same(g.b, l.b) || same(g.a, l.b) && same(g.b, l.a))).length;
        return { phase, timeMs: nowMs, voyagePhase: v.phase, operations: { ...operations }, lineSegments: lines.length,
          extraCanvasAllocations, fakePenJoins, submissionWallMs, retainedStrokePoints: entry?.stroke?.length || 0,
          sparseStars: (entry?.points || entry?.stars || []).length, revealedPoints: v.drawingPointCount ?? null,
          plannedStrokePoints: v.drawingStroke?.length || 0,
          png: canvas.toDataURL('image/png') };
      };
      const simulate = (spec, pictures = true) => {
        const v = new SkyVoyage(7315);
        v.trigger(0, { x: 640, y: 540 }, 1280, 720);
        v._station = { x: 640, y: 280 }; // Identical visible diagnostic framing for both source revisions.
        v._figureOrder = [spec.recipe, { kind: 'thomas', rate: 1.6, scale: .2, phase: 0 }, { kind: 'thomas', rate: 1.6, scale: .2, phase: 0 }];
        let deepStart = null, completed = null;
        const frames = [];
        const take = (phase, timeMs, entry) => pictures && frames.push(picture(v, timeMs, phase, entry));
        for (let tick = 1; tick <= 3600; tick++) {
          const nowMs = tick * 1000 / 120;
          v.update(nowMs, 1 / 120, .5, { x: 640, y: 540 });
          if (deepStart == null && v.phase === VoyagePhase.DEEP_SPACE) deepStart = nowMs;
          if (deepStart != null && !frames.some(f => f.phase === 'active80') && nowMs >= deepStart + 2560) take('active80', nowMs, null);
          if (!completed && v._figureIdx >= 1) {
            const c = v.constellations[0], stroke = c?.stroke || c?.points || [];
            const expected = (spec.recipe.textPath || []).map(p => ({ x: v._station.x + p.x * 130 * spec.recipe.scale, y: v._station.y + p.y * 130 * spec.recipe.scale, gap: !!p.gap }));
            completed = { strokePoints: c?.stroke?.length || 0, sparseStars: c?.points?.length || 0,
              recordedPoints: stroke.length, explicitLifts: stroke.filter(p => p.gap).length,
              expectedLifts: expected.filter(p => p.gap).length,
              authoredEndpointsPresent: expected.every(p => stroke.some(q => same(p, q) && (!p.gap || q.gap))),
              closurePx: stroke.length ? distance(stroke[0], stroke.at(-1)) : null,
              first: stroke[0] || null, last: stroke.at(-1) || null };
            take('completed', nowMs, c);
          }
          if (completed && v.phase === VoyagePhase.IDLE && !frames.some(f => f.phase === 'home')) take('home', nowMs, v.constellations[0]);
          if (tick === 3600) take('atlas', nowMs, v.atlas[0]);
        }
        return { id: spec.id, recipe: { ...spec.recipe, ...(spec.recipe.textPath ? { textPath: undefined, text: 'HI LOVE', authoredPoints: spec.recipe.textPath.length } : {}) },
          closed: spec.closed, completed, frames };
      };
      const result = [];
      for (const spec of cases) {
        const first = simulate(spec), repeated = simulate(spec);
        first.repeatPNGs = repeated.frames.map(f => f.png);
        result.push(first);
      }
      return { cases: result, canvasBytes: canvas.width * canvas.height * 4,
        userAgent: navigator.userAgent };
    });
    run.canvasBytes = data.canvasBytes; run.userAgent = data.userAgent;
    for (const figure of data.cases) {
      const repeats = figure.repeatPNGs.map(png => sha256(Buffer.from(png.split(',')[1], 'base64')));
      delete figure.repeatPNGs;
      for (const frame of figure.frames) {
        const bytes = Buffer.from(frame.png.split(',')[1], 'base64'); delete frame.png;
        frame.file = `${mode}-${figure.id}-${frame.phase}.png`; frame.sha256 = sha256(bytes);
        await fs.writeFile(path.join(out, frame.file), bytes);
      }
      figure.repeatMatch = figure.frames.every((f, i) => f.sha256 === repeats[i]);
      run.cases.push(figure);
    }
  } catch (error) { run.errors.push(error.stack || String(error)); }
  finally { await context?.close(); await server.close(); }
  run.problems = drawingReviewProblems(run);
  run.status = run.problems.length ? 'failed' : 'passed';
  return run;
}

async function main(args) {
  const out = path.resolve(args.out); await fs.mkdir(path.dirname(out), { recursive: true }); await fs.mkdir(out);
  const report = { version: 1, scope: 'Forced diagnostic recipes; production fixed-tick update and Canvas2D deep-sky painter. Host submission wall time only, not GPU timing or device FPS.', runs: [] };
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true, args: ['--mute-audio'],
    ...(args.browser || process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: args.browser || process.env.PLAYWRIGHT_CHROMIUM_PATH } : {}) });
  report.browserVersion = browser.version();
  try {
    if (args.before) report.runs.push(await capture(browser, args.before, 'before', out));
    report.runs.push(await capture(browser, args.source, 'target', out));
  } finally { await browser.close(); }
  report.status = report.runs.every(r => r.status === 'passed') ? 'passed' : 'failed';
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  const cards = report.runs.map(run => `<h2>${run.mode}</h2>${run.cases.map(c => `<section><h3>${c.id}</h3>${c.frames.map(f => `<figure><img src="${f.file}" alt="${run.mode} ${c.id} ${f.phase}"><figcaption>${f.phase}; ${f.timeMs.toFixed(1)} ms; ${f.lineSegments} line segments</figcaption></figure>`).join('')}</section>`).join('')}`).join('');
  await fs.writeFile(path.join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Midasus completed drawings</title><style>body{background:#071526;color:#dce9ef;font:16px system-ui;margin:24px}figure{display:inline-block;width:23%;margin:1%}img{width:100%}section{margin:24px 0}</style><h1>Sky drawings: ${report.status}</h1><p>Diagnostic recipes, fixed 120 Hz simulation, production drawing. Host submission times are not GPU/device FPS. Before images document the original failures.</p>${cards}`);
  console.log(JSON.stringify({ status: report.status, out, runs: report.runs.map(r => ({ mode: r.mode, status: r.status, problems: r.problems, cases: r.cases.map(c => ({ id: c.id, completed: c.completed, repeatMatch: c.repeatMatch })) })) }, null, 2));
  if (report.status !== 'passed') process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(argumentsFor(process.argv.slice(2)));
