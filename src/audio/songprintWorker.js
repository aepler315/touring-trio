// The song's backdrop Songprint (songprint/backdropPrint.js) off the main
// thread: about 0.2s of FFTs per minute of audio. Pure numeric code, so the
// worker returns exactly what backdropPrint returns on the main thread.
import { backdropPrint } from './songprint/backdropPrint.js';

self.onmessage = (e) => {
  try {
    const { mono, sampleRate } = e.data || {};
    self.postMessage({ ok: true, print: backdropPrint([mono], sampleRate) });
  } catch (err) {
    self.postMessage({ ok: false, error: String(err?.message || err) });
  }
};
