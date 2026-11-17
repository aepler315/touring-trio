#!/usr/bin/env node
// Package a finished touring-trio review (.smoke/<run> written by
// tools/touring-trio-review.mjs) into a bundle a language model can read.
//
//   node tools/review-llm-export.mjs --run .smoke/<run> --out .smoke/<new-dir>
//     [--stride 4] [--columns 6] [--crop X,Y,W,H] [--sync .smoke/<sync-run>]
//     [--notes NOTES.md] [--with-audio] [--no-zip]
//
// Most models read still images, not video: a GIF arrives as one frame and
// an MP4 is not readable at all by many of them. So the bundle's primary
// evidence is labelled contact sheets that put the BEFORE frame directly
// above the AFTER (target) frame at the same heard time, plus a paired
// still per review time. For video-capable models it also writes one MP4
// per clip with BEFORE stacked over AFTER and the heard time burned in.
// index.md is the reading guide; manifest.json carries per-tile times,
// cold-seek results and run status, with local paths and pixels stripped.
// --notes inserts a markdown file under the title of index.md: say there
// what the AFTER build is meant to change, so a model knows what to judge.
// --crop cuts every clip frame to a source-pixel rectangle (the actors'
// band, say) so the sheets spend their pixels on the motion being judged.
// Keep the floor in it: 300,130,800,560 on a 1280x720 review holds all three
// actors down to their feet. A crop is resolved once against the review's
// frame size: an origin outside the frame is rejected, a rectangle running
// past the edge is shrunk to fit (and said so), and that one rectangle sizes
// every tile, blank padding included.
//
// The review audio is private: MP4s are silent unless --with-audio is
// passed, and the bundle lives under .smoke, which is never committed.
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PNG } from 'pngjs';
import { contactSheet } from './lib/scenic-render.mjs';

// Sheets stay within ~1536 px on each side: about the largest image most
// models take without downscaling it themselves.
const SHEET_EDGE = 1536;
const LABEL_BAR = 14; // contactSheet's label strip
const STILL_TILE_WIDTH = 768;
const VIDEO_WIDTH = 640;
const FONT = 'C\\:/Windows/Fonts/consola.ttf';

export function parseArgs(argv) {
  const args = { stride: 4, columns: 6, crop: null, zip: true, withAudio: false, sync: null, notes: null };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--no-zip') { args.zip = false; continue; }
    if (key === '--with-audio') { args.withAudio = true; continue; }
    if (!['--run', '--out', '--stride', '--columns', '--crop', '--sync', '--notes'].includes(key)) throw new Error(`unknown argument ${key}`);
    const value = argv[++i];
    if (!value || value.startsWith('--')) throw new Error(`missing value for ${key}`);
    args[key.slice(2)] = ['--stride', '--columns'].includes(key) ? Number(value) : value;
  }
  if (!args.run || !args.out) throw new Error('--run and --out are required');
  if (!Number.isInteger(args.stride) || args.stride < 1) throw new Error('--stride must be a positive integer');
  if (!Number.isInteger(args.columns) || args.columns < 1 || args.columns > 12) throw new Error('--columns must be an integer 1-12');
  if (args.crop) {
    const c = args.crop.split(',').map(Number);
    if (c.length !== 4 || c.some(v => !Number.isInteger(v) || v < 0) || !c[2] || !c[3]) throw new Error('--crop must be X,Y,W,H in source pixels');
    args.crop = { x: c[0], y: c[1], w: c[2], h: c[3] };
  }
  return args;
}

/** Heard-time label for a tile: "B 56.133S #4". */
export function tileLabel(side, timeMs, index) {
  return `${side} ${(timeMs / 1000).toFixed(3)}S #${index}`;
}

/** Frame indices sampled every `stride`, chunked into sheets of `perSheet`. */
export function sheetPlan(frameCount, stride, perSheet) {
  const picks = [];
  for (let i = 0; i < frameCount; i += stride) picks.push(i);
  const sheets = [];
  for (let s = 0; s < picks.length; s += perSheet) sheets.push(picks.slice(s, s + perSheet));
  return sheets;
}

const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const seconds = ms => `${(ms / 1000).toFixed(ms % 1000 ? 3 : 0)} s`;

/** The crop as it will be cut from a width x height frame: an origin outside
 * the frame throws, a rectangle running past the edge shrinks to fit. */
export function resolveCrop(crop, width, height) {
  if (!crop) return { crop: null, clamped: false };
  if (!(width > 0 && height > 0)) throw new Error('--crop: the review does not record its frame size');
  if (crop.x >= width || crop.y >= height) throw new Error(`--crop origin (${crop.x}, ${crop.y}) is outside the ${width}x${height} frame`);
  const w = Math.min(crop.w, width - crop.x), h = Math.min(crop.h, height - crop.y);
  return { crop: { x: crop.x, y: crop.y, w, h }, clamped: w !== crop.w || h !== crop.h };
}

/** A source PNG, cut to the resolved `crop` when given. */
async function framePng(file, crop) {
  if (!crop) return file;
  const src = PNG.sync.read(await fs.readFile(file));
  const { x, y, w, h } = crop;
  if (x + w > src.width || y + h > src.height) throw new Error(`${path.basename(file)} is ${src.width}x${src.height}, smaller than the crop`);
  const dst = new PNG({ width: w, height: h });
  for (let r = 0; r < h; r++) src.data.copy(dst.data, r * w * 4, ((y + r) * src.width + x) * 4, ((y + r) * src.width + x + w) * 4);
  return PNG.sync.write(dst);
}

function blankPng(width, height) {
  const png = new PNG({ width, height });
  for (let i = 0; i < png.data.length; i += 4) png.data.set([24, 26, 30, 255], i);
  return PNG.sync.write(png);
}

/** Tile width and pair rows per sheet so the sheet stays within SHEET_EDGE
 * on both sides. One BEFORE+AFTER pair row always fits: on a wide frame with
 * few columns the tile narrows until it does. */
export function pairRowsPerSheet(columns, frameWidth, frameHeight) {
  const tall = w => 2 * (Math.round((w * frameHeight) / frameWidth) + LABEL_BAR);
  let tileWidth = Math.min(Math.floor(SHEET_EDGE / columns), Math.floor(((SHEET_EDGE / 2 - LABEL_BAR) * frameWidth) / frameHeight));
  while (tileWidth > 1 && tall(tileWidth) > SHEET_EDGE) tileWidth--;
  return { tileWidth, pairRows: Math.max(1, Math.floor(SHEET_EDGE / tall(tileWidth))) };
}

/** Tile order of one sheet: for each row of `columns` picks, a BEFORE row
 * then an AFTER row at the same frame indices, a short final row padded with
 * blank tiles (frame null) so the two stay column-aligned. */
export function sheetLayout(picks, columns) {
  const tiles = [];
  for (let r = 0; r < picks.length; r += columns) {
    const row = picks.slice(r, r + columns);
    for (const side of ['B', 'A']) {
      for (let c = 0; c < columns; c++) tiles.push({ side, frame: c < row.length ? row[c] : null });
    }
  }
  return tiles;
}

async function clipSheets(runDir, out, before, after, { stride, columns, crop, frameWidth, frameHeight }) {
  const n = Math.min(before.frames.length, after.frames.length);
  const tileW = crop ? crop.w : frameWidth, tileH = crop ? crop.h : frameHeight;
  const { tileWidth, pairRows } = pairRowsPerSheet(columns, tileW, tileH);
  const blank = blankPng(tileW, tileH);
  const sheets = [];
  for (const [k, picks] of sheetPlan(n, stride, columns * pairRows).entries()) {
    const pngs = [];
    const labels = [];
    for (const { side, frame: i } of sheetLayout(picks, columns)) {
      // Blank padding, not a repeated frame that would look real.
      if (i === null) { pngs.push(blank); labels.push(''); continue; }
      const clip = side === 'B' ? before : after;
      pngs.push(await framePng(path.join(runDir, clip.frames[i].png), crop));
      labels.push(tileLabel(side, clip.frames[i].timeMs, i));
    }
    const tiles = picks.map(i => ({ frame: i, timeMs: after.frames[i].timeMs, beforeSha256: before.frames[i].sha256, afterSha256: after.frames[i].sha256 }));
    const file = `clip-${after.startMs}-sheet-${String(k + 1).padStart(2, '0')}.png`;
    await contactSheet(pngs, { columns, labels, tileWidth, out: path.join(out, file) });
    sheets.push({ file, fromMs: tiles[0].timeMs, toMs: tiles[tiles.length - 1].timeMs, tiles });
  }
  return sheets;
}

function clipVideo(runDir, out, before, after, audio) {
  const file = `clip-${after.startMs}-before-over-after.mp4`;
  const label = (text, ms) => `drawtext=fontfile='${FONT}':fontsize=22:fontcolor=white:box=1:boxcolor=black@0.6:x=8:y=8:`
    + `text='${text}  %{eif\\:${ms}+n*1000/${after.fps}\\:d} ms'`;
  const inputs = ['-framerate', String(after.fps), '-i', path.join(runDir, before.dir, '%04d.png'),
    '-framerate', String(after.fps), '-i', path.join(runDir, after.dir, '%04d.png')];
  if (audio) inputs.push('-ss', String(after.startMs / 1000), '-t', String(after.durationMs / 1000), '-i', audio);
  const run = withText => spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...inputs, '-filter_complex',
    `[0:v]scale=${VIDEO_WIDTH}:-2:flags=lanczos${withText ? `,${label('BEFORE', before.startMs)}` : ''}[b];`
    + `[1:v]scale=${VIDEO_WIDTH}:-2:flags=lanczos${withText ? `,${label('AFTER', after.startMs)}` : ''}[a];[b][a]vstack[v]`,
    '-map', '[v]', ...(audio ? ['-map', '2:a', '-c:a', 'aac', '-b:a', '128k', '-shortest'] : []),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', '-movflags', '+faststart', path.join(out, file)], { encoding: 'utf8' });
  let result = run(true);
  let note = 'BEFORE on top, AFTER below; heard time burned in';
  if (result.status !== 0) { result = run(false); note = 'BEFORE on top, AFTER below (no burned-in labels: drawtext failed)'; }
  if (result.error || result.status !== 0) return { file: null, note: `ffmpeg failed: ${(result.stderr || String(result.error || '')).trim().slice(0, 300)}` };
  return { file, note: `${note}${audio ? '; with the review audio' : '; silent'}` };
}

function zipBundle(out) {
  const zip = `${out}.zip`;
  const tar = process.platform === 'win32' && existsSync('C:/Windows/System32/tar.exe') ? 'C:/Windows/System32/tar.exe' : null;
  const result = tar ? spawnSync(tar, ['-a', '-c', '-f', zip, '-C', path.dirname(out), path.basename(out)], { encoding: 'utf8' })
    : spawnSync('zip', ['-r', '-q', zip, path.basename(out)], { cwd: path.dirname(out), encoding: 'utf8' });
  return result.status === 0 ? zip : null;
}

// Absolute local paths (C:\..., V:/..., \\server\..., file:///..., /home/...)
// inside any string, e.g. a browser error naming a file: each is cut to its
// last part. Relative paths (clip/target-56000/0000.png) and URLs are kept.
const LOCAL_PATH = /(?:file:\/\/\/?)?(?:(?<!\w)[A-Za-z]:[\\/]|\\\\|(?<![\w.:/])\/(?=[\w.-]+\/))[^\s'"`<>|]*/g;
const localPathTail = match => `<local>/${match.split(/[\\/]/).filter(Boolean).pop() || ''}`;

/** A deep copy with every absolute local path inside a string cut to its tail. */
export function scrubLocalPaths(value) {
  if (typeof value === 'string') return value.replace(LOCAL_PATH, localPathTail);
  if (Array.isArray(value)) return value.map(scrubLocalPaths);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrubLocalPaths(v)]));
  return value;
}

const slimRun = run => ({ mode: run.mode, source: path.basename(run.source || ''), sourceDigest: run.sourceDigest, sceneMode: run.sceneMode,
  status: run.status, problems: run.problems, songSeed: run.songSeed, durationMs: run.durationMs, scope: run.scope,
  errors: run.errors, seekChecks: (run.seekChecks || []).map(s => ({ timeMs: s.timeMs, equalPixels: s.equalPixels, equalState: s.equalState })) });

/** manifest.json: what a reader needs, with no local path, no audio path and
 * no pixels. Only named fields of report.controls are copied. */
export function buildManifest({ report, runDir, stills = [], clips = [], audioIncluded = false, syncTable = null }) {
  const c = report.controls || {};
  return scrubLocalPaths({ version: 1, from: path.basename(runDir), status: report.status, scope: report.scope,
    controls: { times: c.times, width: c.width, height: c.height, grid: c.grid, seed: c.seed, beforeTouring: c.beforeTouring },
    audioSha256: report.audioSha256, audioIncluded: Boolean(audioIncluded), runs: (report.runs || []).map(slimRun), stills, clips, syncTable });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const runDir = path.resolve(args.run);
  const out = path.resolve(args.out);
  if (existsSync(out)) throw new Error(`${args.out} already exists`);
  const report = await readJson(path.join(runDir, 'report.json'));
  const runs = Object.fromEntries(report.runs.map(r => [r.mode, r]));
  const after = runs.target;
  const before = runs.before;
  if (!after) throw new Error('review has no target run');
  const { crop, clamped } = resolveCrop(args.crop, report.controls?.width, report.controls?.height);
  if (clamped) console.log(`--crop runs past the ${report.controls.width}x${report.controls.height} frame: using ${crop.w}x${crop.h} at (${crop.x}, ${crop.y})`);
  await fs.mkdir(out, { recursive: true });

  const stills = [];
  for (const frame of after.frames) {
    const pair = before?.frames.find(f => f.timeMs === frame.timeMs);
    const file = `still-${frame.timeMs}${pair ? '-before-over-after' : ''}.png`;
    const pngs = pair ? [path.join(runDir, pair.png), path.join(runDir, frame.png)] : [path.join(runDir, frame.png)];
    const labels = pair ? [`BEFORE ${seconds(frame.timeMs)}`, `AFTER ${seconds(frame.timeMs)}`] : [`AFTER ${seconds(frame.timeMs)}`];
    await contactSheet(pngs, { columns: 1, labels, tileWidth: STILL_TILE_WIDTH, out: path.join(out, file) });
    stills.push({ file, timeMs: frame.timeMs, before: pair ? { state: pair.state, actors: pair.actors, sha256: pair.sha256 } : null,
      after: { state: frame.state, actors: frame.actors, sha256: frame.sha256 } });
  }

  const audio = args.withAudio ? report.controls?.audio : null;
  if (args.withAudio && !(audio && existsSync(audio))) throw new Error('--with-audio: the review audio is not on disk');
  const clips = [];
  for (const clip of after.clips || []) {
    const pair = before?.clips?.find(c => c.startMs === clip.startMs);
    if (!pair) { clips.push({ startMs: clip.startMs, note: 'no BEFORE clip at this time; not exported' }); continue; }
    const sheets = await clipSheets(runDir, out, pair, clip, { stride: args.stride, columns: args.columns, crop,
      frameWidth: report.controls.width, frameHeight: report.controls.height });
    const video = clipVideo(runDir, out, pair, clip, audio);
    clips.push({ startMs: clip.startMs, durationMs: clip.durationMs, fps: clip.fps, stride: args.stride,
      sampledEveryMs: (1000 / clip.fps) * args.stride, crop, sheets, video: video.file, videoNote: video.note,
      coldSeek: { before: pair.coldSeek, after: clip.coldSeek }, blankFrames: { before: pair.blankFrames, after: clip.blankFrames } });
    console.log(`clip ${clip.startMs} ms: ${sheets.length} sheets, ${video.file ? 'mp4' : video.note}`);
  }

  let syncTable = null;
  if (args.sync) {
    syncTable = 'sync-table.md';
    await fs.copyFile(path.join(path.resolve(args.sync), 'sync-table.md'), path.join(out, syncTable));
  }

  const manifest = buildManifest({ report, runDir, stills, clips, audioIncluded: Boolean(audio), syncTable });
  await fs.writeFile(path.join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

  const notes = args.notes ? (await fs.readFile(path.resolve(args.notes), 'utf8')).trim() : null;
  const md = [
    `# Touring trio review: BEFORE vs AFTER (${path.basename(runDir)})`, '',
    ...(notes ? [notes, ''] : []),
    'Rendered by the production export clock at fixed heard times (headless, software WebGL). Frames are a pure function of heard time, so BEFORE and AFTER at the same time are directly comparable. This is picture evidence, not a frame-rate measurement.', '',
    `- BEFORE: ${before ? `\`${path.basename(before.source || '')}\` (digest ${before.sourceDigest?.slice(0, 12)}), status ${before.status}` : 'none'}`,
    `- AFTER: \`${path.basename(after.source || '')}\` (digest ${after.sourceDigest?.slice(0, 12)}), status ${after.status}`,
    `- Seed ${report.controls.seed}, ${report.controls.width}x${report.controls.height}; audio ${audio ? 'included in the MP4s' : 'not included (private)'}.`, '',
    '## How to read the contact sheets', '',
    'Each sheet has rows in pairs: a BEFORE row (tiles labelled `B`) directly above an AFTER row (tiles labelled `A`). Tiles in the same column show the same heard time. A label reads `B 56.133S #4`: side, heard time in seconds, frame index in the clip. Read left to right, then down. Exact per-tile times are in `manifest.json`.', '',
    '## Stills', '',
    ...stills.map(s => `- \`${s.file}\`: ${seconds(s.timeMs)}${s.before ? ', BEFORE on top, AFTER below' : ', AFTER only'}`), '',
    '## Clips', '',
    ...clips.flatMap(c => c.sheets ? [
      `### ${seconds(c.startMs)} for ${seconds(c.durationMs)} at ${c.fps} fps`, '',
      `Sheets sample every ${c.stride} frames (${c.sampledEveryMs.toFixed(1)} ms apart)${c.crop ? `, cropped to the ${c.crop.w}x${c.crop.h} px region at (${c.crop.x}, ${c.crop.y}) of each frame` : ''}. The MP4 shows the whole frame. Cold seek equals continuous play: BEFORE ${c.coldSeek.before?.equalPixels && c.coldSeek.before?.equalTime ? 'yes' : 'NO'}, AFTER ${c.coldSeek.after?.equalPixels && c.coldSeek.after?.equalTime ? 'yes' : 'NO'}.`, '',
      ...c.sheets.map(s => `- \`${s.file}\`: ${seconds(s.fromMs)} to ${seconds(s.toMs)}`),
      c.video ? `- \`${c.video}\`: full ${c.fps} fps motion, ${c.videoNote}` : `- video: ${c.videoNote}`, ''] : [`- ${seconds(c.startMs)}: ${c.note}`, '']),
    ...(syncTable ? ['## Sync measurements', '', 'See `sync-table.md` (headless replay on the fixed 120 Hz lattice).', ''] : []),
  ].join('\n');
  await fs.writeFile(path.join(out, 'index.md'), md);
  const zip = args.zip ? zipBundle(out) : null;
  console.log(`bundle: ${out}${zip ? `\nzip: ${zip}` : ''}`);
}

if (process.argv[1]?.endsWith('review-llm-export.mjs')) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
