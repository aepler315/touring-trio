import test from 'node:test';
import assert from 'node:assert/strict';
import { SoulseekTransport } from '../src/soulseek/SoulseekTransport.js';

test('hosted requests share one memory-only session and authenticate every API request', async () => {
  const calls = [];
  const transport = new SoulseekTransport({ apiBase: 'https://music.example/', sessionAuth: true,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return new Response(JSON.stringify(url.endsWith('/session') ? { token: 'one-private-session' } : { mode: 'free' }));
    } });
  await Promise.all([transport.request('/api/soulseek/status'), transport.request('/api/soulseek/demo')]);
  assert.equal(calls.filter(c => c.url.endsWith('/session')).length, 1);
  assert.equal(calls[0].options.method, 'POST');
  for (const c of calls.slice(1)) assert.equal(new Headers(c.options.headers).get('Authorization'), 'Bearer one-private-session');
  assert.ok(calls.every(c => c.url.startsWith('https://music.example/api/soulseek/')));
});

test('local protected bridge receives its current access token without starting a hosted session', async () => {
  let token = 'local-secret'; const calls = [];
  const transport = new SoulseekTransport({ bridgeToken: () => token,
    fetchImpl: async (url, options) => { calls.push({ url, options }); return new Response('{}'); } });
  await transport.request('/api/soulseek/status'); token = 'replacement';
  await transport.request('/api/soulseek/status');
  assert.equal(calls.length, 2); assert.equal(calls[0].url, '/api/soulseek/status');
  assert.equal(new Headers(calls[0].options.headers).get('X-Midio-Bridge-Token'), 'local-secret');
  assert.equal(new Headers(calls[1].options.headers).get('X-Midio-Bridge-Token'), 'replacement');
});

test('expired hosted reads create a new session, but mutations are not silently repeated', async () => {
  let sessions = 0, apiCalls = 0;
  const transport = new SoulseekTransport({ apiBase: 'https://music.example', sessionAuth: true,
    fetchImpl: async url => {
      if (url.endsWith('/session')) return new Response(JSON.stringify({ token: `session-${++sessions}` }));
      apiCalls++;
      return apiCalls === 1 || apiCalls === 3 ? new Response('{}', { status: 401 }) : new Response('{}');
    } });
  assert.equal((await transport.request('/api/soulseek/status')).status, 200);
  assert.equal(sessions, 2);
  assert.equal((await transport.request('/api/soulseek/config', { method: 'POST', body: '{}' })).status, 401);
  assert.equal(apiCalls, 3);
});

test('bridge endpoints reject embedded credentials, insecure remote URLs and arbitrary request paths', () => {
  for (const apiBase of ['https://user:secret@example.com', 'http://example.com', 'https://example.com?key=secret']) {
    assert.throws(() => new SoulseekTransport({ apiBase }));
  }
  const transport = new SoulseekTransport();
  assert.throws(() => transport.request('/other/path'));
});

test('the API login deadline starts after a cold hosted session has finished starting', async () => {
  const saved = AbortSignal.timeout, durations = []; let started;
  AbortSignal.timeout = ms => { durations.push(ms); return new AbortController().signal; };
  const transport = new SoulseekTransport({ apiBase: 'https://music.example', sessionAuth: true,
    fetchImpl: async url => url.endsWith('/session') ? new Promise(resolve => { started = resolve; }) : new Response('{}') });
  try {
    const response = transport.request('/api/soulseek/config', { method: 'POST', timeoutMs: 30000 });
    await Promise.resolve(); assert.deepEqual(durations, [75000]);
    started(new Response(JSON.stringify({ token: 'private-session' })));
    await response; assert.deepEqual(durations, [75000, 30000]);
  } finally { AbortSignal.timeout = saved; }
});

test('page exit releases the memory session with authenticated keepalive', async () => {
  const calls = [];
  const transport = new SoulseekTransport({ apiBase: 'https://music.example', sessionAuth: true,
    fetchImpl: async (url, options) => { calls.push({ url, options }); return new Response(JSON.stringify({ token: 'private-session' })); } });
  await transport.request('/api/soulseek/status'); await transport.closeSession();
  const ended = calls.at(-1);
  assert.equal(ended.options.method, 'DELETE'); assert.equal(ended.options.keepalive, true);
  assert.equal(new Headers(ended.options.headers).get('Authorization'), 'Bearer private-session');
  assert.equal(transport.sessionToken, null);
});

test('a session finishing after page exit is released instead of becoming an orphan', async () => {
  let complete; const ended = [];
  const transport = new SoulseekTransport({ apiBase: 'https://music.example', sessionAuth: true,
    fetchImpl: async (_url, options) => {
      if (options.method === 'POST') return new Promise(resolve => { complete = resolve; });
      if (options.method === 'DELETE') ended.push(new Headers(options.headers).get('Authorization'));
      return new Response('{}');
    } });
  const request = transport.request('/api/soulseek/status'); await Promise.resolve();
  await transport.closeSession();
  complete(new Response(JSON.stringify({ token: 'late-session' })));
  await assert.rejects(request, /session ended/);
  assert.deepEqual(ended, ['Bearer late-session']); assert.equal(transport.sessionToken, null);
});
