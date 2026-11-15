import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { downloadWithClient } from '../tools/soulseek-bridge.mjs';
import { MAX_DOWNLOAD_BYTES } from '../tools/free-music.mjs';
const require = createRequire(import.meta.url);

test('direct size hints survive the installed slsk-client DownloadOptions adapter', async () => {
  const { SlskClient } = require('slsk-client');
  const Requesting = require(path.join(path.dirname(require.resolve('slsk-client')), 'download/requesting.js')).default;
  let observed;
  const requesting = new Requesting({ options: {}, emit() {}, session: { downloads: { start(init) {
    observed = init.expectedSize;
    fs.writeFileSync(init.path, 'flac bytes');
    const transfer = new EventEmitter();
    transfer.isSettled = true;
    transfer.then = (resolve, reject) => Promise.resolve({ path: init.path, receivedBytes: 10, size: 10 }).then(resolve, reject);
    return transfer;
  } } } });
  const client = { download: options => SlskClient.prototype.download.call({ requesting }, options) };
  const result = await downloadWithClient(client, { user: 'peer', filename: 'track.flac', size: 10 });
  assert.equal(observed, 10, 'public size must become DownloadInit.expectedSize inside the real adapter');
  assert.equal(result.buffer.toString(), 'flac bytes');
});

for (const mode of ['received', 'announced']) {
  test(`an oversized ${mode} direct transfer is cancelled before awaiting completion`, async () => {
    let cancelled = false, transfer;
    const client = { download(options) {
      transfer = new EventEmitter();
      const promise = new Promise((_resolve, reject) => {
        transfer.cancel = reason => { cancelled = true; reject(Error(reason)); };
        options.signal.addEventListener('abort', () => reject(Error('deadline')));
      });
      transfer.then = promise.then.bind(promise);
      queueMicrotask(() => {
        if (mode === 'received') transfer.emit('progress', { receivedBytes: MAX_DOWNLOAD_BYTES + 1 });
        else { transfer.size = MAX_DOWNLOAD_BYTES + 1; transfer.emit('status', 'connected'); }
      });
      return transfer;
    } };
    await assert.rejects(downloadWithClient(client, { user: 'peer', filename: 'track.flac' }, { deadlineMs: 200 }), /byte limit/);
    assert.equal(cancelled, true);
    assert.equal(transfer.listenerCount('progress'), 0);
    assert.equal(transfer.listenerCount('status'), 0);
  });
}
