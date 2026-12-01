import assert from 'node:assert/strict';
import test from 'node:test';

import { PEND_OREILLE_VALLEY as valley } from '../src/world/terrain/pendOreilleValley.js';

test('the Pend Oreille panorama retains two independently sampled horizons and end context', () => {
  assert.match(valley.sourceChecksum, /^[a-f0-9]{64}$/);
  assert.ok(valley.nearSkyline.length >= 801);
  assert.equal(valley.farSkyline.length, valley.nearSkyline.length);
  assert.ok(valley.panStart01 > 0 && valley.panEnd01 < 1);
  assert.ok(valley.panStart01 < valley.panEnd01);
  for (const skyline of [valley.nearSkyline, valley.farSkyline]) {
    assert.ok(skyline.every(Number.isFinite));
    assert.ok(Math.max(...skyline) - Math.min(...skyline) > 1);
  }
  assert.ok(valley.nearSkyline.some((angle, index) => angle > valley.farSkyline[index] + 0.5));
});

test('creek mouths stay in mapped west-bank order and preserve their relative widths', () => {
  assert.ok(valley.routeLengthM > 45_000 && valley.routeLengthM < 75_000);
  assert.deepEqual(valley.creeks.map(({ name }) => name), [
    'Calispell Creek', 'Tacoma Creek', 'Ruby Creek', 'Big Muddy Creek', 'Cedar Creek',
  ]);
  for (const [index, creek] of valley.creeks.entries()) {
    assert.ok(creek.position > (valley.creeks[index - 1]?.position ?? 0) && creek.position < 1);
    assert.ok(creek.widthM < (valley.creeks[index - 1]?.widthM ?? Infinity));
  }
  assert.ok(valley.creeks[0].widthM / valley.creeks.at(-1).widthM > 2);
  assert.ok(valley.spurs.length >= 3);
  for (const spur of valley.spurs) {
    assert.ok(spur.position > 0 && spur.position < 1);
    assert.ok(spur.widthM > 100 && spur.reliefM > 50);
  }
});
