import { parentPort, workerData, isMarkedAsUntransferable } from 'node:worker_threads';
import { createSoulseekSession } from './soulseek/session.mjs';

// Hosted workers never inherit an operator's account or auto-select a daemon.
const bridge = await import(workerData.bridgeUrl || './soulseek-bridge.mjs');
await bridge.setConfig({ mode: 'free' });
const session = createSoulseekSession(bridge, { maxDownloadBytes: workerData.maxDownloadBytes });
let queue = Promise.resolve();
parentPort.on('message', message => {
  queue = queue.then(async () => {
    try {
      const value = await session.call(message.action, message.payload);
      if (value?.buffer instanceof Uint8Array && (value.buffer.byteOffset !== 0 || value.buffer.byteLength !== value.buffer.buffer.byteLength
        || isMarkedAsUntransferable(value.buffer.buffer))) value.buffer = Uint8Array.from(value.buffer);
      const transfer = value?.buffer instanceof Uint8Array ? [value.buffer.buffer] : [];
      parentPort.postMessage({ id: message.id, ok: true, value }, transfer);
    } catch (error) {
      parentPort.postMessage({ id: message.id, ok: false, error: { status: error.status || 502, message: error.message || 'Music search unavailable. Try again.' } });
    }
  });
});
