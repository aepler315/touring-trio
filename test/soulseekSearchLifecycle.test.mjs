import test from 'node:test';
import assert from 'node:assert/strict';
import { SoulseekSearch } from '../src/soulseek/SoulseekSearch.js';

globalThis.localStorage = { getItem: () => null, setItem() {} };
function element() {
  const classes = new Set();
  return { value: '', textContent: '', disabled: false, dataset: {}, options: ['free', 'direct', 'slskd'].map(value => ({ value })),
    classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c),
      toggle(c, on) { if (on) classes.add(c); else classes.delete(c); } }, addEventListener() {}, focus() {} };
}
function fixture(options = {}) {
  const nodes = new Map();
  const root = element(); root.querySelector = id => nodes.get(id) || null;
  for (const id of ['#slskSearchBtn', '#slskStatus', '#slskModeBadge', '#slskRetryBtn', '#slskSettingsBtn', '#slskSettings',
    '#slskModeSelect', '#slskUser', '#slskPass', '#slskdKey', '#slskAdvanced', '#slskBridgeToken']) nodes.set(id, element());
  const divider = element(); root.parentElement = { querySelector: () => divider };
  const ui = new SoulseekSearch({ root, onFiles() {}, ...options });
  return { ui, root, nodes, divider };
}
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

test('authentication and backend failures remain visible and retryable', async () => {
  for (const status of [401, 500]) {
    globalThis.fetch = async () => json({ error: status === 401 ? 'Bridge authentication required' : 'Temporary backend failure' }, status);
    const { ui, root, nodes } = fixture(); await ui.refreshStatus();
    assert.equal(ui.unavailable, false); assert.equal(root.classList.contains('hidden'), false);
    assert.match(nodes.get('#slskStatus').textContent, status === 401 ? /authentication|token/i : /Temporary backend failure/);
    assert.equal(nodes.get('#slskRetryBtn').classList.contains('hidden'), false);
  }
});

test('a recovered bridge makes its previously hidden panel usable again', async () => {
  globalThis.fetch = async () => json({}, 404);
  const { ui, root, divider } = fixture(); await ui.refreshStatus();
  assert.equal(ui.unavailable, true);
  globalThis.fetch = async () => json({ mode: 'free', connected: true });
  await ui.refreshStatus();
  assert.equal(ui.unavailable, false); assert.equal(root.classList.contains('hidden'), false);
  assert.equal(divider.classList.contains('hidden'), false);
});

test('an immediately completed search never starts a redundant poll interval', async () => {
  const saved = globalThis.setInterval; let intervals = 0;
  globalThis.setInterval = () => { intervals++; return 99; };
  globalThis.fetch = async url => json(url.endsWith('/status') ? { mode: 'free', connected: true }
    : url.endsWith('/search') ? { id: 'search-one' } : { status: 'completed', results: [], mode: 'free' });
  try {
    const { ui } = fixture(); await ui.refreshStatus(); await ui.search('test');
    assert.equal(intervals, 0); assert.equal(ui.busy, false); assert.equal(ui.pollTimer, null);
  } finally { globalThis.setInterval = saved; }
});

test('polls do not overlap and a stale reply cannot replace the current search', async () => {
  globalThis.fetch = async () => json({ mode: 'free', connected: true });
  const { ui } = fixture(); await ui.refreshStatus();
  let complete, requests = 0, rendered = 0;
  globalThis.fetch = async () => { requests++; return new Promise(resolve => { complete = resolve; }); };
  ui._renderResults = () => { rendered++; }; ui.searchId = 'old'; ui.busy = true;
  const first = ui._pollOnce(); const second = ui._pollOnce();
  await Promise.resolve();
  assert.equal(requests, 1);
  ui.searchId = 'new';
  complete(json({ status: 'completed', results: [{ title: 'stale' }] }));
  await Promise.all([first, second]);
  assert.equal(rendered, 0); assert.equal(ui.busy, true);
});

test('submitted account secrets leave the form and the login request has enough time', async () => {
  const requests = [];
  globalThis.fetch = async (url, options) => { requests.push({ url, options }); return json({ mode: 'free', connected: true }); };
  const { ui, nodes } = fixture(); await ui.refreshStatus();
  nodes.get('#slskUser').value = 'account'; nodes.get('#slskPass').value = 'private';
  await ui.saveConfig();
  assert.equal(nodes.get('#slskPass').value, '');
  const request = requests.find(c => c.url.endsWith('/config'));
  assert.equal(JSON.parse(request.options.body).slskPass, 'private');
  assert.equal(request.options.signal.aborted, false);
});

test('file adoption releases the search UI busy state after the asynchronous loader finishes', async () => {
  globalThis.fetch = async url => url.endsWith('/download')
    ? new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'audio/wav', 'X-Filename': 'test.wav' } })
    : json({ mode: 'free', connected: true });
  let adopted;
  const { ui } = fixture({ onFiles: async files => { await Promise.resolve(); adopted = files; } });
  await ui.refreshStatus(); await ui.play({ title: 'Test', filename: 'test.wav' });
  assert.equal(adopted[0].name, 'test.wav'); assert.equal(ui.busy, false);
});

test('hosted accounts keep local daemon and bridge-token configuration out of the form', async () => {
  globalThis.fetch = async url => json(url.endsWith('/session') ? { token: 'session-one' } : { mode: 'free', connected: true });
  const { ui, nodes } = fixture({ apiBase: 'https://music.example', sessionAuth: true });
  await ui.refreshStatus();
  assert.equal(nodes.get('#slskAdvanced').classList.contains('hidden'), true);
});

test('Play creates its selection ticket before downloading and passes it to the audio loader', async () => {
  let requested = false, selected = false, adopted;
  globalThis.fetch = async url => {
    if (!url.endsWith('/download')) return json({ mode: 'free', connected: true });
    requested = true; assert.equal(selected, true);
    return new Response(new Uint8Array([1]), { headers: { 'X-Filename': 'owned.wav' } });
  };
  const ticket = {};
  const { ui } = fixture({ onSelect() { assert.equal(requested, false); selected = true; return ticket; },
    onFiles(_files, value) { adopted = value; } });
  await ui.ready; await ui.play({ filename: 'owned.wav' });
  assert.equal(adopted, ticket);
});

test('a later source selection invalidates a pending Soulseek download', async () => {
  let complete, adopted = 0;
  globalThis.fetch = async url => url.endsWith('/download')
    ? new Promise(resolve => { complete = resolve; }) : json({ mode: 'free', connected: true });
  const { ui } = fixture({ onFiles() { adopted++; } }); await ui.ready;
  const old = ui.play({ filename: 'old.wav' }); await Promise.resolve();
  ui.resetBusy();
  complete(new Response(new Uint8Array([1]), { headers: { 'X-Filename': 'old.wav' } }));
  await old;
  assert.equal(adopted, 0); assert.equal(ui.busy, false);
});

test('a late initial status cannot overwrite a newer successful account connection', async () => {
  let completeStatus;
  globalThis.fetch = async url => url.endsWith('/status')
    ? new Promise(resolve => { completeStatus = resolve; }) : json({ mode: 'direct', connected: true, note: 'Connected' });
  const { ui, nodes } = fixture();
  nodes.get('#slskUser').value = 'account'; nodes.get('#slskPass').value = 'private';
  await ui.saveConfig();
  completeStatus(json({ mode: 'free', connected: true })); await ui.ready;
  assert.equal(ui.status.mode, 'direct');
});

test('expired hosted mutations disconnect visibly and cannot silently search free music', async () => {
  let sessions = 0, searches = 0;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/session')) return json({ token: `session-${++sessions}` });
    if (url.endsWith('/status')) return json({ mode: sessions === 1 ? 'direct' : 'free', connected: true });
    if (url.endsWith('/search') && options.method === 'POST') {
      return ++searches === 1 ? json({ error: 'Session expired' }, 401) : json({ id: 'free-search' });
    }
    return json({ status: 'completed', mode: 'free', results: [] });
  };
  const { ui, nodes } = fixture({ apiBase: 'https://music.example', sessionAuth: true });
  await ui.ready; assert.match(nodes.get('#slskSettingsBtn').textContent, /✓/);
  await ui.search('account song');
  assert.equal(ui.status.connected, false); assert.equal(ui.status.mode, 'offline');
  assert.doesNotMatch(nodes.get('#slskSettingsBtn').textContent, /✓/);
  assert.equal(nodes.get('#slskRetryBtn').classList.contains('hidden'), false);
  assert.match(nodes.get('#slskStatus').textContent, /reconnect|retry/i);
  await ui.search('account song');
  assert.equal(searches, 1); assert.equal(sessions, 1, 'no new free session from a hidden mutation retry');
  await ui.refreshStatus(); assert.equal(ui.status.mode, 'free');
  await ui.search('explicitly retry in free mode'); assert.equal(searches, 2);
});

test('expired download displays reconnect and blocks another Play until explicit recovery', async () => {
  let selected = 0, downloaded = 0;
  globalThis.fetch = async url => {
    if (url.endsWith('/session')) return json({ token: 'session-one' });
    if (url.endsWith('/download')) { downloaded++; return json({ error: 'Session expired' }, 410); }
    return json({ mode: 'direct', connected: true });
  };
  const { ui, nodes } = fixture({ apiBase: 'https://music.example', sessionAuth: true,
    onSelect() { selected++; }, onFiles() { assert.fail('expired download cannot adopt audio'); } });
  await ui.ready; await ui.play({ filename: 'song.wav' }); await ui.play({ filename: 'song.wav' });
  assert.equal(downloaded, 1); assert.equal(selected, 1);
  assert.equal(ui.status.connected, false);
  assert.match(nodes.get('#slskStatus').textContent, /reconnect|retry/i);
});

test('pagehide invalidates a busy search and BFCache restoration permits another search', async () => {
  globalThis.fetch = async url => json(url.endsWith('/search') ? { id: 'restored-search' }
    : url.includes('/search/') ? { status: 'completed', mode: 'free', results: [] } : { mode: 'free', connected: true });
  const { ui, nodes } = fixture(); await ui.ready;
  ui.busy = true; ui.searchId = 'before-hide'; nodes.get('#slskSearchBtn').disabled = true;
  ui._pageHide();
  assert.equal(ui.busy, false); assert.equal(ui.searchId, null);
  assert.equal(nodes.get('#slskSearchBtn').disabled, false);
  await ui._pageShow({ persisted: true });
  await ui.search('after restore');
  assert.equal(ui.searchId, 'restored-search'); assert.equal(ui.busy, false);
});

test('Soulseek passwords preserve leading and trailing bytes', async () => {
  let password;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/config')) password = JSON.parse(options.body).slskPass;
    return json({ mode: 'direct', connected: true });
  };
  const { ui, nodes } = fixture(); await ui.ready;
  nodes.get('#slskUser').value = ' account '; nodes.get('#slskPass').value = ' private password ';
  await ui.saveConfig(); assert.equal(password, ' private password ');
  assert.equal(nodes.get('#slskPass').value, '');
});

test('BFCache cannot briefly search free music under a cached Soulseek-connected badge', async () => {
  let sessions = 0, searches = 0;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/session')) return json(options.method === 'POST' ? { token: `token-${++sessions}` } : {});
    if (url.endsWith('/status')) return json({ mode: sessions === 1 ? 'direct' : 'free', connected: true });
    if (url.endsWith('/search')) { searches++; return json({ id: 'bf-search' }); }
    return json({ status: 'completed', mode: 'free', results: [] });
  };
  const { ui } = fixture({ apiBase: 'https://music.example', sessionAuth: true }); await ui.ready;
  ui._pageHide();
  await ui.search('before restored status'); assert.equal(searches, 0);
  await ui._pageShow({ persisted: true }); assert.equal(ui.status.mode, 'free');
  await ui.search('after explicit free status'); assert.equal(searches, 1);
});
