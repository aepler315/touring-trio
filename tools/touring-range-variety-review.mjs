// Isolated review of the production pixel backdrop painters and pinned scans.
// This is deliberately not an application/audio/FPS benchmark: the full Trio
// upload/export harness verifies those boundaries separately.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshotSource, serveSnapshot, sha256 } from './lib/visual-evaluation-server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function varietyProblems(report) {
  const problems = [...(report.errors || [])];
  const ranges = report.ranges || [];
  if (ranges.length !== 6 || new Set(ranges.map(r => r.id)).size !== 6) problems.push('expected six distinct real ranges');
  if (new Set(ranges.map(r => r.geometryHash)).size !== ranges.length) problems.push('duplicate measured skyline geometry');
  if (new Set(ranges.map(r => r.frames?.[1]?.sha256)).size !== ranges.length) problems.push('duplicate midpoint pictures');
  for (const range of ranges) {
    if (!/^[a-f0-9]{64}$/.test(range.sourceChecksum || '') || range.sourceChecksum !== range.expectedChecksum) problems.push(`${range.id}: source pin mismatch`);
    if (range.actualModuleBytes !== range.moduleBytes) problems.push(`${range.id}: profile module byte count changed`);
    if (!range.repeatMatch) problems.push(`${range.id}: repeated seed/time changed pixels`);
    if (!range.pan?.finite || !range.pan?.monotonic || !range.pan?.clamped) problems.push(`${range.id}: route wrapped, escaped or failed to clamp`);
    if (!range.pan?.peerChanged) problems.push(`${range.id}: another seed did not change this route`);
    if (range.frames?.length !== 3) problems.push(`${range.id}: expected start/mid/end pictures`);
    for (const frame of range.frames || []) {
      if (frame.reflection?.extraCanvasBytes !== 0) problems.push(`${range.id}: reflection allocated an extra canvas`);
      if (frame.operations?.getImageData || frame.operations?.putImageData) problems.push(`${range.id}: painter read back pixels`);
    }
  }
  if ((report.assetRequests || []).length !== 6) problems.push('expected one baked profile module for each range');
  if ((report.externalRequests || []).length) problems.push('unexpected external requests');
  return problems;
}

function argsFor(argv) {
  if (argv.length === 1 && ['--help', '-h'].includes(argv[0])) return { help: true };
  const args = { source: root, width: 1280, height: 720, gridWidth: 400, gridHeight: 225, quality: 0 };
  const keys = new Set(['out', 'source', 'browser', 'width', 'height', 'gridWidth', 'gridHeight', 'quality']);
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].slice(2);
    if (!argv[i].startsWith('--') || !keys.has(key) || !argv[i + 1] || argv[i + 1].startsWith('--')) throw Error(`invalid argument ${argv[i]}`);
    args[key] = argv[++i];
  }
  if (!args.out) throw Error('--out NEW_DIRECTORY is required');
  for (const key of ['width', 'height', 'gridWidth', 'gridHeight', 'quality']) args[key] = Number(args[key]);
  for (const key of ['width', 'height', 'gridWidth', 'gridHeight']) {
    if (!Number.isInteger(args[key]) || args[key] < 2 || args[key] > 4096) throw Error(`${key} must be an integer from 2 to 4096`);
  }
  if (!Number.isInteger(args.quality) || args.quality < 0 || args.quality > 6) throw Error('quality must be 0–6');
  return args;
}

async function run(args) {
  const out = path.resolve(args.out);
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.mkdir(out); // Never replace review evidence.
  const snapshot = await snapshotSource(path.resolve(args.source));
  snapshot.files.set('/variety-review.html', Buffer.from('<!doctype html><meta charset="utf-8"><title>Range variety probe</title><body style="margin:0;background:#071526"></body>'));
  const server = await serveSnapshot(snapshot);
  const report = { version: 1, scope: 'Isolated Canvas2D production backdrop painter; no performers, audio, GPU terrain or device FPS claim',
    source: path.resolve(args.source), sourceDigest: snapshot.digest,
    controls: { width: args.width, height: args.height, gridWidth: args.gridWidth, gridHeight: args.gridHeight, quality: args.quality },
    probeCanvasBytes: (args.width * args.height + args.gridWidth * args.gridHeight) * 4,
    assetRequests: [], externalRequests: [], errors: [], ranges: [] };
  let browser;
  try {
    const { chromium } = await import('playwright');
    browser = await chromium.launch({ headless: true,
      ...(args.browser || process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: args.browser || process.env.PLAYWRIGHT_CHROMIUM_PATH } : {}),
      args: ['--mute-audio'] });
    report.browserVersion = browser.version();
    const context = await browser.newContext({ viewport: { width: args.width, height: args.height }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    const origin = new URL(server.url).origin;
    await context.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.origin === origin || ['blob:', 'data:'].includes(u.protocol)) return route.continue();
      report.externalRequests.push(u.href); return route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('requestfailed', request => report.errors.push(`${request.url()}: ${request.failure()?.errorText}`));
    page.on('request', request => {
      const u = new URL(request.url());
      if (/\/terrain\/ranges\/(?!index\.js$|shapes\.js$)[^/]+\.js$/.test(u.pathname)) report.assetRequests.push(u.pathname);
    });
    await page.goto(`${server.url}/variety-review.html`);
    const data = await page.evaluate(async args => {
      const { TOURING_RANGES, selectTouringRange } = await import('/src/world/TouringRangeCatalog.js');
      const { loadTouringRangeForSeed, rangePanAt, rangeGeometry, drawTouringRange } = await import('/src/world/TouringRangeBackdrop.js');
      const { drawTouringDancingRidge } = await import('/src/world/TouringDancingRidge.js');
      const { drawTouringWaterReflection } = await import('/src/render/TouringWaterReflection.js');
      const choices = new Map();
      for (let seed = 0; seed < 10000 && (choices.size < TOURING_RANGES.length || [...choices.values()].some(a => a.length < 2)); seed++) {
        const entry = selectTouringRange(seed);
        const seeds = choices.get(entry.id) || [];
        if (seeds.length < 2) seeds.push(seed);
        choices.set(entry.id, seeds);
      }
      const viewport = { width: 1408, height: 848 }, stage = { width: 1280, height: 720 }, durationMs = 600000;
      const native = document.createElement('canvas'), output = document.createElement('canvas');
      native.width = args.gridWidth; native.height = args.gridHeight;
      output.width = args.width; output.height = args.height; document.body.append(output);
      let operations = {};
      const count = ctx => new Proxy(ctx, {
        get(target, key) { const value = Reflect.get(target, key, target); return typeof value === 'function'
          ? (...parameters) => { operations[key] = (operations[key] || 0) + 1; return value.apply(target, parameters); } : value; },
        set(target, key, value) { return Reflect.set(target, key, value, target); },
      });
      const ctx = count(native.getContext('2d')), out = count(output.getContext('2d'));
      const fit = { x: 0, y: 0, width: output.width, height: output.height };
      const geometryKey = (range, timeMs) => rangeGeometry(range, timeMs, durationMs, viewport).pts
        .filter((_, i) => i % 4 === 0).map(p => [Number(p.x.toFixed(6)), Number(p.y.toFixed(6))]);
      const paint = (range, timeMs, seed, withPNG = true) => {
        operations = {};
        const start = performance.now();
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, native.width, native.height);
        ctx.setTransform(native.width / stage.width, 0, 0, native.height / stage.height,
          -64 * native.width / stage.width, -64 * native.height / stage.height);
        const sky = ctx.createLinearGradient(0, 0, 0, viewport.height);
        sky.addColorStop(0, '#10223c'); sky.addColorStop(1, '#718c9c');
        ctx.fillStyle = sky; ctx.fillRect(0, 0, viewport.width, viewport.height);
        const drawn = drawTouringRange(ctx, viewport, range, { timeMs, durationMs, baseColor: '#4d6679', airColor: '#718c9c', quality: args.quality,
          drawDancingRidge(c, geom) {
            const shore = geom.shoreline;
            const shorelineYAt = u => {
              const p = u * (shore.length - 1), i = Math.floor(p), f = p - i;
              return shore[i].y * (1 - f) + shore[Math.min(i + 1, shore.length - 1)].y * f;
            };
            drawTouringDancingRidge(c, viewport, { timeMs, worldX: timeMs * .22, seed,
              baseColor: '#4d6679', airColor: '#718c9c', groove: .55, sustain: .4, kick: .3,
              bands: [.2, .4, .8, .5, .7, .3, .2], sourceCrest: geom.pts, shorelineYAt });
          } });
        out.setTransform(1, 0, 0, 1, 0, 0); out.globalAlpha = 1; out.imageSmoothingEnabled = false;
        out.drawImage(native, 0, 0, output.width, output.height);
        const reflection = drawTouringWaterReflection(out, fit, { timeMs, quality: args.quality,
          viewport, stage, waterY: drawn.waterY, shoreline: drawn.shoreline });
        const submissionWallMs = performance.now() - start;
        return { timeMs, reflection, operations: { ...operations }, submissionWallMs,
          geometry: geometryKey(range, timeMs), ...(withPNG ? { png: output.toDataURL('image/png') } : {}) };
      };
      const ranges = [];
      for (const entry of TOURING_RANGES) {
        const [seed, peerSeed] = choices.get(entry.id) || [];
        if (seed == null || peerSeed == null) throw Error(`could not select ${entry.id}`);
        const range = await loadTouringRangeForSeed(seed);
        if (!range || range.id !== entry.id) throw Error(`${entry.id} failed to load`);
        const peer = await loadTouringRangeForSeed(peerSeed);
        const route = Array.from({ length: 21 }, (_, i) => rangePanAt(range, i / 20 * durationMs, durationMs));
        const starts = route.map(p => p.start), deltas = starts.slice(1).map((p, i) => p - starts[i]);
        const sign = Math.sign(deltas.find(d => Math.abs(d) > 1e-9) || 0);
        const finite = route.every(p => [p.start, p.end, p.span].every(Number.isFinite)
          && p.start >= 0 && p.end <= range.units.length - 1 + 1e-8 && p.end > p.start
          && Math.abs((p.end - p.start) - route[0].span) < 1e-8);
        const clamped = JSON.stringify(rangePanAt(range, -10000, durationMs)) === JSON.stringify(route[0])
          && JSON.stringify(rangePanAt(range, durationMs + 10000, durationMs)) === JSON.stringify(route.at(-1));
        const frames = [0, durationMs / 2, durationMs].map(t => paint(range, t, seed));
        // Re-enter through the actual seeded loader after another selection,
        // then reconstruct the same clock, avoiding a retained image cache.
        const repeated = await loadTouringRangeForSeed(seed);
        const repeat = paint(repeated, durationMs / 2, seed);
        const costs = [];
        for (let i = 0; i < 9; i++) { const frame = paint(range, durationMs / 2, seed, false); if (i >= 2) costs.push(frame.submissionWallMs); }
        ranges.push({ id: range.id, name: range.name, seed, peerSeed, source: range.source,
          sourceChecksum: range.sourceChecksum, expectedChecksum: entry.sourceChecksum,
          moduleBytes: entry.moduleBytes, stations: range.units.length, sampleBytes: range.units.byteLength,
          pan: { finite, monotonic: sign !== 0 && deltas.every(d => d * sign >= -1e-9), clamped,
            peerChanged: JSON.stringify(rangePanAt(peer, durationMs / 2, durationMs)) !== JSON.stringify(route[10]),
            start: route[0], mid: route[10], end: route.at(-1) },
          frames, repeatPNG: repeat.png, costs });
      }
      return { ranges, userAgent: navigator.userAgent };
    }, args);
    report.userAgent = data.userAgent;
    for (const range of data.ranges) {
      range.modulePath = `/src/world/terrain/ranges/${range.id}.js`;
      const module = snapshot.files.get(range.modulePath);
      range.actualModuleBytes = module?.length ?? 0;
      range.moduleSHA256 = module ? sha256(module) : null;
      const repeatHash = sha256(Buffer.from(range.repeatPNG.split(',')[1], 'base64'));
      delete range.repeatPNG;
      for (const frame of range.frames) {
        const png = Buffer.from(frame.png.split(',')[1], 'base64'); delete frame.png;
        frame.file = `${range.id}-${frame.timeMs}.png`; frame.sha256 = sha256(png);
        frame.geometryHash = sha256(JSON.stringify(frame.geometry)); delete frame.geometry;
        await fs.writeFile(path.join(out, frame.file), png);
      }
      range.geometryHash = range.frames[1].geometryHash;
      range.repeatMatch = repeatHash === range.frames[1].sha256;
      const sorted = range.costs.slice().sort((a, b) => a - b);
      range.cpuSubmission = { samples: sorted.length, medianMs: sorted[Math.floor(sorted.length / 2)], p95Ms: sorted.at(-1),
        scope: 'Canvas command submission only; no GPU completion, device frame pacing or FPS claim' };
      report.ranges.push(range);
    }
    await context.close();
  } catch (error) { report.errors.push(error.stack || String(error)); }
  finally { await browser?.close(); await server.close(); }
  report.problems = varietyProblems(report);
  report.status = report.problems.length ? 'failed' : 'passed';
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  const cards = report.ranges.map(range => `<section><h2>${range.name}</h2><p>Seed ${range.seed}; ${range.stations} source stations; repeat ${range.repeatMatch ? 'exact' : 'changed'}</p>${range.frames.map(frame => `<figure><img src="${frame.file}" alt="${range.name} at ${frame.timeMs} milliseconds"><figcaption>${frame.timeMs} ms</figcaption></figure>`).join('')}</section>`).join('');
  await fs.writeFile(path.join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Real range variety review</title><style>body{background:#071526;color:#dce9ef;font:16px system-ui;margin:24px}img{width:100%;image-rendering:pixelated}section{margin:40px 0}figure{display:inline-block;width:31%;margin:1%}h2{margin-bottom:0}</style><h1>Real range variety: ${report.status}</h1><p>Matched isolated production pixel painters. Same palette and viewport. This is not a whole-app or device performance review.</p>${cards}`);
  console.log(JSON.stringify({ status: report.status, out, ranges: report.ranges.map(r => ({ id: r.id, seed: r.seed, repeatMatch: r.repeatMatch, pan: r.pan })), problems: report.problems }, null, 2));
  if (report.problems.length) process.exitCode = 1;
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = argsFor(process.argv.slice(2));
  if (args.help) console.log('Usage: node tools/touring-range-variety-review.mjs --out NEW_DIR [--source CHECKOUT] [--browser FILE] [--quality 0..6] [--width 1280 --height 720 --gridWidth 400 --gridHeight 225]');
  else await run(args);
}
