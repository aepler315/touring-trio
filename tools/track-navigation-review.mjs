// Live UI review with original generated audio and a public-shaped mock Plex API.
// No personal server, credentials, export clock, physical GPU or FPS claim.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshotSource, serveSnapshot, sha256 } from './lib/visual-evaluation-server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function argsFor(argv) {
  const args = { source: root };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].slice(2);
    if (!['out', 'source', 'browser'].includes(key) || !argv[i + 1]) throw Error(`invalid argument ${argv[i]}`);
    args[key] = argv[++i];
  }
  if (!args.out) throw Error('--out NEW_DIRECTORY is required');
  return args;
}

function audioFixture(frequency) {
  const rate = 12000, seconds = 12, frames = rate * seconds, wav = Buffer.alloc(44 + frames * 2);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) {
    const time = i / rate, note = Math.floor(time * 2) % 4;
    const beat = Math.exp(-(time % .5) * 18);
    const tone = Math.sin(time * Math.PI * 2 * frequency * [1, 1.25, 1.5, 1.125][note]);
    const kick = Math.sin(time * Math.PI * 2 * 65) * beat;
    wav.writeInt16LE(Math.round((tone * .22 + kick * .3) * 28000), 44 + i * 2);
  }
  return wav;
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function captureCase(browser, server, out, viewport) {
  const name = viewport.width < 500 ? 'phone' : 'desktop';
  const a = audioFixture(220), b = audioFixture(330);
  const metadata = (key, title, bytes) => ({ id: `fixture:${key}`, ratingKey: key, libraryId: '1',
    title, artist: 'Generated navigation fixture', album: 'Two recordings', type: 'track',
    durationMs: 12000, revision: `fixture-${key}-v1`, container: 'wav', audioCodec: 'pcm_s16le',
    fileName: `${title}.wav`, sizeBytes: bytes.length, loadability: { allowed: true } });
  const tracks = [metadata('101', 'Navigation A', a), metadata('102', 'Navigation B', b)];
  const artist = { id: 'fixture:10', ratingKey: '10', libraryId: '1', title: 'Fixture artist' };
  const album = { id: 'fixture:20', ratingKey: '20', libraryId: '1', title: 'Fixture album' };
  const result = { name, viewport, scope: 'Actual live application controls, mocked public Plex API and original generated 12s audio; no bulk-export clock',
    audio: [{ id: '101', sha256: sha256(a), bytes: a.length }, { id: '102', sha256: sha256(b), bytes: b.length }],
    requests: [], blockedExternalRequests: [], pageErrors: [], checks: [], images: [] };
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true, serviceWorkers: 'block' });
  const failFirstDownload = new Set(['101', '102']);
  const retryDownload = Promise.withResolvers();
  let holdRetryDownload = true;
  let page;
  try {
    const origin = new URL(server.url).origin;
    const json = value => ({ status: 200, contentType: 'application/json', body: JSON.stringify(value) });
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin && !['blob:', 'data:'].includes(url.protocol)) {
        result.blockedExternalRequests.push(url.origin + url.pathname); return route.abort();
      }
      if (url.pathname === '/src/config/plex.json') return route.fulfill(json({ version: 1, apiBase: origin + '/api/plex/v1' }));
      if (!url.pathname.startsWith('/api/plex/v1/')) return route.continue();
      result.requests.push({ method: route.request().method(), path: url.pathname, query: url.search });
      const endpoint = url.pathname.slice('/api/plex/v1'.length);
      if (endpoint === '/status') return route.fulfill(json({ enabled: true, available: true }));
      if (endpoint === '/libraries') return route.fulfill(json({ items: [{ id: '1', title: 'Generated fixture music' }] }));
      if (endpoint === '/items') {
        const items = url.searchParams.get('kind') === 'track' ? tracks : url.searchParams.get('kind') === 'album' ? [album] : [artist];
        return route.fulfill(json({ items, offset: 0, nextOffset: null, total: items.length }));
      }
      if (endpoint === '/search') return route.fulfill(json({ artists: [], albums: [], tracks, truncated: false }));
      const match = /^\/tracks\/(101|102)(\/audio)?$/.exec(endpoint);
      if (match) {
        if (!match[2]) return route.fulfill(json(tracks.find(track => track.ratingKey === match[1])));
        if (failFirstDownload.delete(match[1])) {
          await delay(180);
          return route.fulfill({ ...json({ error: { code: 'LIBRARY_UNAVAILABLE', retryable: true } }), status: 503 });
        }
        if (match[1] === '102' && holdRetryDownload) {
          holdRetryDownload = false;
          await retryDownload.promise;
        } else await delay(180);
        return route.fulfill({ status: 200, contentType: 'audio/wav', body: match[1] === '101' ? a : b });
      }
      return route.fulfill({ status: 404, body: 'Unknown fixture endpoint' });
    });
    page = await context.newPage(); page.setDefaultTimeout(30000);
    page.on('pageerror', error => result.pageErrors.push(error.message));
    const url = new URL(server.url);
    for (const [key, value] of Object.entries({ touringScene: 1, rangeRenderer: 'legacy', rangeTour: 'off', songRange: 'off', lyricGrounding: 'off', perf: 'high' })) url.searchParams.set(key, value);
    await page.goto(url.href);
    await page.locator('#plexOpenBtn').waitFor({ state: 'visible' });
    await page.locator('#plexOpenBtn').click();
    await page.locator('#plexLibraryPanel .plexTabs button[data-kind="track"]').click();
    await page.locator('#plexLibraryPanel button[data-rating-key="101"]').click();
    const retry = page.locator('#plexLibraryPanel').getByRole('button', { name: 'Retry', exact: true });
    await retry.waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => window.__SMW.trackNavigationState.currentTrackId), null,
      'a failed first download cannot select a track');
    await retry.click();

    const waitForTrack = async key => {
      await page.waitForFunction(key => window.__SMW?.trackNavigationState?.currentTrackId === key
        && window.__SMW?.sourceTrack?.id === `fixture:${key}` && window.__SMW?.playbackState?.running
        && !window.__SMW.playbackState.preparing && !window.__SMW.trackNavigationState.busy, key, { timeout: 180000 });
      return page.evaluate(() => ({ navigation: window.__SMW.trackNavigationState,
        playback: window.__SMW.playbackState, audioMs: window.__SMW.audioEngine.nowMs,
        sourceTrack: window.__SMW.sourceTrack, exportReady: window.__SMW.exportReady }));
    };
    const reveal = async () => {
      if (await page.locator('#hudRight').evaluate(node => node.classList.contains('hud-faded'))) {
        await page.locator('#stage').tap({ position: { x: viewport.width * .5, y: viewport.height * .68 } });
      }
    };
    const pause = async () => {
      await reveal();
      if (!await page.evaluate(() => window.__SMW.paused)) await page.locator('#pauseBtn').click();
      await page.waitForFunction(() => window.__SMW.paused);
    };
    const stateA = await waitForTrack('101');
    assert.equal(stateA.exportReady, false, 'the probe must test the live UI, not export controls');
    await pause();
    assert.equal(result.requests.filter(req => /\/101\/audio$/.test(req.path)).length, 2,
      'the failed download and successful retry each request the track once');
    // Capture the same paused control state whether or not the retry kept the queue.
    const retryScreen = `${name}-retry-ready.png`;
    await page.screenshot({ path: path.join(out, retryScreen) }); result.images.push(retryScreen);
    assert.equal(await page.locator('#nextTrackBtn').isDisabled(), false, 'Retry retains the displayed track queue');
    result.checks.push({ id: 'first-track-retry-retains-next', state: stateA });

    // The app intentionally keeps paused controls visible: exercise the
    // ordinary three-second fade while its live audio clock is running.
    await page.locator('#pauseBtn').click();
    await page.waitForFunction(() => !window.__SMW.paused);
    await page.waitForFunction(() => document.querySelector('#hudRight').classList.contains('hud-faded'), null, { timeout: 12000 });
    const beforeWake = await page.evaluate(() => window.__SMW.audioEngine.nowMs);
    await page.locator('#stage').tap({ position: { x: viewport.width * .5, y: viewport.height * .68 } });
    await page.waitForFunction(() => !document.querySelector('#hudRight').classList.contains('hud-faded'));
    const afterWake = await page.evaluate(() => window.__SMW.audioEngine.nowMs);
    assert.ok(afterWake >= beforeWake && afterWake - beforeWake < 1000, 'wake tap cannot jump the running song clock');
    assert.equal(await page.evaluate(() => window.__SMW.trackNavigationState.currentTrackId), '101');
    await pause();
    const layout = await page.locator('#trackTransport').evaluate(node => {
      const rect = node.getBoundingClientRect();
      return { rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        screenWidth: innerWidth, scrollWidth: document.documentElement.scrollWidth,
        buttons: [...node.querySelectorAll('button')].map(button => { const r = button.getBoundingClientRect(); return { id: button.id, label: button.getAttribute('aria-label') || button.title, width: r.width, height: r.height, x: r.x, y: r.y }; }) };
    });
    for (const button of layout.buttons) {
      assert.ok(button.width >= 44 && button.height >= 44, `${button.id} retains a 44px touch target`);
      assert.ok(button.x >= 0 && button.x + button.width <= viewport.width + 1, `${button.id} stays on screen`);
    }
    assert.ok(layout.scrollWidth <= layout.screenWidth + 1, 'transport wrapping cannot create horizontal page overflow');
    result.checks.push({ id: 'tap-reveals-transport-without-seek', beforeWake, afterWake, layout });
    const screen = `${name}-tap-controls.png`;
    await page.screenshot({ path: path.join(out, screen) }); result.images.push(screen);

    const bBefore = result.requests.filter(req => /\/102\/audio$/.test(req.path)).length;
    await page.locator('#nextTrackBtn').evaluate(button => { button.click(); button.click(); });
    const busy = await page.evaluate(() => ({ state: window.__SMW.trackNavigationState,
      previousDisabled: document.querySelector('#previousTrackBtn').disabled, nextDisabled: document.querySelector('#nextTrackBtn').disabled }));
    assert.equal(busy.state.busy, true); assert.equal(busy.previousDisabled, true); assert.equal(busy.nextDisabled, true);
    await page.locator('#errorBanner').waitFor({ state: 'visible' });
    assert.equal(result.requests.filter(req => /\/102\/audio$/.test(req.path)).length - bBefore, 1, 'two immediate clicks cannot launch two recordings');
    assert.deepEqual(await page.evaluate(() => ({
      key: window.__SMW.trackNavigationState.currentTrackId, paused: window.__SMW.paused,
      plexOpen: document.querySelector('#plexLibraryPanel').open,
    })), { key: '101', paused: true, plexOpen: false }, 'a failed Next preserves the current track while the picker is closed');
    const retryBanner = page.locator('#errorBannerRetry');
    const errorScreen = `${name}-next-error.png`;
    await page.screenshot({ path: path.join(out, errorScreen) }); result.images.push(errorScreen);
    assert.equal(await retryBanner.isVisible(), true, 'a failed Next offers a visible Retry');
    assert.ok((await retryBanner.boundingBox()).height >= 44, 'Retry retains a 44px touch target');
    await Promise.all([
      page.waitForRequest(request => /\/102\/audio$/.test(new URL(request.url()).pathname)),
      retryBanner.click(),
    ]);
    assert.equal(await page.locator('#errorBanner').isVisible(), false);
    assert.deepEqual(await page.evaluate(() => ({
      busy: window.__SMW.trackNavigationState.busy,
      previousDisabled: document.querySelector('#previousTrackBtn').disabled,
      nextDisabled: document.querySelector('#nextTrackBtn').disabled,
    })), { busy: true, previousDisabled: true, nextDisabled: true }, 'transport stays locked during Retry');
    retryDownload.resolve();
    const stateB = await waitForTrack('102'); await pause();
    assert.equal(result.requests.filter(req => /\/102\/audio$/.test(req.path)).length - bBefore, 2, 'Retry requests the same recording exactly once');
    assert.equal(await page.locator('#nextTrackBtn').isDisabled(), true, 'last Plex recording has no next item');
    result.checks.push({ id: 'failed-next-retries-B-once-and-blocks-busy-input', busy, state: stateB });

    await page.evaluate(() => window.__SMW.seek(5000)); await reveal();
    const downloadsBeforeRestart = result.requests.filter(req => /\/audio$/.test(req.path)).length;
    await page.locator('#previousTrackBtn').click();
    await page.waitForFunction(() => window.__SMW.audioEngine.nowMs < 1000);
    assert.equal(await page.evaluate(() => window.__SMW.trackNavigationState.currentTrackId), '102');
    assert.equal(result.requests.filter(req => /\/audio$/.test(req.path)).length, downloadsBeforeRestart, 'Previous after three seconds restarts without downloading again');
    result.checks.push({ id: 'previous-after-three-seconds-restarts-B' });

    await reveal(); await page.locator('#previousTrackBtn').click();
    const returnedA = await waitForTrack('101'); await pause();
    result.checks.push({ id: 'previous-near-start-loads-A', state: returnedA });
    await reveal(); await page.locator('#nextTrackBtn').click();
    await waitForTrack('102'); await pause();
    assert.equal(await page.locator('#nextTrackBtn').isDisabled(), true);
    result.checks.push({ id: 'last-track-boundary-stays-disabled' });
    const final = `${name}-last-track.png`;
    await page.screenshot({ path: path.join(out, final) }); result.images.push(final);
    assert.equal(result.pageErrors.length, 0, 'live app has no uncaught page error');
    result.status = 'passed';
  } catch (error) {
    result.status = 'failed'; result.error = error.stack || String(error);
    if (page) {
      const image = `${name}-failure.png`;
      await page.screenshot({ path: path.join(out, image) }).catch(() => {}); result.images.push(image);
      result.failureState = await page.evaluate(() => ({ navigation: window.__SMW?.trackNavigationState,
        playback: window.__SMW?.playbackState, panelStatus: document.querySelector('.plexStatus')?.textContent,
        loading: document.querySelector('.plexDownload')?.textContent, title: document.querySelector('#songTitle')?.textContent })).catch(() => null);
    }
  } finally { retryDownload.resolve(); await context.close(); }
  return result;
}

async function captureLocalLibrary(browser, server, out) {
  const viewport = { width: 1280, height: 720 }, name = 'local-library';
  const files = [{ name: 'Local A.wav', mimeType: 'audio/wav', buffer: audioFixture(220) },
    { name: 'Local B.wav', mimeType: 'audio/wav', buffer: audioFixture(330) }];
  const result = { name, viewport, scope: 'Actual FileList library import and live LibraryPanel/transport controls; no bulk-export clock',
    audio: files.map(file => ({ name: file.name, sha256: sha256(file.buffer), bytes: file.buffer.length })),
    requests: [], blockedExternalRequests: [], pageErrors: [], checks: [], images: [] };
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true, serviceWorkers: 'block' });
  let page;
  try {
    const origin = new URL(server.url).origin;
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin && !['blob:', 'data:'].includes(url.protocol)) {
        result.blockedExternalRequests.push(url.origin + url.pathname); return route.abort();
      }
      if (url.pathname === '/src/config/plex.json') return route.fulfill({ status: 200,
        contentType: 'application/json', body: JSON.stringify({ version: 1, apiBase: origin + '/api/plex/v1' }) });
      if (!url.pathname.startsWith('/api/plex/v1/')) return route.continue();
      result.requests.push({ method: route.request().method(), path: url.pathname, query: url.search });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enabled: false, available: false }) });
    });
    page = await context.newPage(); page.setDefaultTimeout(30000);
    page.on('pageerror', error => result.pageErrors.push(error.message));
    const url = new URL(server.url);
    for (const [key, value] of Object.entries({ touringScene: 1, rangeRenderer: 'legacy', rangeTour: 'off', songRange: 'off', lyricGrounding: 'off', perf: 'high' })) url.searchParams.set(key, value);
    await page.goto(url.href);
    // Only remove the chooser hint in this fixture. Its actual change handler
    // still adopts a FileList into MusicLibrary; #fileInput remains a stem loader.
    await page.locator('#libraryFolderInput').evaluate(input => {
      input.removeAttribute('webkitdirectory'); input.removeAttribute('directory');
    });
    await page.locator('#libraryFolderInput').setInputFiles(files);
    await page.locator('#libraryPanel .libraryRow[title="Local A.wav"]').waitFor({ state: 'visible' });
    await page.locator('#libraryPanel .libraryRow[title="Local B.wav"]').waitFor({ state: 'visible' });
    await page.locator('#libraryPanel .libraryRow[title="Local A.wav"]').click();
    const waitForTrack = async fileName => {
      await page.waitForFunction(fileName => {
        const state = window.__SMW?.trackNavigationState;
        return state?.source === 'library' && state.currentTrackId?.endsWith('\u0000' + fileName)
          && window.__SMW.playbackState?.running && !window.__SMW.playbackState.preparing && !state.busy;
      }, fileName, { timeout: 180000 });
      return page.evaluate(() => ({ navigation: window.__SMW.trackNavigationState, playback: window.__SMW.playbackState,
        audioMs: window.__SMW.audioEngine.nowMs, exportReady: window.__SMW.exportReady }));
    };
    const pause = async () => {
      if (await page.locator('#hudRight').evaluate(node => node.classList.contains('hud-faded'))) {
        await page.locator('#stage').tap({ position: { x: 640, y: 490 } });
      }
      if (!await page.evaluate(() => window.__SMW.paused)) await page.locator('#pauseBtn').click();
      await page.waitForFunction(() => window.__SMW.paused);
    };
    const stateA = await waitForTrack('Local A.wav'); await pause();
    assert.equal(stateA.exportReady, false);
    assert.equal(await page.locator('#nextTrackBtn').isDisabled(), false);
    result.checks.push({ id: 'local-FileList-import-and-row-play-A', state: stateA });

    await page.locator('#nextTrackBtn').click();
    const stateB = await waitForTrack('Local B.wav'); await pause();
    assert.notEqual(stateB.navigation.currentTrackId, stateA.navigation.currentTrackId);
    assert.equal(stateB.navigation.currentTrackId.split('\u0000')[0], stateA.navigation.currentTrackId.split('\u0000')[0]);
    result.checks.push({ id: 'local-next-loads-B', state: stateB });

    await page.evaluate(() => window.__SMW.seek(0));
    await page.locator('#previousTrackBtn').click();
    const returnedA = await waitForTrack('Local A.wav'); await pause();
    assert.equal(returnedA.navigation.currentTrackId, stateA.navigation.currentTrackId);
    result.checks.push({ id: 'local-previous-near-start-loads-A', state: returnedA });

    await page.locator('#nextTrackBtn').click();
    const forwardB = await waitForTrack('Local B.wav'); await pause();
    assert.equal(forwardB.navigation.currentTrackId, stateB.navigation.currentTrackId);
    result.checks.push({ id: 'local-next-reuses-forward-history-B', state: forwardB });
    assert.equal(result.requests.filter(request => /\/tracks\/.*\/audio$/.test(request.path)).length, 0, 'local playback cannot download Plex audio');
    assert.equal(result.pageErrors.length, 0, 'local playback has no uncaught page error');
    result.checks.push({ id: 'local-no-Plex-audio-downloads' });
    const image = `${name}-forward-history.png`;
    await page.screenshot({ path: path.join(out, image) }); result.images.push(image);
    result.status = 'passed';
  } catch (error) {
    result.status = 'failed'; result.error = error.stack || String(error);
    if (page) {
      const image = `${name}-failure.png`;
      await page.screenshot({ path: path.join(out, image) }).catch(() => {}); result.images.push(image);
      result.failureState = await page.evaluate(() => ({ navigation: window.__SMW?.trackNavigationState,
        playback: window.__SMW?.playbackState, libraryStatus: document.querySelector('.libraryStatus')?.textContent,
        rows: [...document.querySelectorAll('.libraryRow:not(.hidden)')].map(row => row.title) })).catch(() => null);
    }
  } finally { await context.close(); }
  return result;
}

async function main(args) {
  const out = path.resolve(args.out); await fs.mkdir(path.dirname(out), { recursive: true }); await fs.mkdir(out);
  const snapshot = await snapshotSource(path.resolve(args.source)), server = await serveSnapshot(snapshot);
  const report = { version: 1, scope: 'Live browser UI, deterministic mock Plex service and local FileList library; generated audio; no credentials or device performance claims',
    source: path.resolve(args.source), sourceDigest: snapshot.digest, cases: [] };
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true,
    ...(args.browser || process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: args.browser || process.env.PLAYWRIGHT_CHROMIUM_PATH } : {}),
    args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
  report.browserVersion = browser.version();
  try {
    for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) report.cases.push(await captureCase(browser, server, out, viewport));
    report.cases.push(await captureLocalLibrary(browser, server, out));
  }
  finally { await browser.close(); await server.close(); }
  report.status = report.cases.every(result => result.status === 'passed') ? 'passed' : 'failed';
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  const pictures = report.cases.flatMap(result => result.images.map(file => `<figure><img src="${file}" alt="${result.name} live track controls"><figcaption>${file}</figcaption></figure>`)).join('');
  await fs.writeFile(path.join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Track controls review</title><style>body{background:#071526;color:#dce9ef;font:16px system-ui;margin:24px}figure{display:inline-block;margin:12px;vertical-align:top}img{max-width:640px;max-height:844px}</style><h1>Track controls: ${report.status}</h1><p>Actual live controls with generated 12s recordings, a mocked public Plex service and the real local FileList library. No external server or credentials.</p>${pictures}`);
  console.log(JSON.stringify({ status: report.status, sourceDigest: report.sourceDigest, out,
    cases: report.cases.map(result => ({ name: result.name, status: result.status, checks: result.checks.map(check => check.id), error: result.error, failureState: result.failureState })) }, null, 2));
  if (report.status !== 'passed') process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(argsFor(process.argv.slice(2)));
