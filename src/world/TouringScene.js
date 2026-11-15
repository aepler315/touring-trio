// The trio owns the physical stage; pixel ranges are a backdrop. Its water-level eye
// stays still; only horizontal song travel moves the depth layers.
import { appSettings } from '../config/appSettings.js';
import { loadTouringRange, loadTouringRangeForSeed } from './TouringRangeBackdrop.js';

export function touringSceneEnabled() { return appSettings().initial.touringScene !== false; }

export function touringCameraAt(heardMs, { width = 1280, height = 720, speed = 220 } = {}) {
  const time = Number.isFinite(heardMs) ? Math.max(0, heardMs) : 0;
  return { worldX: time * speed / 1000, originX: width * .34,
    waterlineY: height * .56, groundY: height * .84,
    eyeHeight: 0, zoom: 1, shakeX: 0, shakeY: 0, roll: 0 };
}

export function touringRangeMode(requested, enabled = touringSceneEnabled()) {
  return enabled ? { ...requested, mode: 'legacy', tour: null, shots: false, forcedViewId: null } : requested;
}

export async function prepareTouringTerrain(load, enabled = touringSceneEnabled(), loadBackdrop = loadTouringRange, seed = undefined) {
  if (!enabled) return load();
  try {
    const loader = loadBackdrop === loadTouringRange && Number.isFinite(seed) ? loadTouringRangeForSeed : loadBackdrop;
    const touringBackdrop = await loader(seed);
    return touringBackdrop ? { touringBackdrop, allLoaded: true } : null;
  } catch { return null; }
}
