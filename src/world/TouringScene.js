// The trio owns the physical stage; pixel ranges are a backdrop. Its water-level eye
// stays still; only horizontal song travel moves the depth layers.
import { loadTouringRange, loadTouringRangeForSeed, loadTouringRangeForPrint } from './TouringRangeBackdrop.js';
import { touringToneCast } from './TouringAtmosphere.js';
import { pendOreilleFeatures } from './terrain/pendOreilleFeatures.js';
import { isBackdropPrint } from '../audio/songprint/backdropPrint.js';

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

// A live start waits briefly for Songprint's light cast. Explicit range
// callers also use the print to choose a route from the original catalog.
export const PRINT_WAIT_MS = 2000;
export async function prepareTouringTerrain(load, enabled = touringSceneEnabled(), loadBackdrop = loadTouringRange, seed = undefined,
  print = null, { printWaitMs = PRINT_WAIT_MS, valley = false } = {}) {
  if (!enabled) return load();
  try {
    let measured = null;
    const source = valley ? import('./terrain/pendOreilleValley.js').catch(() => null) : null;
    if ((valley || loadBackdrop === loadTouringRange) && print) {
      const pending = Promise.resolve(print).catch(() => null);
      measured = Number.isFinite(printWaitMs)
        ? await Promise.race([pending, new Promise(resolve => setTimeout(() => resolve(null), printWaitMs))])
        : await pending;
    }
    if (source) {
      const data = (await source)?.PEND_OREILLE_VALLEY;
      if (!data) return null;
      const caption = Object.freeze({ rows: [{ label: 'Backdrop', name: data.caption }],
        stats: 'West-bank route and opposite-ridge skyline · creek mouths and spurs enlarged for traversal',
        credit: 'Terrain and hydrography: USGS 3DEP, NHD and NHDPlus HR' });
      const measuredPrint = isBackdropPrint(measured) ? measured : null;
      const valleyWithFeatures = Object.freeze({ ...data, features: pendOreilleFeatures });
      return { touringBackdrop: Object.freeze({ id: data.id, kind: 'pend-oreille-valley', valley: valleyWithFeatures,
        caption, print: measuredPrint, tone: touringToneCast(measuredPrint) }), allLoaded: true };
    }
    let touringBackdrop = null;
    if (measured) touringBackdrop = await loadTouringRangeForPrint(measured);
    if (!touringBackdrop) {
      const loader = loadBackdrop === loadTouringRange && Number.isFinite(seed) ? loadTouringRangeForSeed : loadBackdrop;
      touringBackdrop = await loader(seed);
    }
    return touringBackdrop ? { touringBackdrop, allLoaded: true } : null;
  } catch { return null; }
}
