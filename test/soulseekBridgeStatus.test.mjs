import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
const require = createRequire(import.meta.url);

let serial = 0;
async function bridge(t, fetchImpl, env = {}) {
  const beforeFetch = globalThis.fetch;
  const keys = ['SLSK_USER', 'SLSK_PASS', 'SLSKD_URL', 'SLSKD_API_KEY', 'SLSK_INCOMING_PORT'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  for (const key of keys) {
    if (env[key] === undefined) delete process.env[key]; else process.env[key] = env[key];
  }
  globalThis.fetch = fetchImpl;
  t.after(() => {
    globalThis.fetch = beforeFetch;
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
  });
  return import(`../tools/soulseek-bridge.mjs?status-test=${++serial}`);
}
const response = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const loggedIn = { server: { isConnected: true, isLoggedIn: true, state: 'Connected, LoggedIn' } };
function useDirectClient(t, Client) {
  const module = require('slsk-client'), original = module.SlskClient;
  module.SlskClient = Client;
  t.after(() => { module.SlskClient = original; });
}

test('direct login preserves the password exactly as entered', async t => {
  let received;
  useDirectClient(t, class {
    async login(user, password) { received = { user, password }; }
    destroy() {}
  });
  const api = await bridge(t, async () => { throw Error('no daemon'); });
  await api.setConfig({ mode: 'direct', slskUser: ' test-account ', slskPass: ' password with spaces ' });
  assert.deepEqual(received, { user: 'test-account', password: ' password with spaces ' });
  await api.setConfig({ mode: 'free' });
});

test('status probes the configured daemon and confirms network login before reporting connected', async t => {
  const calls = [];
  const api = await bridge(t, async url => { calls.push(url); return response(loggedIn); });
  const status = await api.setConfig({ mode: 'slskd', slskdUrl: 'http://127.0.0.1:5049' });
  assert.equal(status.connected, true);
  assert.equal(status.slskdReady, true);
  assert.equal(status.slskdLoggedIn, true);
  assert.equal(status.needsLogin, false);
  assert.deepEqual(calls, ['http://127.0.0.1:5049/api/v0/application']);
});

test('an unreachable custom daemon cannot appear connected or silently return free results', async t => {
  const calls = [];
  const api = await bridge(t, async url => { calls.push(url); throw Error('offline'); });
  await api.setConfig({ mode: 'slskd', slskdUrl: 'http://127.0.0.1:5049' });
  const status = await api.getStatus();
  assert.equal(status.connected, false); assert.equal(status.slskdReady, false);
  assert.match(status.note, /reach|start|unavailable/i);
  await assert.rejects(api.startSearch('test recording'), /slskd|reach/i);
  assert.ok(calls.every(url => url.startsWith('http://127.0.0.1:5049/api/')));
});

test('a connected TCP server is not a Soulseek login', async t => {
  const api = await bridge(t, async () => response({ server: { isConnected: true, isLoggedIn: false } }));
  await api.setConfig({ mode: 'slskd', slskdUrl: 'http://127.0.0.1:5049' });
  const status = await api.getStatus();
  assert.equal(status.slskdReady, true); assert.equal(status.connected, false);
  assert.equal(status.slskdLoggedIn, false); assert.equal(status.needsLogin, true);
  await assert.rejects(api.startSearch('test recording'), /log.*in|account/i);
});

test('probe caching includes credentials and does not return keys or upstream bodies', async t => {
  let calls = 0;
  const api = await bridge(t, async (_url, options) => {
    calls++;
    return options.headers['X-API-Key'] === 'correct-test-key' ? response(loggedIn)
      : response({ error: 'sensitive upstream echo: wrong-test-key' }, 401);
  });
  const ok = await api.probeSlskd('http://127.0.0.1:5049', 'correct-test-key');
  const denied = await api.probeSlskd('http://127.0.0.1:5049', 'wrong-test-key');
  assert.equal(ok.ok, true); assert.equal(denied.ok, false); assert.equal(calls, 2);
  assert.match(denied.error, /API key|authentication/i);
  assert.doesNotMatch(JSON.stringify([ok, denied]), /correct-test-key|wrong-test-key|sensitive upstream/);
  await api.probeSlskd('http://127.0.0.1:5049', 'wrong-test-key');
  assert.equal(calls, 2, 'the same failed credential context may be cached');
});

test('explicit daemon search failures remain Soulseek errors', async t => {
  const calls = [];
  const api = await bridge(t, async url => {
    calls.push(url);
    return url.endsWith('/application') ? response(loggedIn) : response({ error: 'private upstream body' }, 503);
  });
  await api.setConfig({ mode: 'slskd', slskdUrl: 'http://127.0.0.1:5049' });
  await assert.rejects(api.startSearch('test recording'), error => /slskd.*503/i.test(error.message) && !error.message.includes('private upstream body'));
  assert.ok(calls.every(url => url.startsWith('http://127.0.0.1:5049/api/')));
});

test('a daemon transport failure during search remains an actionable Soulseek error', async t => {
  const api = await bridge(t, async url => {
    if (url.endsWith('/application')) return response(loggedIn);
    throw Error('connection closed');
  });
  await api.setConfig({ mode: 'slskd', slskdUrl: 'http://127.0.0.1:5049' });
  await assert.rejects(api.startSearch('test recording'), /reach local slskd|local slskd.*respond/i);
});

test('malformed application responses are unavailable, not logged-in daemons', async t => {
  const api = await bridge(t, async () => new Response('<html>not an API</html>', { status: 200 }));
  const status = await api.setConfig({ mode: 'slskd', slskdUrl: 'http://127.0.0.1:5049' });
  assert.equal(status.slskdReady, false); assert.equal(status.connected, false);
  assert.match(status.note, /invalid.*status/i);
});

test('an environment daemon without an API key is explicit configuration', async t => {
  const api = await bridge(t, async () => response({ server: { isConnected: false, isLoggedIn: false } }),
    { SLSKD_URL: 'http://127.0.0.1:5049' });
  const status = await api.getStatus();
  assert.equal(status.mode, 'slskd'); assert.equal(status.connected, false);
  await assert.rejects(api.startSearch('test recording'), /log.*in|account/i);
});

test('incomplete direct credentials cannot degrade into free search', async t => {
  const api = await bridge(t, async () => { throw Error('no daemon'); }, { SLSK_USER: 'test-account' });
  assert.equal((await api.getStatus()).mode, 'direct');
  await assert.rejects(api.startSearch('test recording'), /username.*password|sign in/i);
});

test('default mode still offers free music when no daemon or account is configured', async t => {
  const api = await bridge(t, async () => { throw Error('no daemon'); });
  const status = await api.getStatus();
  assert.equal(status.mode, 'free'); assert.equal(status.connected, true);
  assert.equal(status.freeSearch, true);
});

for (const incomingPort of [undefined, '0', '65535']) {
  test(`direct client respects ${incomingPort === undefined ? 'its local default listener' : 'operator incoming port ' + incomingPort}`, async t => {
    let options;
    useDirectClient(t, class { constructor(value) { options = value; } async login() {} destroy() {} });
    const api = await bridge(t, async () => { throw Error('no daemon'); }, { SLSK_INCOMING_PORT: incomingPort });
    const status = await api.setConfig({ mode: 'direct', slskUser: 'test-account', slskPass: 'test-password' });
    assert.equal(status.connected, true);
    assert.equal(options.incomingPort, incomingPort === undefined ? undefined : Number(incomingPort));
    await api.setConfig({ mode: 'free' });
  });
}

for (const incomingPort of ['-1', '65536', '1.5', 'Infinity', '', 'not-a-port']) {
  test(`invalid direct listener port ${JSON.stringify(incomingPort)} cannot create a client`, async t => {
    let created = 0;
    useDirectClient(t, class { constructor() { created++; } async login() {} destroy() {} });
    const api = await bridge(t, async () => { throw Error('no daemon'); }, { SLSK_INCOMING_PORT: incomingPort });
    const status = await api.setConfig({ mode: 'direct', slskUser: 'test-account', slskPass: 'test-password' });
    assert.equal(status.connected, false); assert.equal(created, 0);
    assert.match(status.note, /SLSK_INCOMING_PORT.*0.*65535/);
  });
}

test('a cleared login cannot install its stale client or change the new configuration', async t => {
  let completeLogin; const clients = [];
  useDirectClient(t, class {
    constructor() { this.destroyed = false; clients.push(this); }
    login() { return new Promise(resolve => { completeLogin = resolve; }); }
    destroy() { this.destroyed = true; }
  });
  const api = await bridge(t, async () => { throw Error('no daemon'); });
  const attempt = api.setConfig({ mode: 'direct', slskUser: 'test-account', slskPass: 'test-password' });
  await api.setConfig({ mode: 'free' });
  completeLogin();
  const settled = await attempt;
  assert.equal(clients[0].destroyed, true);
  assert.equal(settled.mode, 'free');
  assert.equal((await api.getStatus()).mode, 'free');
});

test('direct status follows disconnect, reconnect and another-client login events', async t => {
  let client;
  useDirectClient(t, class extends EventEmitter {
    constructor() { super(); client = this; }
    async login() {}
    destroy() {}
  });
  const api = await bridge(t, async () => { throw Error('no daemon'); });
  await api.setConfig({ mode: 'direct', slskUser: 'test-account', slskPass: 'test-password' });
  assert.equal((await api.getStatus()).connected, true);
  client.emit('server-disconnect', { reconnecting: true });
  const disconnected = await api.getStatus();
  assert.equal(disconnected.connected, false); assert.match(disconnected.note, /reconnect|connection/i);
  client.emit('server-reconnect');
  assert.equal((await api.getStatus()).connected, true);
  client.emit('relogged');
  const relogged = await api.getStatus();
  assert.equal(relogged.connected, false); assert.match(relogged.note, /another.*client|another.*session/i);
  await api.setConfig({ mode: 'free' });
  client.emit('server-reconnect');
  assert.equal((await api.getStatus()).mode, 'free', 'old events cannot restore an obsolete client');
});
