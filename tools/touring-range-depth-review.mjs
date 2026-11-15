// Frozen-source Canvas painter review. Intentional image changes are evidence,
// not an automatic art approval. Timings are command submission, never FPS.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshotSource, serveSnapshot, sha256 } from './lib/visual-evaluation-server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function argsFor(argv) {
  const args = { source: root, quality: 0, mode: 'candidate' };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].slice(2);
    if (!['out', 'source', 'browser', 'quality', 'mode', 'baseline'].includes(key) || !argv[i + 1]) throw Error(`invalid argument ${argv[i]}`);
    args[key] = argv[++i];
  }
  if (!args.out) throw Error('--out NEW_DIRECTORY is required');
  args.quality = Number(args.quality);
  if (!Number.isInteger(args.quality) || args.quality < 0 || args.quality > 6) throw Error('quality must be 0–6');
  if (!['baseline', 'candidate'].includes(args.mode)) throw Error('mode must be baseline or candidate');
  return args;
}

async function run(args) {
  const out = path.resolve(args.out);
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.mkdir(out);
  const snapshot = await snapshotSource(path.resolve(args.source));
  snapshot.files.set('/depth-review.html', Buffer.from('<!doctype html><meta charset="utf-8"><title>Range growth and parallax</title>'));
  const server = await serveSnapshot(snapshot);
  const report = { version: 1, scope: 'Isolated production range, output ridge and reflection painters; no bodies/audio/device FPS',
    source: path.resolve(args.source), sourceDigest: snapshot.digest, mode: args.mode,
    controls: { viewport: { width: 1408, height: 848 }, stage: { width: 1280, height: 720 },
      output: { width: 1280, height: 720 }, native: args.quality >= 4 ? { width: 640, height: 360 } : { width: 400, height: 225 },
      quality: args.quality, durationMs: 600000, fractions: [0, .25, .5, 1], motionHz: 60, motionFrames: 121 },
    errors: [], assetRequests: [], externalRequests: [], ranges: [] };
  let browser;
  try {
    const { chromium } = await import('playwright');
    browser = await chromium.launch({ headless: true,
      ...(args.browser || process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: args.browser || process.env.PLAYWRIGHT_CHROMIUM_PATH } : {}),
      args: ['--mute-audio'] });
    report.browserVersion = browser.version();
    const context = await browser.newContext({ viewport: report.controls.output, deviceScaleFactor: 1, serviceWorkers: 'block' });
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
    await page.goto(server.url + '/depth-review.html');
    const data = await page.evaluate(async controls => {
      const { TOURING_RANGES, selectTouringRange, touringRangeRoute } = await import('/src/world/TouringRangeCatalog.js');
      const { loadTouringRangeForSeed, rangeGeometry, drawTouringRange } = await import('/src/world/TouringRangeBackdrop.js');
      const { prepareTouringRidgeLayer, cutTouringRidgeWindow, drawTouringRidgeLayer } = await import('/src/render/TouringRidgeLayer.js');
      const { drawTouringWaterReflection } = await import('/src/render/TouringWaterReflection.js');
      const choices = new Map(TOURING_RANGES.map(r => [r.id, {}]));
      for (let seed = 0; seed < 10000; seed++) {
        const choice = choices.get(selectTouringRange(seed).id), direction = touringRangeRoute(seed).direction;
        choice[direction] ??= seed;
        if ([...choices.values()].every(c => c.forward != null && c.reverse != null)) break;
      }
      const { viewport, stage, output: size, native: grid, durationMs } = controls;
      const native = document.createElement('canvas'), output = document.createElement('canvas');
      native.width = grid.width; native.height = grid.height; output.width = size.width; output.height = size.height;
      document.body.append(output);
      let operations = {};
      const count = ctx => new Proxy(ctx, {
        get(target, key) { const value = Reflect.get(target, key, target); return typeof value === 'function'
          ? (...parameters) => { operations[key] = (operations[key] || 0) + 1; return value.apply(target, parameters); } : value; },
        set(target, key, value) { return Reflect.set(target, key, value, target); },
      });
      const ctx = count(native.getContext('2d')), out = count(output.getContext('2d'));
      const fit = { x: 0, y: 0, width: size.width, height: size.height };
      const paint = (range, timeMs, seed, png = true) => {
        operations = {}; const start = performance.now();
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, native.width, native.height);
        ctx.setTransform(grid.width / stage.width, 0, 0, grid.height / stage.height, -64 * grid.width / stage.width, -64 * grid.height / stage.height);
        let frame;
        const drawn = drawTouringRange(ctx, viewport, range, { timeMs, durationMs, quality: controls.quality,
          baseColor: '#4d6679', airColor: '#718c9c', drawDancingRidge(c, geom) {
            frame = prepareTouringRidgeLayer(viewport, stage, geom, { timeMs, worldX: timeMs * .22, seed,
              baseColor: '#4d6679', airColor: '#718c9c', groove: .55, sustain: .4, kick: .3,
              bands: [.2, .4, .8, .5, .7, .3, .2] }, grid.height / stage.height);
            cutTouringRidgeWindow(c, frame);
          } });
        out.setTransform(1, 0, 0, 1, 0, 0); out.globalAlpha = 1; out.globalCompositeOperation = 'source-over';
        out.clearRect(0, 0, size.width, size.height);
        const sky = out.createLinearGradient(0, 0, 0, size.height);
        sky.addColorStop(0, '#10223c'); sky.addColorStop(1, '#718c9c'); out.fillStyle = sky; out.fillRect(0, 0, size.width, size.height);
        const ridge = drawTouringRidgeLayer(out, fit, frame);
        out.imageSmoothingEnabled = false; out.drawImage(native, 0, 0, size.width, size.height);
        const reflection = drawTouringWaterReflection(out, fit, { timeMs, quality: controls.quality, viewport, stage,
          waterY: drawn.waterY, shoreline: drawn.shoreline });
        const submissionWallMs = performance.now() - start;
        return { timeMs, reliefPx: drawn.reliefPx, growth01: drawn.growth01 ?? null,
          operations: { ...operations }, ridge, reflection, submissionWallMs,
          ...(png ? { png: output.toDataURL('image/png') } : {}) };
      };
      const summarizeGeometry = geom => {
        const points = [...geom.pts, ...geom.shoreline, ...geom.foothills.flat(),
          ...geom.spurs.flatMap(s => [...s.points, ...s.branches.flat()])];
        return { growth01: geom.growth01 ?? null, reliefPx: geom.reliefPx, waterY: geom.bottomY,
          pointCount: points.length, spurs: geom.spurs.length,
          finite: points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)),
          minCrestY: Math.min(...geom.pts.map(p => p.y)),
          minShoreY: Math.min(...geom.shoreline.map(p => p.y)), maxShoreY: Math.max(...geom.shoreline.map(p => p.y)) };
      };
      const motion = range => {
        const times = Array.from({ length: controls.motionFrames }, (_, i) => durationMs * .5 + i / controls.motionHz * 1000);
        const geometry = times.map(time => rangeGeometry(range, time, durationMs, viewport));
        const anchor = geometry[0].spurs.find(s => s.points[0].x > viewport.width * .2 && s.points[0].x < viewport.width * .8
          && geometry.every(g => g.spurs.some(other => other.station === s.station)));
        if (!anchor) throw Error('no common visible divide for motion check');
        const trace = geometry.map((g, i) => {
          const spur = g.spurs.find(s => s.station === anchor.station);
          return { timeMs: times[i], rootX: spur.points[0].x, footX: spur.points.at(-1).x,
            rootY: spur.points[0].y, footY: spur.points.at(-1).y };
        });
        const first = trace[0], last = trace.at(-1), direction = -Math.sign(range.route.toFrac - range.route.fromFrac);
        const step = field => trace.slice(1).map((p, i) => p[field] - trace[i][field]);
        const rootSteps = step('rootX'), footSteps = step('footX');
        return { direction: range.route.direction, station: anchor.station, trace,
          rootTravelPx: last.rootX - first.rootX, footTravelPx: last.footX - first.footX,
          parallaxRatio: Math.abs((last.footX - first.footX) / (last.rootX - first.rootX)),
          monotonic: rootSteps.every(d => d * direction > 0) && footSteps.every(d => d * direction > 0),
          maxRootStepPx: Math.max(...rootSteps.map(Math.abs)), maxFootStepPx: Math.max(...footSteps.map(Math.abs)) };
      };
      const ranges = [];
      for (const entry of TOURING_RANGES) {
        const seeds = choices.get(entry.id), range = await loadTouringRangeForSeed(seeds.forward);
        if (!range || range.id !== entry.id) throw Error('failed source ' + entry.id);
        const frozenRange = { ...range, route: { ...range.route, fromFrac: .5, toFrac: .5 } };
        const growth = controls.fractions.map(fraction => summarizeGeometry(rangeGeometry(frozenRange, fraction * durationMs, durationMs, viewport)));
        const frames = controls.fractions.map(fraction => paint(range, fraction * durationMs, seeds.forward));
        const motionForward = motion(range), reverse = await loadTouringRangeForSeed(seeds.reverse), motionReverse = motion(reverse);
        const motionFrames = [0, 20, 40, 60, 80, 100, 120].map(i => paint(range, motionForward.trace[i].timeMs, seeds.forward));
        // Discard retained profiles, load after another choice and reconstruct.
        const reloaded = await loadTouringRangeForSeed(seeds.forward);
        const repeat = paint(reloaded, durationMs * .5, seeds.forward);
        const costs = [];
        for (let i = 0; i < 11; i++) { const f = paint(range, durationMs * .5, seeds.forward, false); if (i >= 2) costs.push(f.submissionWallMs); }
        ranges.push({ id: entry.id, name: entry.name, seeds, sourceChecksum: range.sourceChecksum,
          expectedChecksum: entry.sourceChecksum, moduleBytes: entry.moduleBytes, stations: range.units.length,
          geometryHash: JSON.stringify(rangeGeometry(range, durationMs * .5, durationMs, viewport).pts),
          growth, frames, motion: [motionForward, motionReverse], motionFrames, repeatPNG: repeat.png, costs });
      }
      return { ranges, userAgent: navigator.userAgent,
        probeCanvasBytes: (grid.width * grid.height + size.width * size.height) * 4 };
    }, report.controls);
    report.userAgent = data.userAgent; report.probeCanvasBytes = data.probeCanvasBytes;
    for (const range of data.ranges) {
      const bytes = snapshot.files.get(`/src/world/terrain/ranges/${range.id}.js`);
      range.actualModuleBytes = bytes?.length ?? 0; range.moduleSHA256 = bytes ? sha256(bytes) : null;
      const repeatHash = sha256(Buffer.from(range.repeatPNG.split(',')[1], 'base64')); delete range.repeatPNG;
      for (const [group, frames] of [['frame', range.frames], ['motion', range.motionFrames]]) for (const frame of frames) {
        const png = Buffer.from(frame.png.split(',')[1], 'base64'); delete frame.png;
        frame.file = `${range.id}-${group}-${Math.round(frame.timeMs)}.png`; frame.sha256 = sha256(png);
        await fs.writeFile(path.join(out, frame.file), png);
      }
      range.geometryHash = sha256(range.geometryHash); range.repeatMatch = repeatHash === range.frames[2].sha256;
      const costs = range.costs.slice().sort((a, b) => a - b);
      range.cpuSubmission = { samples: costs.length, medianMs: costs[Math.floor(costs.length / 2)], p95Ms: costs.at(-1),
        scope: 'Canvas command submission plus host raster work; no GPU completion, pacing or device FPS' };
      report.ranges.push(range);
    }
    await context.close();
    if ((await snapshotSource(path.resolve(args.source))).digest !== snapshot.digest) report.errors.push('runtime source changed during capture');
  } catch (error) { report.errors.push(error.stack || String(error)); }
  finally { await browser?.close(); await server.close(); }
  report.problems = [...report.errors];
  if (report.ranges.length !== 6) report.problems.push('expected six real ranges');
  if (report.assetRequests.length !== 6 || report.externalRequests.length) report.problems.push('unexpected source requests');
  for (const range of report.ranges) {
    if (range.sourceChecksum !== range.expectedChecksum || range.actualModuleBytes !== range.moduleBytes) report.problems.push(`${range.id}: source pin/byte mismatch`);
    if (!range.repeatMatch) report.problems.push(`${range.id}: repeated clock changed pixels`);
    if (range.growth.some(g => !g.finite || g.waterY !== report.controls.viewport.height * .56)) report.problems.push(`${range.id}: invalid geometry or moving water axis`);
    for (const frame of [...range.frames, ...range.motionFrames]) {
      if (frame.operations.getImageData || frame.operations.putImageData || frame.ridge.extraCanvasBytes !== 0
        || frame.ridge.resolution !== 'output' || frame.reflection.extraCanvasBytes !== 0) report.problems.push(`${range.id}: extra buffer/readback or missing output ridge`);
    }
    if (range.motion.some(m => !m.monotonic || !Number.isFinite(m.parallaxRatio))) report.problems.push(`${range.id}: motion reversed or invalid`);
    if (args.mode === 'candidate') {
      if (range.growth.at(-1).reliefPx < range.growth[0].reliefPx * 1.8) report.problems.push(`${range.id}: did not grow massive`);
      if (range.growth.at(-1).growth01 !== 1 || range.growth[0].growth01 !== 0) report.problems.push(`${range.id}: missing deterministic growth endpoints`);
      if (range.motion.some(m => m.parallaxRatio < 1.2 || m.parallaxRatio > 1.5)) report.problems.push(`${range.id}: no bounded forward-depth parallax`);
    }
  }
  if (args.baseline) {
    const before = JSON.parse(await fs.readFile(path.resolve(args.baseline), 'utf8'));
    if (JSON.stringify(before.controls) !== JSON.stringify(report.controls) || before.browserVersion !== report.browserVersion || before.status !== 'passed') report.problems.push('baseline controls/browser/status mismatch');
    report.comparison = { baseline: path.resolve(args.baseline), sourceDigest: before.sourceDigest,
      intentionalOutputChange: true, ranges: report.ranges.map(range => {
        const b = before.ranges.find(other => other.id === range.id);
        return { id: range.id, moduleUnchanged: b?.moduleSHA256 === range.moduleSHA256,
          lateReliefRatio: range.growth.at(-1).reliefPx / b.growth.at(-1).reliefPx,
          parallaxRatioBefore: b.motion.map(m => m.parallaxRatio), parallaxRatioAfter: range.motion.map(m => m.parallaxRatio),
          medianSubmissionRatio: range.cpuSubmission.medianMs / b.cpuSubmission.medianMs,
          p95SubmissionDeltaMs: range.cpuSubmission.p95Ms - b.cpuSubmission.p95Ms,
          canvasFillDelta: range.frames[2].operations.fill - b.frames[2].operations.fill,
          lineToDelta: range.frames[2].operations.lineTo - b.frames[2].operations.lineTo };
      }) };
    if (report.comparison.ranges.some(r => !r.moduleUnchanged)) report.problems.push('baseline geographic payload changed');
  }
  report.status = report.problems.length ? 'failed' : 'passed';
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  const figures = report.ranges.map(range => `<section><h2>${range.name}</h2><p>Source seed ${range.seeds.forward}; exact repeat ${range.repeatMatch}; relief ${range.growth.map(g => g.reliefPx.toFixed(1)).join(' → ')}px.</p>${range.frames.map(f => `<figure><img src="${f.file}"><figcaption>${f.timeMs / 1000}s</figcaption></figure>`).join('')}<p>Consecutive-motion checkpoints over two seconds (120 geometry steps):</p><div class="motion">${range.motionFrames.map(f => `<img src="${f.file}" title="${f.timeMs}ms">`).join('')}</div></section>`).join('');
  await fs.writeFile(path.join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Massive range depth review</title><style>body{background:#071526;color:#dce9ef;font:16px system-ui;margin:24px}figure{display:inline-block;width:23%;margin:1%}img{width:100%;image-rendering:pixelated}.motion{display:flex;overflow:auto}.motion img{width:240px}section{margin:40px 0}</style><h1>Mountain growth and parallax: ${report.status}</h1><p>Frozen production painters, output ridge and lake reflection. No performers/audio/device-performance claims. Growing relief is artistic, with original geographic source retained.</p>${figures}`);
  console.log(JSON.stringify({ status: report.status, out, sourceDigest: report.sourceDigest, quality: report.controls.quality,
    ranges: report.ranges.map(r => ({ id: r.id, repeatMatch: r.repeatMatch, relief: r.growth.map(g => g.reliefPx), parallax: r.motion.map(m => m.parallaxRatio) })), problems: report.problems }));
  if (report.status !== 'passed') process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(argsFor(process.argv.slice(2)));
