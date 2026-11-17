import test from 'node:test';
import assert from 'node:assert/strict';
import { SETTINGS, resolveSettings, settingDefinition, disabledReason } from '../src/config/settingsRegistry.js';
import { configureSettings } from '../src/config/appSettings.js';
import { touringSceneEnabled, touringCameraAt, touringRangeMode, prepareTouringTerrain } from '../src/world/TouringScene.js';

test('Touring Trio is always on: no setting, URL flag or saved value turns it off', () => {
  assert.equal(SETTINGS.some(def => def.id === 'touringScene'), false, 'no user-facing toggle exists');
  assert.equal(touringSceneEnabled(), true);
  const storage = new Map([['touringScene', 'false']]);
  const fakeStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) };
  for (const search of ['?touringScene=0', '?touringScene=false', '']) {
    const { retired } = resolveSettings({ search, storage: fakeStorage });
    if (search) assert.ok(retired.some(r => r.param === 'touringScene'), `${search} is reported as retired, not honoured`);
    configureSettings({ search });
    assert.equal(touringSceneEnabled(), true, `${search || 'saved false'} cannot remove the trio`);
  }
  configureSettings();
});

test('touring preparation loads a skyline without preparing the geographic terrain scene', async () => {
  let calls = 0;
  const loader = async () => { calls++; return { geographic: true }; };
  const backdrop = { id: 'tetons' };
  assert.deepEqual(await prepareTouringTerrain(loader, true, async () => backdrop), { touringBackdrop: backdrop, allLoaded: true });
  assert.equal(await prepareTouringTerrain(loader, true, async () => { throw Error('denied'); }), null);
  assert.equal(calls, 0);
  assert.deepEqual(await prepareTouringTerrain(loader, false), { geographic: true });
  assert.equal(calls, 1);
  const requested = { mode: 'v2', tour: 'tetons', shots: true, forcedViewId: 'teton-range-tour' };
  assert.deepEqual(touringRangeMode(requested, true), { ...requested, mode: 'legacy', tour: null, shots: false, forcedViewId: null });
  assert.equal(touringRangeMode(requested, false), requested);
});

test('water-level camera is fixed while horizontal travel follows heard time', () => {
  const a = touringCameraAt(0), b = touringCameraAt(64000);
  assert.equal(a.worldX, 0);
  assert.equal(b.worldX, 14080);
  assert.equal(a.waterlineY, b.waterlineY);
  assert.equal(a.eyeHeight, 0);
  assert.equal(a.groundY, 720 * .84);
  for (const key of ['shakeX', 'shakeY', 'roll']) assert.equal(b[key], 0);
  assert.equal(b.zoom, 1);
  assert.deepEqual(touringCameraAt(64000), b, 'seeking directly reconstructs the same pose');
  touringCameraAt(180000);
  assert.deepEqual(touringCameraAt(64000), b, 'frame order cannot change the waterline');
  assert.equal(touringCameraAt(-100).worldX, 0);
  assert.equal(touringCameraAt(NaN).worldX, 0);
});

test('waterline and stage support scale together for export and resizing', () => {
  const small = touringCameraAt(8000, { width: 640, height: 360 });
  const large = touringCameraAt(8000, { width: 1280, height: 720 });
  assert.equal(large.waterlineY, small.waterlineY * 2);
  assert.equal(large.groundY, small.groundY * 2);
  assert.equal(large.originX, small.originX * 2);
  assert.equal(large.worldX, small.worldX);
});

test('camera and terrain controls explain when the touring stage owns the picture', () => {
  const { entries } = resolveSettings();
  const values = Object.fromEntries(Object.entries(entries).map(([key, entry]) => [key, entry.value]));
  for (const id of ['rangeTour', 'rangeRenderer', 'buildPixelDetail']) {
    assert.match(disabledReason(settingDefinition(id), values) || '', /Touring Trio/);
  }
  assert.equal(disabledReason(settingDefinition('pixelGrid'), values), null);
});


test('song preparation chooses once from the track identity and retains the selected backdrop', async () => {
  const requested = [];
  const chosen = { id: 'north-cascades', route: { fromFrac: .1, toFrac: .9 } };
  const loader = async seed => { requested.push(seed); return chosen; };
  const prepared = await prepareTouringTerrain(() => assert.fail('no DEM scene'), true, loader, 73821);
  assert.deepEqual(requested, [73821]);
  assert.equal(prepared.touringBackdrop, chosen);
  assert.equal(prepared.allLoaded, true);
  // Replay/export consume the retained object, not another range selection.
  const timeline = { terrain: prepared };
  assert.equal(timeline.terrain.touringBackdrop, chosen);
});
