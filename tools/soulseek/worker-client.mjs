import { Worker } from 'node:worker_threads';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { SoulseekApiError } from './session.mjs';

export async function createSessionWorker({ maxDownloadBytes, requestTimeoutMs = 190000, bridgeUrl } = {}) {
  const tempRoot = await fs.realpath(os.tmpdir());
  const tempDir = await fs.mkdtemp(path.join(tempRoot, 'touring-soulseek-'));
  const env = { ...process.env, TMPDIR: tempDir, TEMP: tempDir, TMP: tempDir, DEBUG: '' };
  for (const key of Object.keys(env)) if (/^(?:SLSK|SLSKD|MIDIO_BRIDGE_TOKEN)/.test(key)) delete env[key];
  env.SLSK_INCOMING_PORT = '0';
  env.SOULSEEK_MAX_DOWNLOAD_BYTES = String(maxDownloadBytes || 64 * 1024 * 1024);
  const worker = new Worker(new URL('../soulseek-session-worker.mjs', import.meta.url), {
    workerData: { maxDownloadBytes, ...(bridgeUrl ? { bridgeUrl: String(bridgeUrl) } : {}) }, env, resourceLimits: { maxOldGenerationSizeMb: 96 },
  });
  const pending = new Map(); let serial = 0, closed = false, removed = false, cleanupPromise = null;
  async function cleanup() {
    if (removed) return;
    if (!cleanupPromise) cleanupPromise = (async () => {
      if (path.dirname(tempDir) === tempRoot && path.basename(tempDir).startsWith('touring-soulseek-')) await fs.rm(tempDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      removed = true;
    })().catch(error => { cleanupPromise = null; throw error; });
    return cleanupPromise;
  }
  const fail = () => {
    closed = true;
    for (const request of pending.values()) { clearTimeout(request.timer); request.reject(new SoulseekApiError(503, 'Music search session ended. Reconnect and try again.')); }
    pending.clear();
  };
  worker.on('error', fail); worker.on('exit', () => { fail(); cleanup().catch(() => {}); });
  worker.on('message', message => {
    const request = pending.get(message.id); if (!request) return;
    pending.delete(message.id); clearTimeout(request.timer);
    if (message.ok) request.resolve(message.value);
    else request.reject(new SoulseekApiError(message.error?.status || 502, message.error?.message || 'Music search unavailable. Try again.'));
  });
  return {
    get closed() { return closed; },
    call(action, payload) {
      if (closed) return Promise.reject(new SoulseekApiError(503, 'Music search session ended. Reconnect and try again.'));
      return new Promise((resolve, reject) => {
        const id = ++serial;
        const timer = setTimeout(() => {
          pending.delete(id); reject(new SoulseekApiError(504, 'Music search took too long. Reconnect and try again.'));
          closed = true; worker.terminate().finally(() => cleanup()).catch(() => {});
        }, requestTimeoutMs);
        timer.unref(); pending.set(id, { resolve, reject, timer });
        worker.postMessage({ id, action, payload });
      });
    },
    async close() {
      closed = true; fail(); await worker.terminate();
      // Only remove the private, freshly-created directory owned by this worker.
      await cleanup();
    },
  };
}
