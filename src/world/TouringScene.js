// The trio owns the physical stage; pixel ranges are a backdrop. Its water-level eye
// stays still; only horizontal song travel moves the depth layers.
import { loadTouringRange, loadTouringRangeForSeed, loadTouringRangeForPrint } from './TouringRangeBackdrop.js';

// Always on: no setting, URL flag or saved preference can remove the trio.
export function touringSceneEnabled() { return true; }

export function touringCameraAt(heardMs, { width = 1280, height = 720, speed = 220 } = {}) {
  const time = Number.isFinite(heardMs) ? Math.max(0, heardMs) : 0;
  return { worldX: time * speed / 1000, originX: width * .34,
    waterlineY: height * .56, groundY: height * .84,
    eyeHeight: 0, zoom: 1, shakeX: 0, shakeY: 0, roll: 0 };
}

export function touringRangeMode(requested, enabled = touringSceneEnabled()) {
  return enabled ? { ...requested, mode: 'legacy', tour: null, shots: false, forcedViewId: null } : requested;
}

// `print` is the song's backdrop Songprint (or a promise of it). When there is
// one, it picks the range, route and light; the seeded pick is the fallback for
// audio Songprint cannot measure (silence) or a failed measurement. A live
// start waits for a still-measuring print only PRINT_WAIT_MS (measuring takes
// about 0.2s per minute of audio and starts with the analysis, so it is
// normally done long before); an export waits for it.
export const PRINT_WAIT_MS = 2000;
export async function prepareTouringTerrain(load, enabled = touringSceneEnabled(), loadBackdrop = loadTouringRange, seed = undefined,
  print = null, { printWaitMs = PRINT_WAIT_MS } = {}) {
  if (!enabled) return load();
  try {
    let touringBackdrop = null;
    if (loadBackdrop === loadTouringRange && print) {
      const pending = Promise.resolve(print).catch(() => null);
      const measured = Number.isFinite(printWaitMs)
        ? await Promise.race([pending, new Promise(resolve => setTimeout(() => resolve(null), printWaitMs))])
        : await pending;
      if (measured) touringBackdrop = await loadTouringRangeForPrint(measured);
    }
    if (!touringBackdrop) {
      const loader = loadBackdrop === loadTouringRange && Number.isFinite(seed) ? loadTouringRangeForSeed : loadBackdrop;
      touringBackdrop = await loader(seed);
    }
    return touringBackdrop ? { touringBackdrop, allLoaded: true } : null;
  } catch { return null; }
}
