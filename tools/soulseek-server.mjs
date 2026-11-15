import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { createSessionWorker } from './soulseek/worker-client.mjs';
import { SoulseekApiError } from './soulseek/session.mjs';
import { contentDisposition } from './lib/content-disposition.mjs';

const PREFIX = '/api/soulseek/';
const DEFAULT_ORIGIN = 'https://touring-trio.onrender.com';

function json(res, status, value) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function body(req, limit, timeoutMs) {
  const contentType = String(req.headers['content-type'] || '').split(';')[0].trim();
  if (contentType !== 'application/json') throw new SoulseekApiError(415, 'Send application/json.');
  if (Number(req.headers['content-length']) > limit) { req.resume(); throw new SoulseekApiError(413, 'Request body is too large.'); }
  return new Promise((resolve, reject) => {
    let chunks = [], size = 0, settled = false;
    const timer = setTimeout(() => {
      if (settled) return; settled = true; chunks = [];
      reject(new SoulseekApiError(408, 'The music request body took too long. Try again.'));
      req.resume();
    }, timeoutMs); timer.unref();
    req.on('data', chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) { settled = true; clearTimeout(timer); chunks = []; reject(new SoulseekApiError(413, 'Request body is too large.')); return; }
      chunks.push(chunk);
    });
    req.on('error', () => { if (!settled) { settled = true; clearTimeout(timer); reject(new SoulseekApiError(400, 'Could not read the request.')); } });
    req.on('end', () => {
      if (settled) return; settled = true; clearTimeout(timer);
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error();
        resolve(data);
      } catch { reject(new SoulseekApiError(400, 'Invalid JSON request.')); }
    });
  });
}

export function createSoulseekServer({
  allowedOrigins = [DEFAULT_ORIGIN], workerFactory = createSessionWorker,
  maxSessions = 8, maxSessionsPerIp = 2, maxCreationsPerMinute = 12,
  idleMs = 15 * 60 * 1000, maxDownloadBytes = 64 * 1024 * 1024,
  maxBodyBytes = 16 * 1024, bodyTimeoutMs = 10000, maxRequestsPerMinute = 90, trustProxy = false, now = Date.now,
} = {}) {
  const origins = new Set(allowedOrigins), sessions = new Map(), creationRates = new Map();
  let downloading = false, closing = false;
  function clientIp(req) {
    if (trustProxy) {
      const last = String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim();
      if (isIP(last)) return last;
    }
    return req.socket.remoteAddress || 'unknown';
  }
  async function remove(token) {
    const session = sessions.get(token); if (!session) return;
    sessions.delete(token);
    try { await (await session.workerPromise).close(); } catch { /* worker already exited */ }
  }
  async function pruneSessions() {
    const time = now();
    await Promise.all([...sessions].filter(([, session]) => session.inflight === 0 && time - session.lastSeen >= idleMs).map(([token]) => remove(token)));
    for (const [ip, rate] of creationRates) if (time - rate.started >= 60000) creationRates.delete(ip);
  }
  function rateAllowed(rate, limit) {
    if (now() - rate.started >= 60000) { rate.started = now(); rate.count = 0; }
    return ++rate.count <= limit;
  }
  async function dispatch(req, res) {
    const pathname = new URL(req.url || '/', 'http://soulseek.invalid').pathname;
    if (pathname === '/healthz' && req.method === 'GET') { json(res, 200, { ok: true }); return; }
    if (!pathname.startsWith(PREFIX)) { json(res, 404, { error: 'Not found' }); return; }
    const origin = String(req.headers.origin || '');
    if (!origins.has(origin)) { json(res, 403, { error: 'This website is not allowed to use the music bridge.' }); return; }
    res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Expose-Headers', 'X-Filename, Content-Disposition');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    if (closing) throw new SoulseekApiError(503, 'Music search is restarting. Try again shortly.');
    await pruneSessions();
    const action = pathname.slice(PREFIX.length);
    if (action === 'session' && req.method === 'POST') {
      await body(req, maxBodyBytes, bodyTimeoutMs);
      const ip = clientIp(req);
      if (!creationRates.has(ip)) {
        if (creationRates.size >= 1024) throw new SoulseekApiError(503, 'Music search is busy. Try again shortly.');
        creationRates.set(ip, { started: now(), count: 0 });
      }
      if (!rateAllowed(creationRates.get(ip), maxCreationsPerMinute)) throw new SoulseekApiError(429, 'Too many new music sessions. Try again in a minute.');
      if ([...sessions.values()].filter(session => session.ip === ip).length >= maxSessionsPerIp) throw new SoulseekApiError(429, 'Too many music sessions from this connection. Close another tab or try again later.');
      if (sessions.size >= maxSessions) throw new SoulseekApiError(503, 'Music search is busy. Try again shortly.');
      const token = randomBytes(32).toString('hex');
      const session = { ip, lastSeen: now(), inflight: 0, lastConfig: null, rate: { started: now(), count: 0 } };
      // Reserve capacity before async worker construction; parallel bootstraps
      // cannot exceed either the per-IP or global cap.
      sessions.set(token, session);
      session.workerPromise = Promise.resolve().then(() => workerFactory({ maxDownloadBytes }));
      try { await session.workerPromise; }
      catch { sessions.delete(token); throw new SoulseekApiError(503, 'Music search could not start. Try again shortly.'); }
      json(res, 201, { token, expiresInMs: idleMs }); return;
    }
    const authorization = String(req.headers.authorization || '');
    const token = /^Bearer ([a-f0-9]{64})$/.exec(authorization)?.[1];
    const session = token && sessions.get(token);
    if (!session) throw new SoulseekApiError(401, 'Music session expired. Reconnect and try again.');
    session.lastSeen = now();
    if (!rateAllowed(session.rate, maxRequestsPerMinute)) throw new SoulseekApiError(429, 'Too many music requests. Try again in a minute.');
    if (action === 'session' && req.method === 'DELETE') { await remove(token); res.writeHead(204); res.end(); return; }
    if (session.inflight >= 2) throw new SoulseekApiError(429, 'This music session is busy. Try again shortly.');
    session.inflight++;
    let operation, payload = {}, downloadReserved = false, configReserved = false;
    const previousConfig = session.lastConfig;
    try {
    if (action === 'status' && req.method === 'GET') operation = 'status';
    else if (action === 'demo' && req.method === 'GET') operation = 'demo';
    else if (action === 'config' && ['POST', 'DELETE'].includes(req.method)) {
      if (session.configInFlight || session.lastConfig !== null && now() - session.lastConfig < 2000) throw new SoulseekApiError(429, 'Wait a moment before reconnecting.');
      session.configInFlight = true; configReserved = true; session.lastConfig = now();
      payload = req.method === 'DELETE' ? { mode: 'free' } : await body(req, maxBodyBytes, bodyTimeoutMs);
      operation = 'config';
    } else if (action === 'search' && req.method === 'POST') { operation = 'search'; payload = await body(req, maxBodyBytes, bodyTimeoutMs); }
    else if (/^search\/[A-Za-z0-9_-]{1,128}$/.test(action) && req.method === 'GET') { operation = 'poll'; payload = { id: action.slice(7) }; }
    else if (action === 'download' && req.method === 'POST') { operation = 'download'; payload = await body(req, maxBodyBytes, bodyTimeoutMs); }
    else throw new SoulseekApiError(404, 'Not found');
    if (operation === 'download' && downloading) throw new SoulseekApiError(503, 'Another recording is downloading. Try again shortly.');
    if (operation === 'download') { downloading = true; downloadReserved = true; }
      const worker = await session.workerPromise;
      let result;
      try { result = await worker.call(operation, payload); }
      catch (error) {
        if (worker.closed) { await remove(token); throw new SoulseekApiError(401, 'Music session ended. Reconnect and try again.'); }
        throw error;
      }
      if (operation === 'download') {
        const bytes = result?.buffer;
        if (!(bytes instanceof Uint8Array) || bytes.byteLength > maxDownloadBytes) throw new SoulseekApiError(413, 'This recording exceeds the hosted download limit.');
        res.writeHead(200, { 'Content-Type': result.contentType || 'application/octet-stream',
          'Content-Length': bytes.byteLength, 'Content-Disposition': contentDisposition(result.filename),
          'X-Filename': encodeURIComponent(result.filename || 'track.mp3') });
        res.end(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
      } else json(res, 200, result);
    } catch (error) {
      if (configReserved && error.status >= 400 && error.status < 500) session.lastConfig = previousConfig;
      throw error;
    } finally {
      if (downloadReserved) downloading = false;
      if (configReserved) session.configInFlight = false;
      session.inflight--; session.lastSeen = now();
    }
  }
  const server = http.createServer((req, res) => {
    dispatch(req, res).catch(error => {
      if (!req.complete) { res.setHeader('Connection', 'close'); req.resume(); }
      json(res, error.status || 502, { error: error.status ? error.message : 'Music search is unavailable. Try again shortly.' });
    });
  });
  server.requestTimeout = 200000; server.headersTimeout = 15000; server.maxConnections = 128;
  const timer = setInterval(() => { pruneSessions().catch(() => {}); }, Math.min(60000, idleMs)); timer.unref();
  return { server, pruneSessions,
    async close() {
      closing = true; clearInterval(timer);
      await Promise.all([...sessions.keys()].map(remove));
      await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    },
  };
}

const isMain = process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const allowedOrigins = (process.env.SOULSEEK_ALLOWED_ORIGINS || DEFAULT_ORIGIN).split(',').map(v => v.trim()).filter(Boolean);
  if (process.env.PUBLIC_ORIGIN) allowedOrigins.push(new URL(process.env.PUBLIC_ORIGIN).origin);
  const service = createSoulseekServer({ allowedOrigins, trustProxy: process.env.SOULSEEK_TRUST_PROXY === '1' });
  service.server.listen(Number(process.env.PORT || 10000), process.env.HOST || '0.0.0.0', () => console.log('Soulseek music bridge listening'));
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { service.close().finally(() => process.exit(0)); });
}
