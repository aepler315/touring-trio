// Measure a decoded song's backdrop Songprint without holding the main thread.
//
// The mix to mono stays here (one pass, and it halves what is copied to the
// worker); the resample and FFTs run in songprintWorker.js. The mono mix is
// Songprint's own: (left + right) / 2, so the result is identical to
// backdropPrint(channels, rate). Where a module worker cannot start, the
// print is measured on this thread instead. Every failure resolves to null:
// the backdrop then falls back to the seeded pick, and a song always plays.
import { backdropPrint, isBackdropPrint } from './songprint/backdropPrint.js';

export const SONGPRINT_DEADLINE_MS = 60000;

export function monoMix(buffer) {
  const n = buffer?.length | 0, channels = buffer?.numberOfChannels | 0;
  if (!n || !channels) return null;
  const a = buffer.getChannelData(0);
  if (channels === 1) return Float32Array.from(a);
  const b = buffer.getChannelData(1), mono = new Float32Array(n);
  for (let i = 0; i < n; i++) mono[i] = 0.5 * (a[i] + b[i]);
  return mono;
}

function startWorker() {
  if (typeof Worker !== 'function' || typeof URL !== 'function') return null;
  try {
    return new Worker(new URL('./songprintWorker.js', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
}

/** Resolves with the song's backdrop print, or null. Never rejects. */
export function songprintOffThread(buffer, { signal = null, deadlineMs = SONGPRINT_DEADLINE_MS } = {}) {
  return new Promise((resolve) => {
    let worker = null, settled = false, timeout = null;
    const finish = (print) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal?.removeEventListener('abort', onAbort);
      if (worker) { worker.onmessage = worker.onerror = worker.onmessageerror = null; worker.terminate(); }
      resolve(isBackdropPrint(print) ? print : null);
    };
    const onAbort = () => finish(null);
    if (signal?.aborted) { finish(null); return; }
    signal?.addEventListener('abort', onAbort, { once: true });
    timeout = setTimeout(() => finish(null), Number.isFinite(deadlineMs) && deadlineMs > 0 ? deadlineMs : SONGPRINT_DEADLINE_MS);
    try {
      const mono = monoMix(buffer), sampleRate = buffer?.sampleRate;
      if (!mono) { finish(null); return; }
      worker = startWorker();
      if (!worker) {
        // A turn later, so the caller's own work goes first.
        setTimeout(() => { if (!settled) { try { finish(backdropPrint([mono], sampleRate)); } catch { finish(null); } } }, 0);
        return;
      }
      worker.onmessage = (e) => finish(e.data?.ok ? e.data.print : null);
      worker.onerror = (e) => { e?.preventDefault?.(); finish(null); };
      worker.onmessageerror = () => finish(null);
      worker.postMessage({ mono, sampleRate }, [mono.buffer]);
    } catch {
      finish(null);
    }
  });
}

/** Put the song's backdrop Songprint on its data: the cached one when the
 *  bundle carried it, else the measured one when it lands. `songprintReady`
 *  is what terrain preparation waits on. */
export function attachSongprint(data, measuring) {
  if (!data) return;
  if (isBackdropPrint(data.songprint)) {
    data.songprintReady = Promise.resolve(data.songprint);
    return;
  }
  data.songprint = null;
  data.songprintReady = Promise.resolve(measuring).catch(() => null).then((print) => {
    if (!isBackdropPrint(data.songprint) && isBackdropPrint(print)) data.songprint = print;
    return data.songprint;
  });
}

/** The print itself when known, else the promise of it, else null. */
export function songprintOf(data) {
  return isBackdropPrint(data?.songprint) ? data.songprint : (data?.songprintReady ?? null);
}
