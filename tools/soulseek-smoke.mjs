// Search only the permitted demo catalog; optional fixture bytes isolate the
// browser's Play handoff from third-party audio hosting during deterministic QA.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).reduce((all, key, i, argv) => {
  if (key.startsWith('--')) all.push([key.slice(2), argv[i + 1]]);
  return all;
}, []));
assert.ok(args.url && args.out, 'Use --url URL --out NEW_DIRECTORY [--browser CHROME] [--fixture WAV]');
const out = path.resolve(args.out); await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true,
  ...(args.browser ? { executablePath: args.browser } : {}),
  args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const report = { url: args.url, download: args.fixture ? 'browser fixture' : 'real permitted demo', checks: [], errors: [] };
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const page = await context.newPage(); page.on('pageerror', e => report.errors.push(e.message));
  if (args.fixture) {
    const bytes = await fs.readFile(args.fixture);
    await context.route('**/api/soulseek/download', route => route.fulfill({ status: 200,
      contentType: 'audio/wav', headers: { 'X-Filename': 'music-search-fixture.wav', 'Access-Control-Allow-Origin': new URL(args.url).origin }, body: bytes }));
  }
  page.setDefaultTimeout(30000);
  await page.goto(args.url);
  await page.locator('#slskSearchBtn').waitFor({ state: 'visible' });
  await page.waitForFunction(() => /free music|Free music/i.test(document.querySelector('#slskStatus').textContent), null, { timeout: 100000 });
  report.checks.push('music search starts');
  await page.locator('#slskSettingsBtn').click();
  assert.equal(await page.locator('#slskUser').isVisible(), true);
  assert.equal(await page.locator('#slskPass').getAttribute('type'), 'password');
  report.checks.push('Soulseek sign-in form available');
  await page.locator('#slskSettingsBtn').click();
  await page.locator('#slskQuery').fill('SoundHelix'); await page.locator('#slskSearchBtn').click();
  await page.waitForFunction(() => document.querySelectorAll('.slskResult').length > 0, null, { timeout: 90000 });
  await page.waitForFunction(() => !document.querySelector('#slskSearchBtn').disabled, null, { timeout: 90000 });
  report.resultCount = await page.locator('.slskResult').count();
  report.checks.push('real free search returns playable results');
  await page.screenshot({ path: path.join(out, 'results.png'), fullPage: true });
  await page.locator('.slskResult').filter({ hasText: 'SoundHelix' }).first().click();
  await page.waitForFunction(() => window.__SMW?.sim && window.__SMW?.playbackState?.running, null, { timeout: 240000 });
  report.checks.push('Play enters normal audio performance');
  await page.waitForFunction(() => window.__SMW.sim.heardTimeMs > 500, null, { timeout: 15000 });
  report.checks.push('audio and performance advance');
  const secrets = await page.evaluate(() => Object.values(localStorage).some(value => /"(?:slskPass|slskdKey|bridgeToken|sessionToken)"/.test(value)));
  assert.equal(secrets, false); assert.deepEqual(report.errors, []);
  report.checks.push('no browser errors or stored account secrets');
  await page.screenshot({ path: path.join(out, 'playing.png') });
  await page.goto('about:blank'); await context.close();
  report.passed = true;
  console.log(`Soulseek music search smoke passed (${report.checks.length} checks, ${report.resultCount} results).`);
} catch (error) { report.passed = false; report.error = error.stack; throw error; }
finally { await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await browser.close(); }
