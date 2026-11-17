import test from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { TOURING_RANGES, selectTouringRange, touringRangeRoute } from '../src/world/TouringRangeCatalog.js';
import { createTouringRange, loadTouringRangeForSeed, rangePanAt, rangeGeometry } from '../src/world/TouringRangeBackdrop.js';

function seedFor(id) {
  for (let seed = 0; seed < 1000; seed++) if (selectTouringRange(seed).id === id) return seed;
  assert.fail(`no deterministic seed selects ${id}`);
}

test('the curated pool pins six different small baked skylines and their actual identities', async () => {
  assert.equal(TOURING_RANGES.length, 6); assert.ok(Object.isFrozen(TOURING_RANGES));
  const hashes = new Set(), pins = new Set();
  for (const descriptor of TOURING_RANGES) {
    assert.ok(Object.isFrozen(descriptor));
    const raw = (await descriptor.load()).default;
    const range = createTouringRange(raw, descriptor);
    assert.equal(raw.meta.sourceChecksum, descriptor.sourceChecksum);
    assert.equal(raw.meta.source, descriptor.source);
    assert.equal(range.units.length, descriptor.stations);
    assert.equal(range.id, descriptor.id); assert.equal(range.name, descriptor.name); assert.equal(range.region, descriptor.region);
    assert.equal(range.caption.rows[0].name, descriptor.name);
    assert.equal(statSync(new URL(`../src/world/terrain/ranges/${descriptor.id}.js`, import.meta.url)).size, descriptor.moduleBytes);
    assert.ok(descriptor.moduleBytes < 75000);
    assert.ok(range.units.byteLength < 9000);
    assert.equal(range.spacingM, 30);
    hashes.add(createHash('sha256').update(new Uint8Array(range.units.buffer)).digest('hex'));
    pins.add(range.sourceChecksum);
  }
  assert.equal(hashes.size, 6, 'the named ranges must not reuse one normalized shape');
  assert.equal(pins.size, 6);
});

test('song identity selects a stable range while a varied song corpus reaches the whole pool', () => {
  const chosen = new Set();
  for (let seed = 0; seed < 96; seed++) {
    const first = selectTouringRange(seed);
    selectTouringRange(123456789);
    assert.equal(selectTouringRange(seed), first);
    chosen.add(first.id);
  }
  assert.equal(chosen.size, 6);
  assert.equal(selectTouringRange(-1), selectTouringRange(0xffffffff));
});

test('seeded finite routes vary framing, always pan forward, never loop or change source samples', async () => {
  const directions = new Set(), routes = new Set();
  for (let seed = 0; seed < 24; seed++) {
    const descriptor = selectTouringRange(seed);
    const raw = (await descriptor.load()).default;
    const base = createTouringRange(raw, descriptor), route = touringRangeRoute(seed);
    assert.ok(Object.isFrozen(route));
    assert.ok(route.spanFrac >= .32 && route.spanFrac <= .4);
    const ends = [route.fromFrac, route.toFrac].sort((a, b) => a - b);
    assert.ok(ends[0] >= 0 && ends[0] <= .15); assert.ok(ends[1] >= .85 && ends[1] <= 1);
    const range = Object.freeze({ ...base, route });
    const start = rangePanAt(range, 0, 100000), mid = rangePanAt(range, 50000, 100000), end = rangePanAt(range, 100000, 100000);
    assert.equal(start.span, mid.span); assert.equal(mid.span, end.span);
    assert.ok(Math.abs(mid.start - (start.start + end.start) / 2) < 1e-9);
    for (const pan of [start, mid, end]) {
      assert.ok(pan.start >= 0); assert.ok(pan.end <= range.units.length - 1 + 1e-9);
    }
    assert.deepEqual(rangePanAt(range, -1, 100000), start);
    assert.deepEqual(rangePanAt(range, 1000000, 100000), end);
    const samples = [...range.units];
    assert.ok(rangeGeometry(range, 90000, 100000, { width: 1280, height: 720 }).reliefPx
      > rangeGeometry(range, 0, 100000, { width: 1280, height: 720 }).reliefPx * 1.9);
    assert.deepEqual([...range.units], samples, 'amplified projection never rewrites source relief');
    assert.deepEqual(touringRangeRoute(seed), route);
    directions.add(route.direction); routes.add(JSON.stringify(route));
  }
  assert.deepEqual(directions, new Set(['forward']), 'the far range always drifts with the walk');
  assert.equal(routes.size, 24);
});

test('every seeded route moves the far range left as heard time advances', () => {
  const range = { units: new Float32Array(1500) };
  for (let seed = 0; seed < 512; seed++) {
    const route = touringRangeRoute(seed);
    assert.ok(route.toFrac > route.fromFrac, `seed ${seed}: route runs forward`);
    const routed = { ...range, route };
    let last = -Infinity;
    for (let t = 0; t <= 100000; t += 5000) {
      const { start } = rangePanAt(routed, t, 100000);
      assert.ok(start > last, `seed ${seed}: source window advances at ${t}ms`);
      last = start;
    }
  }
});

test('the selected loader touches only its chosen profile and rejects denied or mismatched provenance', async () => {
  const seed = 42, chosen = selectTouringRange(seed), calls = [];
  const module = await chosen.load();
  const range = await loadTouringRangeForSeed(seed, async descriptor => { calls.push(descriptor.id); return module; });
  assert.deepEqual(calls, [chosen.id]); assert.equal(range.id, chosen.id);
  assert.deepEqual(range.route, touringRangeRoute(seed));
  assert.equal(await loadTouringRangeForSeed(seed, async () => { throw Error('denied'); }), null);
  for (const meta of [{ ...module.default.meta, sourceChecksum: 'a'.repeat(64) }, { ...module.default.meta, source: 'unexpected grid' }]) {
    assert.equal(await loadTouringRangeForSeed(seed, async () => ({ default: { ...module.default, meta } })), null);
  }
});

test('only the last two decoded profiles are cached and seeds share those profile buffers', async () => {
  const [a, b, c] = TOURING_RANGES.map(d => seedFor(d.id));
  const first = await loadTouringRangeForSeed(a), second = await loadTouringRangeForSeed(b);
  const firstAgain = await loadTouringRangeForSeed(a);
  assert.equal(firstAgain.units, first.units);
  await loadTouringRangeForSeed(c);
  const secondAgain = await loadTouringRangeForSeed(b);
  assert.notEqual(secondAgain.units, second.units, 'the unused third decoded profile must not remain cached');
  assert.deepEqual(secondAgain.units, second.units, 'eviction cannot alter the geographic data');
});
