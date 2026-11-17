// The trio sync table: replays synthetic grid fixtures and (optionally) a real
// song's analysis through TrioSyncScore, for this checkout and an older one.
// node tools/trio-sync-review.mjs --out .smoke/sync [--before CHECKOUT]
//   [--audio WAV | --analysis DUMP.json | --no-audio] [--browser chrome.exe]
//   [--truth FORM.json|BPM,...]
// --truth gives ground truth for generated songs, one entry per --analysis
// dump (empty entries allowed): tools/gen-song-wav.mjs's .form.json sidecar
// or a bare bpm, beats from 0 ms, four per bar. It adds the true-beat phase
// and true downbeats to the table.
// The real song's analysis comes from the production analyser in a muted
// headless browser and is written next to the report as derived numbers only
// (onset times, curves): no audio. Keep it under .smoke/; never commit it.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { syncFixtures, gridSong } from '../src/eval/TrioSyncFixtures.js';
import { trioSongInputs, songTransport, scoreTrioSync, confidenceDistribution, measureSeekRebuild } from '../src/eval/TrioSyncScore.js';
import { EnergyCurves } from '../src/audio/EnergyCurves.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_AUDIO = 'C:/Users/aeple/midio-dual-summits/.smoke/dual-summits-after-final/classicPlus/review-audio/audio.wav';

export function parseSyncArgs(argv) {
  if (argv.length === 1 && ['--help', '-h'].includes(argv[0])) return { help: true };
  const args = { source: root, audio: DEFAULT_AUDIO, analysis: null, noAudio: false, seed: 315, browser: null, before: null, out: null, seekAtMs: 500000, label: null, truth: null };
  const keys = new Set(['out', 'source', 'before', 'audio', 'analysis', 'seed', 'browser', 'seekAtMs', 'label', 'truth']);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--no-audio') { args.noAudio = true; continue; }
    const key = argv[i].slice(2);
    if (!argv[i].startsWith('--') || !keys.has(key)) throw new Error(`unknown argument ${argv[i]}`);
    if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`missing value for ${argv[i]}`);
    args[key] = argv[++i];
  }
  if (!args.out) throw new Error('--out NEW_DIRECTORY is required');
  args.seed = Number(args.seed); args.seekAtMs = Number(args.seekAtMs);
  if (!Number.isInteger(args.seed) || args.seed < 0) throw new Error('seed must be uint32');
  return args;
}

/** Rebuild a dumped analysis into the trio's inputs. */
export function songFromDump(dump) {
  const e = dump.energy;
  let energyCurves = null;
  if (e) {
    energyCurves = new EnergyCurves(dump.durationMs, e.rateHz);
    energyCurves.n = e.n;
    energyCurves.bands = e.bands.map(b => Float32Array.from(b));
    energyCurves.rmsBands = e.rmsBands ? e.rmsBands.map(b => Float32Array.from(b)) : null;
  }
  return trioSongInputs({ ...dump, energyCurves }, { seed: dump.seed });
}

async function dumpAnalysis(args) {
  const { chromium } = await import('playwright');
  const { snapshotSource, serveSnapshot } = await import('./lib/visual-evaluation-server.mjs');
  const { seedBrowserConstruction, installSeedReceiver } = await import('./lib/landscape-browser.mjs');
  const { entryUrl } = await import('./touring-trio-review.mjs');
  const server = await serveSnapshot(await snapshotSource(args.source));
  const browser = await chromium.launch({ headless: true,
    ...(args.browser || process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: args.browser || process.env.PLAYWRIGHT_CHROMIUM_PATH } : {}),
    args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
    await context.addInitScript(seedBrowserConstruction, args.seed);
    await context.addInitScript(installSeedReceiver);
    await context.addInitScript(() => {
      const Native = window.AudioContext;
      window.AudioContext = class extends Native { constructor(options = {}) { super({ ...options, sampleRate: 48000 }); } };
    });
    const origin = new URL(server.url).origin;
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.origin === origin || ['data:', 'blob:'].includes(url.protocol) ? route.continue() : route.abort();
    });
    const page = await context.newPage(); page.setDefaultTimeout(60000);
    await page.goto(entryUrl(server.url, { width: 1280, height: 720, seed: args.seed, beforeTouring: false }, 'target'));
    const lyrics = page.locator('#lyricGroundingBtn');
    if (await lyrics.count() && await lyrics.getAttribute('aria-pressed') === 'true') await lyrics.evaluate(button => button.click());
    await page.locator('#fileInput').setInputFiles(path.resolve(args.audio));
    await page.waitForFunction(() => window.__SMW?.sim || window.__SMW_EXPORT_ERROR
      || [...document.querySelectorAll('.worldCardPlayBtn')].some(button => button.getBoundingClientRect().width > 0), null, { timeout: 300000 });
    if (!await page.evaluate(() => !!window.__SMW?.sim)) {
      await page.locator('[data-base-world-id="alpine"] .worldCardPlayBtn').click();
      await page.waitForFunction(() => !!window.__SMW?.sim || window.__SMW_EXPORT_ERROR, null, { timeout: 300000 });
    }
    await page.waitForFunction(() => window.__SMW?.exportReady || window.__SMW_EXPORT_ERROR, null, { timeout: 300000 });
    return await page.evaluate(() => {
      const sim = window.__SMW.sim, c = sim.conductor, ec = sim.energyCurves;
      const beatMetadata = { ...c.beatMetadata }; delete beatMetadata.barGrid;
      return { kind: 'analysis-dump', durationMs: c.durationMs, bpm: sim.bpm, seed: sim.songSeed,
        timeline: c.timeline, barGrid: c.barGrid, ...beatMetadata,
        // A whole-song analysis gives the coda its curves; an opening does not.
        wholeSong: !!sim.coda?.energyCurves || c.timeline.at(-1)?.tMs > c.durationMs * .9,
        lastEventMs: c.timeline.at(-1)?.tMs ?? 0,
        sections: (sim.biomes.sections || []).map(s => ({ startMs: s.startMs, kind: s.kind, lyricText: s.lyricText ?? null,
          lyricSymbol: s.lyricSymbol ?? s.symbol ?? null })),
        energy: ec ? { rateHz: ec.rateHz, n: ec.n, bands: ec.bands.map(b => Array.from(b)),
          rmsBands: ec.rmsBands ? ec.rmsBands.map(b => Array.from(b)) : null } : null };
    });
  } finally { await browser.close(); await server.close(); }
}

const fmt = (v, d = 2) => v == null || !Number.isFinite(v) ? '–' : v.toFixed(d);

/** One ground-truth entry: a gen-song-wav sidecar path or a bare bpm. */
export async function readTruth(entry) {
  if (!entry) return null;
  if (/^\d+(\.\d+)?$/.test(entry)) return { bpm: Number(entry) };
  const form = JSON.parse(await fs.readFile(path.resolve(entry), 'utf8'));
  if (!(form.bpm > 0)) throw new Error(`${entry}: no bpm`);
  return { bpm: form.bpm };
}

export function syncTable(rows) {
  const header = '| song | run | char | BAS | offset ms | in −40..+20 | cov70 | BAS@and | cov70@and | R (clock) | θ−truth ms | truth R | downbeat | db src | grounded % | tricks/min | jumps/min | land on kick % |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|';
  const lines = [];
  for (const row of rows) for (const [name, c] of Object.entries(row.score.characters)) {
    const db = c.downbeatRatio != null ? fmt(c.downbeatRatio, 2) : c.downbeatRatioRaw != null ? `(${fmt(c.downbeatRatioRaw, 2)})` : '–';
    const inTarget = c.offsetInTarget == null ? '–' : c.offsetInTarget ? 'yes' : '**no**';
    lines.push(`| ${row.song} | ${row.run} | ${name} | ${fmt(c.bas, 3)} | ${fmt(c.offsetMs, 1)} | ${inTarget} | ${fmt(c.coverage70, 3)} | ${fmt(c.andBas, 3)} | ${fmt(c.andCoverage70, 3)} | ${fmt(c.phaseLockR, 3)} | ${fmt(c.truthOffsetMs, 1)} | ${fmt(c.truthR, 3)} | ${db} | ${c.downbeatSource ?? ''} | ${name === 'midio' ? fmt(c.groundedKickPct, 1) : ''} | ${name === 'midio' ? fmt(c.tricksPerMin, 1) : ''} | ${name === 'midio' ? fmt(c.jumpsPerMin, 1) : ''} | ${name === 'midio' ? fmt(c.landOnKickPct, 1) : ''} |`);
  }
  return [header, ...lines].join('\n');
}

/** Cold-seek rebuild wall time, in round-robin rounds so machine drift
 * (thermals, other load) lands on every run alike. Round 0 is JIT warm-up
 * and is discarded; min and median of the rest are reported. */
function timeSeeks(report, name, song, runs, atMs, rounds = 12) {
  const samples = runs.map(() => []);
  for (let round = 0; round < rounds; round++) {
    runs.forEach((r, i) => {
      const m = measureSeekRebuild({ TrioPerformance: r.TrioPerformance, song, trioOptions: r.trioOptions, atMs, runs: 1 });
      if (round > 0) samples[i].push(m.medianMs);
    });
  }
  runs.forEach((r, i) => {
    const sorted = [...samples[i]].sort((a, b) => a - b);
    report.seek.push({ song: name, run: r.run, atMs: Math.min(atMs, song.durationMs), runs: sorted.length,
      minMs: sorted[0], medianMs: sorted[Math.floor(sorted.length / 2)], samplesMs: samples[i] });
  });
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseSyncArgs(argv);
  if (args.help) {
    console.log('Usage: node tools/trio-sync-review.mjs --out NEW_DIR [--before CHECKOUT] [--audio WAV | --analysis DUMP.json | --no-audio] [--label NAME] [--truth FORM.json|BPM,...] [--browser FILE] [--seed 315] [--seekAtMs 500000]');
    return;
  }
  const out = path.resolve(args.out);
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.mkdir(out);
  const songs = Object.entries(syncFixtures()).map(([name, data]) => ({ name, song: trioSongInputs(data) }));
  // --analysis and --label take comma-separated lists (one label per dump).
  const labels = args.label ? String(args.label).split(',') : [];
  const truths = args.truth ? String(args.truth).split(',') : [];
  if (args.analysis) {
    for (const [i, file] of String(args.analysis).split(',').entries()) {
      const real = JSON.parse(await fs.readFile(path.resolve(file), 'utf8'));
      songs.push({ name: labels[i] || path.basename(path.dirname(path.resolve(file))), song: songFromDump(real), real: true, wholeSong: real.wholeSong,
        truth: await readTruth(truths[i]) });
    }
  } else if (!args.noAudio) {
    console.log('analysing the real song in a headless browser…');
    const real = await dumpAnalysis(args);
    await fs.writeFile(path.join(out, 'analysis.json'), JSON.stringify(real));
    songs.push({ name: labels[0] || path.basename(args.audio).replace(/\.wav$/i, '') || 'real', song: songFromDump(real), real: true, wholeSong: real.wholeSong,
      truth: await readTruth(truths[0]) });
  }
  const load = async (source) => (await import(pathToFileURL(path.join(path.resolve(source), 'src/sim/TrioPerformance.js')).href)).TrioPerformance;
  const runs = [];
  if (args.before) runs.push({ run: 'before', TrioPerformance: await load(args.before), trioOptions: {} });
  const Target = await load(args.source);
  runs.push({ run: 'target', TrioPerformance: Target, trioOptions: {} });
  runs.push({ run: 'target-reactive', TrioPerformance: Target, trioOptions: { trioGroove: 'reactive' } });
  // The Broshi accent A/B (settingsRegistry broshiAccent): apex on the note
  // (the default) against touchdown on the note. Scored, not seek-timed.
  const scoredRuns = [...runs, { run: 'target-touchdown', TrioPerformance: Target, trioOptions: { broshiAccent: 'touchdown' } }];
  const report = { version: 1, controls: { ...args }, songs: [], rows: [], seek: [],
    scope: 'Headless node replay on the fixed 120 Hz lattice. Seek timings are node wall time on this machine, not device FPS.' };
  for (const { name, song, real: isReal, wholeSong, truth } of songs) {
    const confidence = confidenceDistribution(songTransport(song), song.durationMs);
    const entry = { name, durationMs: song.durationMs, real: !!isReal, wholeSong: wholeSong ?? null,
      kicks: song.timeline.filter(e => e.role === 'RHYTHM' && e.kick).length, confidence,
      downbeatConfidence: song.beatMetadata?.downbeatConfidence ?? null, truth: truth ?? null, truthBarPhase: null };
    report.songs.push(entry);
    for (const r of scoredRuns) {
      const score = scoreTrioSync({ TrioPerformance: r.TrioPerformance, song, trioOptions: r.trioOptions, truth });
      entry.truthBarPhase ??= score.truthBarPhase;
      report.rows.push({ song: name, run: r.run, score });
      console.log(`${name} ${r.run}: midio R ${fmt(score.characters.midio.phaseLockR, 3)} BAS ${fmt(score.characters.midio.bas, 3)} grounded ${fmt(score.characters.midio.groundedKickPct, 1)}% tricks ${fmt(score.characters.midio.tricksPerMin, 1)}/min`);
    }
    if (isReal && song.durationMs >= args.seekAtMs) timeSeeks(report, name, song, runs, args.seekAtMs);
  }
  // A live grid for the whole seek: what groove mode costs when it is on.
  const long = trioSongInputs(gridSong({ bpm: 120, bars: Math.ceil(args.seekAtMs / 2000) + 8, confidence: .9, build: true }));
  timeSeeks(report, 'four-120-long (live grid)', long, runs, args.seekAtMs);
  const confTable = ['| song | freeTime | samples | p05 | p25 | p50 | p75 | p95 | >.05 | >.2 | >.5 | >.7 | segments | segment conf p25 / p50 / p75 (ignoring freeTime) |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...report.songs.map(s => { const c = s.confidence, r = c.segmentConfidence; return `| ${s.name} | ${c.freeTime} | ${c.samples} | ${fmt(c.p05, 3)} | ${fmt(c.p25, 3)} | ${fmt(c.p50, 3)} | ${fmt(c.p75, 3)} | ${fmt(c.p95, 3)} | ${fmt(c.above05, 3)} | ${fmt(c.above20, 3)} | ${fmt(c.above50, 3)} | ${fmt(c.above70, 3)} | ${c.segmentCount} | ${fmt(r.p25, 3)} / ${fmt(r.p50, 3)} / ${fmt(r.p75, 3)} |`; })].join('\n');
  const seekTable = ['| song | run | seek to ms | min ms | median ms | samples ms |', '|---|---|---|---|---|---|',
    ...report.seek.map(s => `| ${s.song} | ${s.run} | ${s.atMs} | ${fmt(s.minMs, 1)} | ${fmt(s.medianMs, 1)} | ${s.samplesMs.map(v => v.toFixed(0)).join(', ')} |`)].join('\n');
  const barTable = ['| song | downbeatConfidence | truth bpm | true downbeats | on felt beat 0 / 1 / 2 / 3 … | share on the one |', '|---|---|---|---|---|---|',
    ...report.songs.map(s => `| ${s.name} | ${fmt(s.downbeatConfidence, 2)} | ${s.truth ? s.truth.bpm : '–'} | ${s.truthBarPhase?.downbeats ?? '–'} | ${s.truthBarPhase ? s.truthBarPhase.histogram.join(' / ') : '–'} | ${fmt(s.truthBarPhase?.onOne, 2)} |`)].join('\n');
  const legend = 'in −40..+20 checks the signed offset against the plan’s target band. BAS@and / cov70@and score the same visual beats against the off-beats (grid beat + half a period): Broshi’s echo hop answers on the “and” by design. midasusBank scores Midasus on the phase-driven part of her bank (her rotation, the visual her ensemble phase drives); her midasus row reads her y, which follows the melody. R (clock) is phase lock against the same felt-beat fold the trio locks to: an internal clock lock, not visible sync (BAS, cov70). θ−truth is each character’s phase against the generator’s true beat, its ANCHOR_OFFSET pocket included. A downbeat ratio in parentheses is the analysis bar phase at downbeatConfidence < .5, reported as unreliable.';
  const md = `# Trio sync review\n\n${report.scope}\n\n## Grid confidence (SongBeatTransport, every 250 ms)\n\n${confTable}\n\n## Bar phase\n\n${barTable}\n\n## Sync table\n\n${legend}\n\n${syncTable(report.rows)}\n\n## Cold seek rebuild\n\n${seekTable}\n`;
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  await fs.writeFile(path.join(out, 'sync-table.md'), md);
  console.log(md);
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
