// Real audio, fixed export clock, muted isolated browser. This records picture,
// operation and ownership evidence; export wall time is never delivered FPS.
// node tools/touring-trio-review.mjs --out .smoke/review [--audio song.wav]
//   [--before CHECKOUT --before-touring] [--browser chrome.exe]
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshotSource, serveSnapshot, sha256 } from './lib/visual-evaluation-server.mjs';
import { seedBrowserConstruction, installSeedReceiver } from './lib/landscape-browser.mjs';
import { blankFrame } from './lib/visual-evaluation.mjs';
import { TOURING_RANGES } from '../src/world/TouringRangeCatalog.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REVIEW_TIMES_MS = Object.freeze([8000, 64000, 180000, 340000, 500000]);
const DEFAULT_AUDIO = 'C:/Users/aeple/midio-dual-summits/.smoke/dual-summits-after-final/classicPlus/review-audio/audio.wav';
const VALLEY_ID = 'pend-oreille-valley';
const VALLEY_SKYLINE_PATH = '/src/world/terrain/pendOreilleValley.js';
const VALLEY_DEM_SHA256 = '3361ba02af8e1da99840660d83f06ce1529dcef079a18323a18e1f5ef3d742bd';

export function parseReviewArgs(argv) {
  if (argv.length === 1 && ['--help', '-h'].includes(argv[0])) return { help: true };
  const args = { source: root, audio: DEFAULT_AUDIO, times: [...REVIEW_TIMES_MS], width: 1280, height: 720,
    grid: 'classicPlus', seed: 315, quality: 0, hardware: false, beforeTouring: false, valleyFeatures: false };
  const keys = new Set(['out', 'source', 'before', 'audio', 'times', 'width', 'height', 'grid', 'seed', 'quality', 'browser']);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--hardware-gpu') { args.hardware = true; continue; }
    if (argv[i] === '--before-touring') { args.beforeTouring = true; continue; }
    if (argv[i] === '--valley-features') { args.valleyFeatures = true; continue; }
    const key = argv[i].slice(2);
    if (!argv[i].startsWith('--') || !keys.has(key)) throw new Error(`unknown argument ${argv[i]}`);
    if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`missing value for ${argv[i]}`);
    args[key] = argv[++i];
  }
  if (!args.out) throw new Error('--out NEW_DIRECTORY is required');
  if (args.beforeTouring && !args.before) throw new Error('--before-touring requires --before CHECKOUT');
  if (typeof args.times === 'string') args.times = args.times.split(',').map(Number);
  if (!args.times.length || args.times.length > 20 || args.times.some(t => !Number.isFinite(t) || t < 0)
    || new Set(args.times).size !== args.times.length) throw new Error('times must be distinct nonnegative milliseconds');
  args.times.sort((a, b) => a - b);
  for (const key of ['width', 'height', 'seed', 'quality']) args[key] = Number(args[key]);
  for (const key of ['width', 'height']) if (!Number.isInteger(args[key]) || args[key] < 2 || args[key] % 2) throw new Error(`${key} must be an even positive integer`);
  if (!Number.isInteger(args.seed) || args.seed < 0 || args.seed > 0xffffffff) throw new Error('seed must be uint32');
  if (!Number.isInteger(args.quality) || args.quality < 0 || args.quality > 6) throw new Error('quality must be 0–6');
  return args;
}

/** Metadata/catalogs and terrain renderer code are not elevation payloads. */
export function isTerrainPayload(url) {
  const name = new URL(url, 'http://localhost').pathname;
  // These small eager-imported modules describe potential geography. They
  // contain no height samples or voxel arrays and load no payload themselves.
  if (name === '/src/world/terrain/ranges/shapes.js'
    || /^\/src\/assets\/range\/v2\/voxel\/[^/]+\.v2\.js$/.test(name)) return false;
  return name.startsWith('/src/assets/range/v2/')
    || name === VALLEY_SKYLINE_PATH
    || name === '/src/world/terrain/tetonsFrontData.js'
    || /^\/src\/world\/terrain\/ranges\/(?!index\.js$)[^/]+\.(js|json)$/.test(name);
}

export function summarizeOperations(counters) {
  const buckets = Object.values(counters.by || {});
  const sum = key => buckets.reduce((n, b) => n + (b[key] || 0), 0);
  return { sceneDraws: sum('draws'), triangles: sum('triangles'), glReadbacks: sum('readbacks'),
    textureUploads: sum('textureUploads'), bufferUploads: sum('bufferUploads'),
    presenter: counters.presenter || {}, canvas2d: counters.canvas2d || {}, waits: counters.waits || {} };
}

const skylinePath = id => id === VALLEY_ID ? VALLEY_SKYLINE_PATH : `/src/world/terrain/ranges/${id}.js`;

function reviewValleyFrame(frame, run, at, problems) {
  const { backdrop, valley, reflection, dancingRidge } = frame;
  if (!(backdrop.samples >= 2 && backdrop.farSamples >= 2)) problems.push(`missing geographic silhouette at ${at}`);
  if (![valley?.routePositionM, backdrop.routePositionM].every(Number.isFinite)
    || Math.abs(valley.routePositionM - backdrop.routePositionM) > 1e-4) {
    problems.push(`mismatched bank and backdrop route position at ${at}`);
  }
  if (dancingRidge?.placement !== 'sky') problems.push(`missing sky ridge at ${at}`);
  if (!reflection?.drawn) problems.push(`missing completed scenery reflection at ${at}`);
  const expected = run.valleyCheckpoints?.find(point => point.timeMs === frame.timeMs);
  if (!expected) return;
  if (expected.phase === 'climb') {
    if (!(valley?.rise > 20)) problems.push(`the bank does not rise at the spur checkpoint at ${at}`);
    return;
  }
  const crossing = valley?.crossing;
  const riders = [crossing?.riders?.midio, crossing?.riders?.broshi];
  if (crossing?.kind !== expected.kind || (expected.name && crossing.name !== expected.name)) {
    problems.push(`missing ${expected.kind} at ${at}`);
  } else if (expected.phase === 'cross') {
    if (!riders.every(rider => rider && Math.abs(rider.y - crossing.deckY) < 1e-4
      && Math.abs(rider.x - crossing.x) < crossing.width * .5 && rider.lift === 0)) {
      problems.push(`unseated performer at the ${expected.kind} crossing at ${at}`);
    }
  } else if (!riders.every(rider => rider?.lift > 8)) {
    problems.push(`missing jump during ${expected.phase} at ${at}`);
  }
}

export function reviewProblems(run) {
  const problems = [...(run.errors || [])];
  if (!run.frames?.length) problems.push('no frames captured');
  if (run.mode === 'target' && run.terrainRequests?.length) problems.push(`${run.terrainRequests.length} terrain payload requests`);
  for (const frame of run.frames || []) {
    const at = `${frame.timeMs} ms`;
    if (frame.blank) problems.push(`blank frame at ${at}`);
    if (run.mode === 'target') {
      if (frame.midioBounds && !frame.midioBounds.visible) problems.push(`rendered Midio is offscreen or invalid at ${at}`);
      for (const name of ['midio', 'midasus', 'broshi']) if (!frame.actors?.[name]) problems.push(`missing ${name} draw at ${at}`);
      if (frame.terrainProfiles || frame.songTerrain) problems.push(`real terrain profiles instantiated at ${at}`);
      const valley = frame.backdrop?.id === VALLEY_ID;
      const source = valley ? { sourceChecksum: VALLEY_DEM_SHA256 } : TOURING_RANGES.find(range => range.id === frame.backdrop?.id);
      if (!source) problems.push(`missing real range backdrop at ${at}`);
      else if (frame.backdrop.sourceChecksum !== source.sourceChecksum) problems.push(`unverified range source at ${at}`);
      if (run.expectValley && !valley) problems.push(`missing Pend Oreille valley at ${at}`);
      if (valley) reviewValleyFrame(frame, run, at, problems);
      if (frame.backdrop?.stripSets) problems.push(`unused mountain strip bitmaps at ${at}`);
      if (run.requireFullResolutionRidge && (frame.dancingRidge?.resolution !== 'output'
        || frame.dancingRidge?.extraCanvasBytes !== 0)) problems.push(`Dancing Ridge is not a direct output layer at ${at}`);
    }
    const r = frame.residency;
    if (r && (r.overcommits || r.liveBytes + r.pendingBytes > r.budgetBytes)) problems.push(`graphics overcommit at ${at}`);
  }
  if (run.mode === 'target' && run.skylineRequests?.length) {
    const expected = new Set((run.frames || []).map(frame => skylinePath(frame.backdrop?.id)));
    if (expected.size !== 1 || run.skylineRequests.length !== 1 || !expected.has(run.skylineRequests[0])) {
      problems.push('unexpected or duplicate skyline payloads');
    }
  }
  for (const seek of run.seekChecks || []) if (!seek.equalPixels || !seek.equalState) problems.push(`nondeterministic cold seek at ${seek.timeMs} ms`);
  return problems;
}

async function valleyCheckpoints(page) {
  return page.evaluate(() => {
    const { sim } = window.__SMW;
    const route = sim.touringRoute;
    if (!route) return [];
    const timeAt = x => Math.round(x / route.length * route.durationMs);
    const checkpoints = [];
    for (const kind of ['raft', 'houseboat']) {
      const creek = route.creeks.filter(creek => creek.kind === kind).sort((a, b) => b.width - a.width)[0];
      if (!creek) continue;
      const { board, depart, arrive, leave } = route.crossingAt(creek.center, timeAt(creek.center), sim.trio.originX);
      const add = (phase, x) => checkpoints.push({ timeMs: timeAt(x), phase, name: creek.name, kind });
      if (kind === 'raft') add('boarding', (board + depart) / 2);
      add('cross', creek.center);
      if (kind === 'raft') add('landing', (arrive + leave) / 2);
    }
    const spur = [...route.ridges].sort((a, b) => b.height - a.height)[0];
    if (spur) checkpoints.push({ timeMs: timeAt(spur.obstacles[0]?.x ?? spur.center), phase: 'climb' });
    return checkpoints;
  });
}

function entryUrl(url, args, mode) {
  const entry = new URL(url);
  const controls = { bulkExport: 1, exportW: args.width, exportH: args.height, seed: args.seed,
    perf: 'high', touringScene: mode === 'target' || args.beforeTouring ? '1' : '0', rangeRenderer: 'legacy', rangeTour: 'off',
    songRange: 'off', lyricGrounding: 'off' };
  for (const [key, value] of Object.entries(controls)) entry.searchParams.set(key, value);
  return entry.href;
}

async function armExport(page, args) {
  return page.evaluate(async controls => {
    window.__resetLandscapeRandom();
    const smw = window.__SMW;
    if (typeof smw.beginBulkExport !== 'function') {
      // Historical 6b8130e predates the export API. Use its real seek,
      // simulation and painter, explicitly labelled as a reference adapter.
      // Suppress the live rAF and transport so no wall clock advances it.
      cancelAnimationFrame(smw.rafHandle);
      window.requestAnimationFrame = () => 0;
      smw.seek(0);
      const current = window.__SMW;
      cancelAnimationFrame(current.rafHandle);
      current.audioEngine?.pause?.();
      if (current.audioEngine?.master) current.audioEngine.master.gain.value = 0;
      await current.audioEngine?.ctx?.suspend?.();
      const canvas = document.querySelector('#stage');
      canvas.width = controls.width; canvas.height = controls.height;
      if (current.perf) current.perf.level = controls.quality;
      window.__touringReviewClock = { timeMs: 0, historical: true };
      return { durationMs: current.conductor.durationMs, songSeed: current.songSeed,
        clockApi: 'historical adapter: real seek(0), 60 Hz sim.step, renderer.draw; no export API in this revision' };
    }
    smw.beginBulkExport({ width: controls.width, height: controls.height, qualityLevel: controls.quality,
      presentation: { version: 2, look: 'cinematic', quality: 'auto', pixelGrid: controls.grid,
        pixelScale: 'original', scaling: 'fit', buildPixelDetail: false } });
    await window.__SMW.rangeReady?.({ timeoutMs: 120000 });
    window.__SMW.perf?.setFixtureLevel(controls.quality);
    return { durationMs: window.__SMW.durationMs, songSeed: window.__SMW.songSeed,
      clockApi: 'production beginBulkExport/renderExportFrame' };
  }, args);
}

async function captureFrame(page, timeMs, args) {
  const frame = await page.evaluate(async ({ timeMs, width, height }) => {
    const smw = window.__SMW;
    const drawAt = () => {
      const historical = window.__touringReviewClock;
      if (!historical?.historical) return smw.renderExportFrame(timeMs);
      const stepMs = 1000 / 60;
      while (historical.timeMs + stepMs <= timeMs + 0.00001) {
        historical.timeMs += stepMs;
        smw.sim.step(stepMs, historical.timeMs);
      }
      smw.renderer.draw(smw.sim, 0);
      const canvas = document.querySelector('#stage');
      return { presented: true, draws: 1, width: canvas.width, height: canvas.height, timeMs: historical.timeMs };
    };
    drawAt();
    if (await smw.rangeSettle?.({ timeoutMs: 120000 })) drawAt();
    // Exclude first-use allocation and fixed simulation catch-up from the
    // counted redraw. Neither number describes live frame delivery.
    window.__gl.reset();
    const cast = (smw.renderer.canvasRenderer || smw.renderer).trioCast;
    const originalCastDraw = cast?.draw;
    let actorView = null;
    if (cast) cast.draw = function (context, ...parameters) {
      const m = context.getTransform();
      actorView = { matrix: [m.a, m.b, m.c, m.d, m.e, m.f], width: context.canvas.width,
        alpha: context.globalAlpha, composite: context.globalCompositeOperation,
        presentation: parameters[2] ? { ...parameters[2] } : null };
      return originalCastDraw.call(this, context, ...parameters);
    };
    const before = performance.now();
    let clock;
    try { clock = drawAt(); } finally { if (cast) cast.draw = originalCastDraw; }
    const redrawWallMs = performance.now() - before;
    const operations = structuredClone({ by: window.__gl.by, presenter: window.__gl.presenter,
      canvas2d: window.__gl.canvas2d, waits: window.__gl.waits });
    if (!clock.presented || clock.draws !== 1 || clock.width !== width || clock.height !== height) throw new Error(`wrong export presentation ${JSON.stringify(clock)}`);
    if (Math.abs(clock.timeMs - timeMs) > 1000 / 60 + 0.01) throw new Error(`export clock drift: ${clock.timeMs} vs ${timeMs}`);
    const sim = smw.sim, mgr = sim.biomes;
    const draw = cast?.lastDraw;
    const sky = mgr.touringSkyDraw || mgr._touringSkyDraw;
    const source = mgr.touringBackdrop;
    const route = sim.touringRoute;
    const renderedWorldX = actorView?.presentation?.worldX ?? sim.worldX;
    const progress = route?.progressAt(renderedWorldX);
    const heardTime = sim.heardTimeMs ?? sim.timeMs;
    const crossing = sim.trio?.valleyCrossing?.(renderedWorldX, heardTime);
    const viewStart = renderedWorldX - sim.trio?.originX;
    const details = route?.features(viewStart, viewStart + sim.stageW);
    const valley = route ? { worldX: renderedWorldX, progress, routePositionM: progress * source.valley.routeLengthM,
      rise: route.baseGroundY - route.heightAt(renderedWorldX), fields: details.fields, narrows: details.narrows,
      crossing: crossing ? {
        name: crossing.creek.name, kind: crossing.kind, progress: crossing.progress,
        x: crossing.x, width: crossing.width, deckY: crossing.deckY,
        riders: sim.trio.valleyRiders(renderedWorldX, heardTime),
      } : null } : null;
    const currentSkyDraw = !!sky?.midasus && Math.abs(sky.timeMs - (sim.heardTimeMs ?? sim.timeMs)) < 1;
    const actors = { midio: !!draw?.midio, broshi: !!draw?.broshi,
      midasus: !!draw?.midasus || !!draw?.voyageActive && currentSkyDraw,
      voyageActive: !!draw?.voyageActive, skyDraw: currentSkyDraw, drawCount: cast?.drawCount ?? 0 };
    const canvas = document.querySelector('#stage');
    const thumb = document.createElement('canvas'); thumb.width = 64; thumb.height = 36;
    const ctx = thumb.getContext('2d', { willReadFrequently: true }); ctx.drawImage(canvas, 0, 0, 64, 36);
    // The image inspection read is deliberately outside operation counters.
    const thumbnail = [...ctx.getImageData(0, 0, 64, 36).data];
    const pngData = canvas.toDataURL('image/png').split(',')[1];
    let actorPngData = null, midioBounds = null;
    if (cast && actorView) {
      // A transparent ground-pass reference, after the measured frame. It
      // deliberately omits the deep-sky voyage, which belongs to the full
      // picture. Reuse the real draw method at its recorded scene transform.
      const isolated = document.createElement('canvas'); isolated.width = width; isolated.height = height;
      const actorCtx = isolated.getContext('2d'), scale = width / actorView.width;
      actorCtx.setTransform(...actorView.matrix.map(value => value * scale));
      actorCtx.globalAlpha = actorView.alpha; actorCtx.globalCompositeOperation = actorView.composite;
      const savedCount = cast.drawCount, savedDraw = cast.lastDraw;
      const originalMidioDraw = cast._drawMidio;
      if (typeof originalMidioDraw === 'function') cast._drawMidio = function (target, ...args) {
        const move = target.moveTo, line = target.lineTo;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, points = 0, finite = true;
        const record = (x, y) => {
          const m = target.getTransform(), px = m.a * x + m.c * y + m.e, py = m.b * x + m.d * y + m.f;
          if (!Number.isFinite(px) || !Number.isFinite(py)) { finite = false; return; }
          minX = Math.min(minX, px); maxX = Math.max(maxX, px);
          minY = Math.min(minY, py); maxY = Math.max(maxY, py); points++;
        };
        target.moveTo = function (x, y) { record(x, y); return move.call(this, x, y); };
        target.lineTo = function (x, y) { record(x, y); return line.call(this, x, y); };
        try { return originalMidioDraw.call(this, target, ...args); }
        finally {
          target.moveTo = move; target.lineTo = line;
          midioBounds = { minX, minY, maxX, maxY, points, finite,
            visible: finite && points > 0 && maxX > 0 && maxY > 0 && minX < width && minY < height };
        }
      };
      try { cast.draw(actorCtx, sim, 1, actorView.presentation); }
      finally { cast._drawMidio = originalMidioDraw; cast.drawCount = savedCount; cast.lastDraw = savedDraw; }
      actorPngData = isolated.toDataURL('image/png').split(',')[1];
    }
    return { timeMs, actualTimeMs: clock.timeMs, redrawWallMs, operations, actors, midioBounds,
      terrainProfiles: Object.keys(mgr.terrainProfiles || {}).length, songTerrain: !!mgr.songTerrain,
      backdrop: mgr.touringRangeDraw ? { ...mgr.touringRangeDraw,
        sourceChecksum: source?.valley?.sourceChecksum ?? source?.sourceChecksum,
        sourceSamples: source?.valley?.nearSkyline.length ?? source?.units?.length,
        sourceFarSamples: source?.valley?.farSkyline.length ?? null,
        profileBytes: source?.units?.byteLength ?? null, stripSets: mgr.strips.entries.size } : null,
      valley, reflection: structuredClone(mgr.touringWaterDraw || null),
      nightSky: structuredClone(mgr.touringStarDraw || null),
      skySecrets: structuredClone(mgr.touringMessageDraw || null),
      dancingRidge: structuredClone(mgr.touringDancingDraw || null),
      landmarks: structuredClone(mgr.touringLandmarkDraw || []),
      residency: mgr.residency?.snapshot?.() || null, quality: smw.perfLevel,
      state: { heardTimeMs: sim.heardTimeMs, worldX: sim.worldX, worldId: sim.worldId,
        actorClockMs: sim.trio?.clockMs ?? null, actorWorldX: sim.trio?.worldX ?? null,
        camera: { x: sim.camera?.x ?? null, y: sim.camera?.y ?? null, zoom: sim.camera?.zoom ?? null },
        biome: mgr.currentBlend ? { from: mgr.currentBlend.from, to: mgr.currentBlend.to, t: mgr.currentBlend.t } : null },
      presentation: structuredClone(smw.presentationDiagnostics || null),
      renderer: (() => {
        const gl = smw.renderer.output?.cinematic?.gl || smw.sim.biomes.rangePresentation?.scene?.renderer?.getContext?.();
        if (!gl) return { type: 'Canvas2D', gpu: null, vendor: null };
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        return { type: 'WebGL', gpu: gl.getParameter(info?.UNMASKED_RENDERER_WEBGL || gl.RENDERER),
          vendor: gl.getParameter(info?.UNMASKED_VENDOR_WEBGL || gl.VENDOR) };
      })(),
      actorReference: actorPngData ? 'Transparent ground-pass actor re-render, excluded from operation counts; deep-sky Midasus appears in full frame.' : null,
      thumbnail, pngData, actorPngData };
  }, { timeMs, width: args.width, height: args.height });
  frame.blank = blankFrame(frame.thumbnail);
  delete frame.thumbnail;
  frame.operations = summarizeOperations(frame.operations);
  return frame;
}

async function reviewSource(browser, source, mode, args, out, installCounters) {
  const snapshot = await snapshotSource(source);
  const server = await serveSnapshot(snapshot);
  const expectValley = mode === 'target' && args.valleyFeatures;
  const run = { mode, source: path.resolve(source), sourceDigest: snapshot.digest, expectValley,
    requireFullResolutionRidge: mode === 'target',
    sceneMode: mode === 'target' || args.beforeTouring ? 'touring' : 'engineering-landscape',
    terrainRequests: [], skylineRequests: [], externalRequests: [], errors: [], frames: [], seekChecks: [],
    scope: 'Fixed export clock; operation counts and accounted graphics bytes. Redraw wall times include host rasterization and are not live FPS or GPU timings.' };
  let context;
  try {
    context = await browser.newContext({ viewport: { width: args.width, height: args.height }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    await context.addInitScript(seedBrowserConstruction, args.seed);
    await context.addInitScript(installSeedReceiver);
    await context.addInitScript(installCounters);
    await context.addInitScript(() => {
      const Native = window.AudioContext;
      window.AudioContext = class extends Native { constructor(options = {}) { super({ ...options, sampleRate: 48000 }); } };
    });
    const origin = new URL(server.url).origin;
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (mode === 'target' && (url.pathname === VALLEY_SKYLINE_PATH
        || TOURING_RANGES.some(range => url.pathname === skylinePath(range.id)))) run.skylineRequests.push(url.pathname);
      else if (isTerrainPayload(url.href)) run.terrainRequests.push(url.pathname);
      if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
      run.externalRequests.push(url.origin + url.pathname);
      return route.abort();
    });
    const page = await context.newPage(); page.setDefaultTimeout(60000);
    page.on('pageerror', error => run.errors.push(error.message));
    await page.goto(entryUrl(server.url, args, mode));
    const lyrics = page.locator('#lyricGroundingBtn');
    if (await lyrics.count() && await lyrics.getAttribute('aria-pressed') === 'true') await lyrics.evaluate(button => button.click());
    await page.locator('#fileInput').setInputFiles(path.resolve(args.audio));
    await page.waitForFunction(() => window.__SMW?.sim || window.__SMW_EXPORT_ERROR
      || [...document.querySelectorAll('.worldCardPlayBtn')].some(button => button.getBoundingClientRect().width > 0), null, { timeout: 300000 });
    if (!await page.evaluate(() => !!window.__SMW?.sim)) {
      await page.locator('[data-base-world-id="alpine"] .worldCardPlayBtn').click();
      await page.waitForFunction(() => !!window.__SMW?.sim || window.__SMW_EXPORT_ERROR, null, { timeout: 300000 });
    }
    const modern = await page.evaluate(() => typeof window.__SMW?.beginBulkExport === 'function');
    if (modern) await page.waitForFunction(() => window.__SMW?.exportReady || window.__SMW_EXPORT_ERROR, null, { timeout: 300000 });
    const exportError = await page.evaluate(() => window.__SMW_EXPORT_ERROR || null);
    assert.equal(exportError, null, `audio/export preparation: ${exportError}`);
    const ready = await armExport(page, args);
    Object.assign(run, ready);
    const checkpoints = expectValley ? await valleyCheckpoints(page) : [];
    if (expectValley) assert.equal(checkpoints.length, 5, 'missing creek or spur review checkpoints');
    run.valleyCheckpoints = checkpoints;
    const times = [...new Set([...args.times, ...checkpoints.map(point => point.timeMs)])].sort((a, b) => a - b);
    assert.ok(ready.durationMs >= Math.max(...times), `audio too short (${ready.durationMs} ms)`);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    for (const timeMs of times) {
      const frame = await captureFrame(page, timeMs, args);
      const bytes = Buffer.from(frame.pngData, 'base64'); delete frame.pngData;
      frame.sha256 = sha256(bytes); frame.png = `${mode}-${timeMs}.png`;
      if (frame.actorPngData) {
        frame.actorPng = `${mode}-${timeMs}.actors.png`;
        await fs.writeFile(path.join(out, frame.actorPng), Buffer.from(frame.actorPngData, 'base64'));
      }
      delete frame.actorPngData;
      const { metrics } = await cdp.send('Performance.getMetrics');
      frame.heapUsedBytes = metrics.find(metric => metric.name === 'JSHeapUsedSize')?.value ?? null;
      await fs.writeFile(path.join(out, frame.png), bytes);
      run.frames.push(frame);
      console.log(`${mode} ${timeMs} ms: ${frame.operations.canvas2d.ops} Canvas operations, ${frame.operations.sceneDraws} scene GL draws`);
      await fs.writeFile(path.join(out, `${mode}.json`), JSON.stringify(run, null, 2));
    }
    // A later -> earlier -> later cold-rebuild sequence exercises backward
    // seek reconstruction. Each target is replayed from the same reset seed.
    const crossingSeek = checkpoints.find(point => point.kind === 'houseboat');
    const tagSeek = run.frames.findLast(frame => frame.landmarks?.some(tag => tag.kind === 'ridge'));
    const seekTimes = [...new Set([tagSeek?.timeMs, crossingSeek?.timeMs ?? times[Math.min(2, times.length - 1)], times[0]])]
      .filter(Number.isFinite);
    for (const timeMs of modern ? seekTimes : []) {
      const attempts = [];
      for (let i = 0; i < 2; i++) {
        await armExport(page, args);
        const frame = await captureFrame(page, timeMs, args);
        attempts.push({ sha256: sha256(Buffer.from(frame.pngData, 'base64')), state: frame.state });
      }
      run.seekChecks.push({ timeMs, equalPixels: attempts[0].sha256 === attempts[1].sha256,
        equalState: JSON.stringify(attempts[0].state) === JSON.stringify(attempts[1].state), attempts });
    }
    run.terrainRequests = [...new Set(run.terrainRequests)];
    run.skylineRequests = [...new Set(run.skylineRequests)];
    run.problems = reviewProblems(run); run.status = run.problems.length ? 'failed' : 'passed';
  } catch (error) {
    run.errors.push(error.stack || error.message); run.problems = reviewProblems(run); run.status = 'failed';
  } finally {
    await context?.close(); await server.close();
    await fs.writeFile(path.join(out, `${mode}.json`), JSON.stringify(run, null, 2));
  }
  return run;
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseReviewArgs(argv);
  if (args.help) {
    console.log('Usage: node tools/touring-trio-review.mjs --out NEW_DIR [--source CHECKOUT] [--before CHECKOUT --before-touring] [--audio WAV] [--times 8000,64000,180000,340000,500000] [--valley-features] [--width 1280 --height 720] [--grid classicPlus] [--quality 0] [--seed 315] [--browser FILE] [--hardware-gpu]');
    return;
  }
  const out = path.resolve(args.out);
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.mkdir(out); // A run must never replace an earlier capture.
  const report = { version: 1, status: 'failed', controls: args, runs: [],
    scope: 'Muted headless fixed-clock review. No live frame-rate, GPU-time, physical-device or JOYING claim.' };
  let browser;
  try {
    report.audioSha256 = sha256(await fs.readFile(path.resolve(args.audio)));
    const { chromium } = await import('playwright');
    const { installCounters } = await import('./range-frame-cost.mjs');
    browser = await chromium.launch({ headless: true,
      ...(args.browser || process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: args.browser || process.env.PLAYWRIGHT_CHROMIUM_PATH } : {}),
      args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required',
        ...(args.hardware ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])] });
    report.browserVersion = browser.version();
    if (args.before) report.runs.push(await reviewSource(browser, args.before, 'before', args, out, installCounters));
    report.runs.push(await reviewSource(browser, args.source, 'target', args, out, installCounters));
    report.status = report.runs.every(run => run.status === 'passed') ? 'passed' : 'failed';
  } catch (error) { report.error = error.stack || error.message; }
  finally {
    await browser?.close();
    await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    const figures = report.runs.flatMap(run => run.frames.map(frame => `<figure><figcaption>${run.mode} · ${(frame.timeMs / 1000).toFixed(0)} s</figcaption><img src="${frame.png}"></figure>`
      + (frame.actorPng ? `<figure><figcaption>Ground-pass actor reference · ${(frame.timeMs / 1000).toFixed(0)} s</figcaption><img src="${frame.actorPng}"></figure>` : ''))).join('');
    await fs.writeFile(path.join(out, 'index.html'), '<!doctype html><meta charset="utf-8"><title>Touring Trio review</title><style>body{margin:24px;background:#10212b;color:#e6f3f5;font:16px system-ui}figure{display:inline-block;margin:12px}img{width:640px;max-width:90vw}figcaption{padding:8px}</style><h1>Touring Trio fixed-clock review</h1><p>Muted real audio. Fixed-clock images and operation counts; these are not live FPS measurements.</p>' + figures);
  }
  console.log(`Review ${report.status}: ${path.join(out, 'report.json')}`);
  if (report.status !== 'passed') process.exitCode = 1;
  return report;
}

async function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    const [invoked, current] = await Promise.all([fs.realpath(process.argv[1]), fs.realpath(fileURLToPath(import.meta.url))]);
    return process.platform === 'win32' ? invoked.toLowerCase() === current.toLowerCase() : invoked === current;
  } catch { return false; }
}

if (await isMainModule()) {
  try { await main(); } catch (error) { console.error(error.stack || error.message); process.exitCode = 1; }
}
