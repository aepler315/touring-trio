import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createSoulseekServer } from '../tools/soulseek-server.mjs';
import { createSoulseekSession } from '../tools/soulseek/session.mjs';
import { createSessionWorker } from '../tools/soulseek/worker-client.mjs';

const ORIGIN = 'https://touring-trio.onrender.com';
function fakeBridge(owner) {
  const own = { id: `track-${owner}`, filename: 'Artist/song.mp3', source: 'free', url: 'https://example.test/song.mp3', size: 3 };
  let mode = 'free'; let downloaded;
  return { own, get downloaded() { return downloaded; },
    setConfig: async cfg => { mode = cfg.mode; },
    getStatus: async () => ({ mode, connected: true }),
    listDemoCatalog: () => [],
    startSearch: async () => ({ id: `search-${owner}`, mode }),
    getSearch: id => id === `search-${owner}` ? { id, status: 'completed', results: [own], resultCount: 1 } : null,
    downloadResult: async item => { downloaded = item; return { buffer: Buffer.from('abc'), filename: 'Björk – Jóga.mp3', contentType: 'audio/mpeg' }; },
  };
}

async function fixture(t, options = {}) {
  let serial = 0; const bridges = [], closed = [];
  const service = createSoulseekServer({ allowedOrigins: [ORIGIN], ...options,
    workerFactory: async () => {
      const bridge = fakeBridge(++serial); bridges.push(bridge);
      return { call: createSoulseekSession(bridge).call, close: async () => closed.push(serial) };
    } });
  await new Promise(resolve => service.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${service.server.address().port}`;
  t.after(() => service.close());
  const request = (route, { token, body, origin = ORIGIN, ...init } = {}) => fetch(base + route, {
    ...init, headers: { ...(origin ? { Origin: origin } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const session = async () => {
    const res = await request('/api/soulseek/session', { method: 'POST', body: {} });
    assert.equal(res.status, 201); return (await res.json()).token;
  };
  return { service, request, session, bridges, closed, base };
}

function partialRequest(base, route, token, text = '{"query":"test"}') {
  let resolveResponse;
  const response = new Promise(resolve => { resolveResponse = resolve; });
  const req = http.request(base + route, { method: 'POST', headers: {
    Origin: ORIGIN, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(text),
  } }, res => { res.resume(); res.on('end', () => resolveResponse(res.statusCode)); });
  req.on('error', () => resolveResponse('closed'));
  req.write(text.slice(0, -1));
  return { req, response, finish: () => req.end(text.slice(-1)) };
}

test('health is public, API origins and bearer sessions are explicit', async t => {
  const { request, session } = await fixture(t);
  assert.equal((await request('/healthz', { origin: null })).status, 200);
  assert.equal((await request('/api/soulseek/status')).status, 401);
  const denied = await request('/api/soulseek/session', { method: 'POST', body: {}, origin: 'https://evil.example' });
  assert.equal(denied.status, 403); assert.equal(denied.headers.get('access-control-allow-origin'), null);
  assert.equal((await request('/api/soulseek/session', { method: 'POST', body: {}, origin: null })).status, 403);
  const token = await session(); assert.match(token, /^[a-f0-9]{64}$/);
  const status = await request('/api/soulseek/status', { token });
  assert.equal(status.status, 200); assert.equal(status.headers.get('access-control-allow-origin'), ORIGIN);
  assert.equal((await status.json()).mode, 'free');
  const preflight = await request('/api/soulseek/status', { method: 'OPTIONS' });
  assert.equal(preflight.status, 204); assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization/);
});

test('browser sessions cannot read or download each other\'s search results', async t => {
  const { request, session, bridges } = await fixture(t);
  const a = await session(), b = await session();
  const started = await (await request('/api/soulseek/search', { method: 'POST', token: a, body: { query: 'test' } })).json();
  assert.equal((await request('/api/soulseek/search/' + started.id, { token: b })).status, 404);
  const poll = await (await request('/api/soulseek/search/' + started.id, { token: a })).json();
  assert.equal(poll.results.length, 1);
  assert.equal((await request('/api/soulseek/download', { method: 'POST', token: b, body: { item: poll.results[0] } })).status, 403);
  const result = await request('/api/soulseek/download', { method: 'POST', token: a,
    body: { item: { ...poll.results[0], url: 'http://127.0.0.1/private', filename: '../../secret', user: 'attacker' } } });
  assert.equal(result.status, 200); assert.equal(await result.text(), 'abc');
  assert.equal(result.headers.get('x-filename'), encodeURIComponent('Björk – Jóga.mp3'));
  assert.match(result.headers.get('access-control-expose-headers'), /X-Filename/);
  assert.equal(bridges[0].downloaded.url, 'https://example.test/song.mp3', 'only canonical search fields reach the bridge');
  assert.equal(bridges[0].downloaded.filename, 'Artist/song.mp3');
});

test('session expiry and explicit logout terminate workers', async t => {
  let now = 1000;
  const { request, session, service, closed } = await fixture(t, { now: () => now, idleMs: 100 });
  const a = await session(); now += 101; await service.pruneSessions();
  assert.equal((await request('/api/soulseek/status', { token: a })).status, 401); assert.equal(closed.length, 1);
  const b = await session(); assert.equal((await request('/api/soulseek/session', { token: b, method: 'DELETE' })).status, 204);
  assert.equal((await request('/api/soulseek/status', { token: b })).status, 401); assert.equal(closed.length, 2);
});

test('capacity, per-IP bootstrap quota and malformed requests are bounded', async t => {
  const { request, session } = await fixture(t, { maxSessions: 8, maxSessionsPerIp: 2 });
  const token = await session(); await session();
  assert.equal((await request('/api/soulseek/session', { method: 'POST', body: {} })).status, 429);
  assert.equal((await request('/api/soulseek/config', { method: 'POST', token, body: { mode: 'slskd', slskdUrl: 'http://127.0.0.1:5030' } })).status, 400);
  assert.equal((await request('/api/soulseek/search', { method: 'POST', token, body: { query: 'x'.repeat(201) } })).status, 400);
  assert.equal((await request('/api/soulseek/unknown', { token })).status, 404);
  assert.equal((await request('/api/soulseek/session', { method: 'POST', body: { value: 'x'.repeat(17000) } })).status, 413);
});

test('global capacity and bootstrap rate limits recover after logout and time', async t => {
  let now = 1000;
  const { request, session } = await fixture(t, { maxSessions: 1, maxSessionsPerIp: 4, maxCreationsPerMinute: 2, now: () => now });
  const a = await session();
  assert.equal((await request('/api/soulseek/session', { method: 'POST', body: {} })).status, 503);
  await request('/api/soulseek/session', { method: 'DELETE', token: a });
  assert.equal((await request('/api/soulseek/session', { method: 'POST', body: {} })).status, 429);
  now += 60001;
  await session();
});

test('hosted downloads enforce advertised and delivered byte limits', async () => {
  const bridge = fakeBridge('large'); const session = createSoulseekSession(bridge, { maxDownloadBytes: 2 });
  const started = await session.call('search', { query: 'test' }); await session.call('poll', { id: started.id });
  await assert.rejects(session.call('download', { item: bridge.own }), error => error.status === 413);
  assert.equal(bridge.downloaded, undefined);
  bridge.own.size = 1;
  const second = createSoulseekSession(bridge, { maxDownloadBytes: 2 });
  await second.call('search', { query: 'test' }); await second.call('poll', { id: started.id });
  await assert.rejects(second.call('download', { item: bridge.own }), error => error.status === 413);
});

test('account configuration and disconnect stay within the owning session', async t => {
  const { request, session, bridges } = await fixture(t);
  const a = await session(), b = await session();
  assert.equal((await request('/api/soulseek/config', { token: a, method: 'POST',
    body: { mode: 'direct', slskUser: 'private-user', slskPass: 'private-password' } })).status, 200);
  assert.equal((await (await request('/api/soulseek/status', { token: a })).json()).mode, 'direct');
  assert.equal((await (await request('/api/soulseek/status', { token: b })).json()).mode, 'free');
  assert.equal(bridges.length, 2);
});

test('only one hosted recording downloads at a time and the lease releases', async t => {
  const { request, session, bridges } = await fixture(t);
  const a = await session(), b = await session();
  for (const token of [a, b]) {
    const start = await (await request('/api/soulseek/search', { token, method: 'POST', body: { query: 'test' } })).json();
    await request('/api/soulseek/search/' + start.id, { token });
  }
  let resolveDownload, started;
  const active = new Promise(resolve => { started = resolve; });
  const pending = new Promise(resolve => { resolveDownload = resolve; });
  const download = bridges[0].downloadResult;
  bridges[0].downloadResult = async item => { started(); await pending; return download(item); };
  const first = request('/api/soulseek/download', { token: a, method: 'POST', body: { item: bridges[0].own } });
  await active;
  assert.equal((await request('/api/soulseek/download', { token: b, method: 'POST', body: { item: bridges[1].own } })).status, 503);
  resolveDownload(); assert.equal((await first).status, 200);
  assert.equal((await request('/api/soulseek/download', { token: b, method: 'POST', body: { item: bridges[1].own } })).status, 200);
});

test('real session workers start free and clear private account environment', async () => {
  const before = [process.env.SLSK_USER, process.env.SLSK_PASS, process.env.SLSKD_URL];
  process.env.SLSK_USER = 'operator-private'; process.env.SLSK_PASS = 'operator-secret'; process.env.SLSKD_URL = 'http://not-loopback.invalid';
  let worker;
  try {
    worker = await createSessionWorker();
    const status = await worker.call('status');
    assert.equal(status.mode, 'free'); assert.equal(status.user, null);
    assert.equal(JSON.stringify(status).includes('operator-'), false);
  } finally {
    await worker?.close();
    for (const [index, key] of ['SLSK_USER', 'SLSK_PASS', 'SLSKD_URL'].entries()) {
      if (before[index] === undefined) delete process.env[key]; else process.env[key] = before[index];
    }
  }
});

test('actual worker RPC transfers pooled and marked small download buffers', async () => {
  const worker = await createSessionWorker({ bridgeUrl: new URL('./fixtures/soulseek-worker.mjs', import.meta.url) });
  try {
    const { tracks } = await worker.call('demo');
    for (const item of tracks) {
      const result = await worker.call('download', { item });
      assert.equal(result.buffer.byteLength, 3);
      assert.equal(Buffer.from(result.buffer).toString(), item.id === 'pooled' ? 'abc' : 'xxx');
    }
  } finally { await worker.close(); }
});

test('partial JSON bodies reserve request slots before parsing completes', async t => {
  const { base, service, session, request } = await fixture(t);
  const token = await session();
  let arrived = 0, resolveArrivals;
  const arrivals = new Promise(resolve => { resolveArrivals = resolve; });
  service.server.on('request', req => {
    if (req.url === '/api/soulseek/search' && ++arrived === 2) setImmediate(resolveArrivals);
  });
  const first = partialRequest(base, '/api/soulseek/search', token);
  const second = partialRequest(base, '/api/soulseek/search', token);
  try {
    await arrivals;
    assert.equal((await request('/api/soulseek/status', { token })).status, 429);
    first.finish(); second.finish();
    assert.equal(await first.response, 200); assert.equal(await second.response, 200);
    assert.equal((await request('/api/soulseek/status', { token })).status, 200);
  } finally { first.req.destroy(); second.req.destroy(); }
});

test('configuration locks before body parsing and releases after malformed JSON', async t => {
  const { base, service, session, request } = await fixture(t);
  const token = await session();
  let resolveArrival; const arrived = new Promise(resolve => { resolveArrival = resolve; });
  service.server.once('request', () => setImmediate(resolveArrival));
  const first = partialRequest(base, '/api/soulseek/config', token, '{"mode":"free"X');
  try {
    await arrived;
    assert.equal((await request('/api/soulseek/config', { token, method: 'POST', body: { mode: 'free' } })).status, 429);
    first.finish(); assert.equal(await first.response, 400);
    assert.equal((await request('/api/soulseek/config', { token, method: 'POST', body: { mode: 'free' } })).status, 200);
  } finally { first.req.destroy(); }
});

test('an incomplete JSON body has a short deadline and frees its request slot', async t => {
  const { base, session, request } = await fixture(t, { bodyTimeoutMs: 30 });
  const token = await session();
  const first = partialRequest(base, '/api/soulseek/search', token);
  try {
    const outcome = await Promise.race([first.response, new Promise(resolve => setTimeout(() => resolve('timed out'), 150))]);
    assert.equal(outcome, 408);
    assert.equal((await request('/api/soulseek/status', { token })).status, 200);
  } finally { first.req.destroy(); }
});
