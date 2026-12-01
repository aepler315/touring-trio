// Real-page snapshot checks, with muted Chromium and a generated song.
// node tools/detail-snapshot-smoke.mjs [--out NEW_DIRECTORY]
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { SWIFTSHADER_ARGS } from './current-routes-smoke.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const outArg = argv.indexOf('--out');
const out = path.resolve(root, outArg >= 0 ? argv[outArg + 1] : `.smoke/snapshot-${Date.now()}`);

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
  });
}

async function checkSnapshot(browser, url, audio, { name, userAgent, viewport }) {
  const context = await browser.newContext({ viewport, acceptDownloads: true, ...(userAgent ? { userAgent } : {}) });
  try {
    const page = await context.newPage();
    const errors = [], downloads = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('download', download => downloads.push(download));
    await page.goto(`${url}/?lyrics=0&pixelGrid=classic&buildDetail=1&scaling=integer`);
    await page.evaluate(() => window.__SMW.setFixtureLevel(0));
    await page.locator('#fileInput').setInputFiles(audio);
    await page.waitForFunction(() => {
      const s = window.__SMW;
      return s?.sim?.heardTimeMs > 3000 && !s.playbackPreparing && s.audioEngine?.playing
        && s.presentationDiagnostics?.frame?.presented;
    }, null, { timeout: 120_000 });

    const state = await page.evaluate(() => {
      const canvas = document.getElementById('stage');
      const d = window.__SMW.presentationDiagnostics;
      return { width: canvas.width, height: canvas.height, look: d.effectiveLook,
        grid: d.effectiveGrid, detail: d.progressiveDetail?.active, integer: canvas.classList.contains('integerPixels') };
    });
    assert.equal(state.look, 'wireframe');
    assert.equal(state.grid, null);
    assert.equal(state.detail, false);
    assert.equal(state.integer, false);
    assert.equal(await page.locator('#detailLevel, #display-pixelGrid, #display-buildPixelDetail, #display-scaling').count(), 0);
    const button = page.getByRole('button', { name: 'Save the current frame as a PNG' });
    await page.locator('#stage').click({ position: { x: viewport.width / 2, y: viewport.height * .4 } });
    assert.equal(await button.isVisible(), true);
    await button.evaluate(el => el.click());
    await page.waitForFunction(() => document.getElementById('snapshotBtn').getAttribute('aria-busy') === 'false',
      null, { timeout: 30_000 });
    await page.waitForFunction(() => !window.__SMW.paused && window.__SMW.audioEngine.playing);
    assert.equal(downloads.length, 1);
    const download = downloads[0];
    assert.match(download.suggestedFilename(), /^midio_\d{8}\.png$/);
    const destination = path.join(out, `${name}-${download.suggestedFilename()}`);
    await download.saveAs(destination);
    const png = await fs.readFile(destination);
    assert.equal(png.subarray(1, 4).toString('latin1'), 'PNG');
    const expected = userAgent ? [state.width, state.height] : [1920, 1080];
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], expected);
    assert.deepEqual(await page.locator('#stage').evaluate(el => [el.width, el.height]), [state.width, state.height]);
    assert.deepEqual(errors, []);
    console.log(`PASS ${name} saved one ${expected.join('×')} PNG and resumed playback`);
  } finally { await context.close(); }
}

await fs.mkdir(path.dirname(out), { recursive: true });
await fs.mkdir(out);
const audio = path.join(out, 'fixture.wav');
execFileSync(process.execPath, [path.join(root, 'tools/gen-test-wav.mjs'), audio, '120', '36']);
const port = await freePort();
const server = spawn(process.execPath, [path.join(root, 'tools/serve.js'), String(port)], {
  cwd: root, env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), SITE_ROOT: '' }, stdio: 'ignore', windowsHide: true,
});
const url = `http://127.0.0.1:${port}`;
let browser;
try {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url)).ok) break; } catch { /* server starting */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ headless: true, args: [...SWIFTSHADER_ARGS],
    ...(process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {}) });
  await checkSnapshot(browser, url, audio, { name: 'desktop', viewport: { width: 1280, height: 720 } });
  await checkSnapshot(browser, url, audio, { name: 'android', userAgent: 'Mozilla/5.0 (Linux; Android 13) Chrome/131 Mobile',
    viewport: { width: 960, height: 540 } });
  console.log(`Snapshot evidence saved to ${out}`);
} finally {
  await browser?.close();
  server.kill();
}
