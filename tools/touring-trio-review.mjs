// Real audio, fixed export clock, muted isolated browser. This records picture,
// operation and ownership evidence; export wall time is never delivered FPS.
// node tools/touring-trio-review.mjs --out .smoke/review [--audio song.wav]
//   [--before CHECKOUT --before-touring] [--browser chrome.exe]
//   [--clip START:DURMS:FPS]... fixed-clock frame sequences (clip/<run>-<start>/NNNN.png + GIF)
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { snapshotSource, serveSnapshot, sha256 } from './lib/visual-evaluation-server.mjs';
import { seedBrowserConstruction, installSeedReceiver } from './lib/landscape-browser.mjs';
import { blankFrame } from './lib/visual-evaluation.mjs';
import { TOURING_RANGES } from '../src/world/TouringRangeCatalog.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REVIEW_TIMES_MS = Object.freeze([8000, 64000, 180000, 340000, 500000]);
export const MAX_CLIP_FRAMES = 600;

/** `START:DURMS:FPS` -> a clip of fixed-clock frames at start + i*1000/fps. */
export function parseClip(spec) {
  const parts = String(spec).split(':');
  if (parts.length !== 3 || parts.some(p => !/^\d+(\.\d+)?$/.test(p))) throw new Error(`clip must be START:DURMS:FPS, got ${spec}`);
  const [startMs, durationMs, fps] = parts.map(Number);
  if (!Number.isInteger(fps) || fps < 1 || fps > 60) throw new Error('clip fps must be an integer 1–60');
  if (!(durationMs > 0)) throw new Error('clip duration must be positive');
  const frames = Math.ceil(durationMs * fps / 1000 - 1e-9);
  if (frames > MAX_CLIP_FRAMES) throw new Error(`clip has ${frames} frames; at most ${MAX_CLIP_FRAMES}`);
  return { startMs, durationMs, fps, frames, times: Array.from({ length: frames }, (_, i) => startMs + i * 1000 / fps) };
}

const DEFAULT_AUDIO = 'C:/Users/aeple/midio-dual-summits/.smoke/dual-summits-after-final/classicPlus/review-audio/audio.wav';

export function parseReviewArgs(argv) {
  if (argv.length === 1 && ['--help', '-h'].includes(argv[0])) return { help: true };
  const args = { source: root, audio: DEFAULT_AUDIO, times: [...REVIEW_TIMES_MS], width: 1280, height: 720,
    grid: 'classicPlus', seed: 315, quality: 0, hardware: false, beforeTouring: false, clips: [] };
  const keys = new Set(['out', 'source', 'before', 'audio', 'times', 'width', 'height', 'grid', 'seed', 'quality', 'browser']);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--hardware-gpu') { args.hardware = true; continue; }
    if (argv[i] === '--before-touring') { args.beforeTouring = true; continue; }
    if (argv[i] === '--clip') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error('missing value for --clip');
      args.clips.push(parseClip(argv[++i]));
      continue;
    }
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
  if (new Set(args.clips.map(c => c.startMs)).size !== args.clips.length) throw new Error('clips must start at distinct times');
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
      const source = TOURING_RANGES.find(range => range.id === frame.backdrop?.id);
      if (!source) problems.push(`missing real range backdrop at ${at}`);
      else if (frame.backdrop.sourceChecksum !== source.sourceChecksum) problems.push(`unverified range source at ${at}`);
      if (frame.backdrop?.stripSets) problems.push(`unused mountain strip bitmaps at ${at}`);
      if (run.requireFullResolutionRidge && (frame.dancingRidge?.resolution !== 'output'
        || frame.dancingRidge?.extraCanvasBytes !== 0)) problems.push(`Dancing Ridge is not a direct output layer at ${at}`);
    }
    const r = frame.residency;
    if (r && (r.overcommits || r.liveBytes + r.pendingBytes > r.budgetBytes)) problems.push(`graphics overcommit at ${at}`);
  }
  if (run.mode === 'target' && run.skylineRequests?.length) {
    const expected = new Set((run.frames || []).map(frame => `/src/world/terrain/ranges/${frame.backdrop?.id}.js`));
    if (expected.size !== 1 || run.skylineRequests.length !== 1 || !expected.has(run.skylineRequests[0])) {
      problems.push('unexpected or duplicate skyline payloads');
    }
  }
  for (const seek of run.seekChecks || []) if (!seek.equalPixels || !seek.equalState) problems.push(`nondeterministic cold seek at ${seek.timeMs} ms`);
  for (const clip of run.clips || []) {
    if (clip.blankFrames) problems.push(`${clip.blankFrames} blank clip frames from ${clip.startMs} ms`);
    if (!clip.coldSeek?.equalPixels || !clip.coldSeek?.equalTime) problems.push(`clip frame differs from a cold-seek still at ${clip.coldSeek?.timeMs ?? clip.startMs} ms`);
  }
  return problems;
}

export function entryUrl(url, args, mode) {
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
        sourceChecksum: mgr.touringBackdrop?.sourceChecksum, sourceSamples: mgr.touringBackdrop?.units.length,
        profileBytes: mgr.touringBackdrop?.units.byteLength, stripSets: mgr.strips.entries.size } : null,
      nightSky: structuredClone(mgr.touringStarDraw || null),
      skySecrets: structuredClone(mgr.touringMessageDraw || null),
      dancingRidge: structuredClone(mgr.touringDancingDraw || null),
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

/** One fixed-clock frame for a clip: the production export clock and draw,
 * the same settle-and-redraw the stills use, and one PNG. No counters, no
 * actor re-render: a clip is picture evidence, not an operation count. */
async function clipFrame(page, timeMs) {
  return page.evaluate(async (timeMs) => {
    const smw = window.__SMW;
    let clock = smw.renderExportFrame(timeMs);
    if (await smw.rangeSettle?.({ timeoutMs: 120000 })) clock = smw.renderExportFrame(timeMs);
    const canvas = document.querySelector('#stage');
    const thumb = document.createElement('canvas'); thumb.width = 64; thumb.height = 36;
    const ctx = thumb.getContext('2d', { willReadFrequently: true }); ctx.drawImage(canvas, 0, 0, 64, 36);
    return { actualTimeMs: clock.timeMs, thumbnail: [...ctx.getImageData(0, 0, 64, 36).data],
      pngData: canvas.toDataURL('image/png').split(',')[1] };
  }, timeMs);
}

function writeGif(dir, fps, gifPath) {
  const probe = spawnSync('ffmpeg', ['-hide_banner', '-version'], { encoding: 'utf8' });
  if (probe.status !== 0) return { gif: null, gifNote: 'ffmpeg not on PATH; frames only' };
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(fps), '-i', path.join(dir, '%04d.png'),
    '-vf', 'scale=640:-2:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=4', '-loop', '0', gifPath], { encoding: 'utf8' });
  return result.status === 0 ? { gif: path.basename(gifPath), gifNote: '640 px wide preview; the PNG frames are the evidence' }
    : { gif: null, gifNote: `ffmpeg failed: ${(result.stderr || '').trim().slice(0, 300)}` };
}

async function captureClip(page, clip, args, out, mode) {
  const name = `${mode}-${clip.startMs}`;
  const rel = `clip/${name}`;
  const dir = path.join(out, 'clip', name);
  await fs.mkdir(dir, { recursive: true });
  // A clip starts from a fresh export (the same reset every still uses), so
  // its frames follow continuous play from 0 rather than a previous capture.
  await armExport(page, args);
  const frames = [];
  let blankFrames = 0;
  for (let i = 0; i < clip.times.length; i++) {
    const frame = await clipFrame(page, clip.times[i]);
    const bytes = Buffer.from(frame.pngData, 'base64');
    if (blankFrame(frame.thumbnail)) blankFrames++;
    const file = `${String(i).padStart(4, '0')}.png`;
    await fs.writeFile(path.join(dir, file), bytes);
    frames.push({ i, timeMs: clip.times[i], actualTimeMs: frame.actualTimeMs, sha256: sha256(bytes), png: `${rel}/${file}` });
  }
  // Clip frame t must equal the cold-seek still at t: re-arm and draw the
  // middle frame's instant directly.
  const probe = frames[Math.floor(frames.length / 2)];
  await armExport(page, args);
  const cold = await clipFrame(page, probe.timeMs);
  const coldSha = sha256(Buffer.from(cold.pngData, 'base64'));
  const coldSeek = { timeMs: probe.timeMs, frame: probe.i, clipActualTimeMs: probe.actualTimeMs, coldActualTimeMs: cold.actualTimeMs,
    equalTime: cold.actualTimeMs === probe.actualTimeMs, equalPixels: coldSha === probe.sha256, clipSha256: probe.sha256, coldSha256: coldSha };
  const gif = writeGif(dir, clip.fps, path.join(out, 'clip', `${name}.gif`));
  console.log(`${mode} clip ${clip.startMs} ms: ${frames.length} frames, cold-seek ${coldSeek.equalPixels && coldSeek.equalTime ? 'equal' : 'DIFFERENT'}`);
  return { startMs: clip.startMs, durationMs: clip.durationMs, fps: clip.fps, dir: rel, frames, blankFrames, coldSeek,
    gif: gif.gif ? `clip/${gif.gif}` : null, gifNote: gif.gifNote };
}

async function reviewSource(browser, source, mode, args, out, installCounters) {
  const snapshot = await snapshotSource(source);
  const server = await serveSnapshot(snapshot);
  const run = { mode, source: path.resolve(source), sourceDigest: snapshot.digest,
    requireFullResolutionRidge: mode === 'target',
    sceneMode: mode === 'target' || args.beforeTouring ? 'touring' : 'engineering-landscape',
    terrainRequests: [], skylineRequests: [], externalRequests: [], errors: [], frames: [], seekChecks: [], clips: [],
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
      if (mode === 'target' && TOURING_RANGES.some(range => url.pathname === `/src/world/terrain/ranges/${range.id}.js`)) run.skylineRequests.push(url.pathname);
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
    assert.ok(ready.durationMs >= Math.max(...args.times), `audio too short (${ready.durationMs} ms)`);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    for (const timeMs of args.times) {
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
    const seekTimes = [...new Set([args.times[Math.min(2, args.times.length - 1)], args.times[0]])];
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
    for (const clip of modern ? args.clips : []) {
      run.clips.push(await captureClip(page, clip, args, out, mode));
      await fs.writeFile(path.join(out, `${mode}.json`), JSON.stringify(run, null, 2));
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
    console.log('Usage: node tools/touring-trio-review.mjs --out NEW_DIR [--source CHECKOUT] [--before CHECKOUT --before-touring] [--audio WAV] [--times 8000,64000,180000,340000,500000] [--width 1280 --height 720] [--grid classicPlus] [--quality 0] [--seed 315] [--clip START:DURMS:FPS]... [--browser FILE] [--hardware-gpu]');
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
      + (frame.actorPng ? `<figure><figcaption>Ground-pass actor reference · ${(frame.timeMs / 1000).toFixed(0)} s</figcaption><img src="${frame.actorPng}"></figure>` : ''))).join('')
      + report.runs.flatMap(run => (run.clips || []).filter(clip => clip.gif).map(clip => `<figure><figcaption>${run.mode} clip · ${(clip.startMs / 1000).toFixed(0)} s, ${clip.durationMs / 1000} s at ${clip.fps} fps</figcaption><img src="${clip.gif}"></figure>`)).join('');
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
