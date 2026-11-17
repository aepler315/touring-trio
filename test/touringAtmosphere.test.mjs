import test from 'node:test';
import assert from 'node:assert/strict';
import { touringNightAmount, touringScenicProfile, touringWaterPalette } from '../src/world/TouringAtmosphere.js';
import { REAL_BIOMES } from '../src/world/RealBiomes.js';
import { hexToRgb } from '../src/utils/color.js';
import { Renderer } from '../src/render/Renderer.js';
import { SpaceRidge } from '../src/world/SpaceRidge.js';

const luminance = hex => {
  const { r, g, b } = hexToRgb(hex);
  return .2126 * r + .7152 * g + .0722 * b;
};

test('every touring biome retains physical alpine sky colors without mutating its song profile', () => {
  for (const profile of REAL_BIOMES) {
    const before = JSON.stringify(profile);
    const scenic = touringScenicProfile(profile, 0);
    assert.equal(scenic.name, profile.name);
    assert.equal(scenic.particles, profile.particles);
    assert.equal(scenic.fx, profile.fx);
    assert.equal(scenic.skyStops, null);
    assert.deepEqual(scenic.sky, ['#245487', '#6094b8', '#bdccd3']);
    assert.equal(scenic.celestial.ring, false);
    assert.equal(scenic.celestial.shape, null);
    assert.equal(scenic.celestial.wireframe, false);
    assert.deepEqual(scenic.celestial.companions, []);
    assert.equal(JSON.stringify(profile), before);
  }
});

test('night and invalid input are bounded; night keeps legible blue air and water', () => {
  assert.equal(touringNightAmount(NaN), 0);
  assert.equal(touringNightAmount(-10), 0);
  assert.equal(touringNightAmount(10), .78);
  const day = touringScenicProfile(REAL_BIOMES[0], 0);
  const night = touringScenicProfile(REAL_BIOMES[0], 1);
  assert.ok(luminance(day.sky[1]) > luminance(night.sky[1]));
  assert.ok(luminance(night.sky[1]) > 70);
  for (const amount of [0, .5, 1]) {
    const water = touringWaterPalette(amount);
    const { r, g, b } = hexToRgb(water.water);
    assert.ok(b > g && g > r, 'water remains blue, not green or magenta');
    assert.ok(luminance(water.water) > luminance(water.deepWater));
  }
  touringScenicProfile(REAL_BIOMES[1], 1);
  assert.deepEqual(touringScenicProfile(REAL_BIOMES[0], 0), day, 'no frame-order state');
});

test('Touring never applies the inherited full-frame film/space wash', () => {
  Renderer.prototype._drawFilmFinish.call({}, new Proxy({}, {
    get() { assert.fail('physical Touring colors must not receive another grade'); },
  }), {}, { touringTrio: true });
});

test('the musical sky ridge respects inherited presentation opacity without changing its geometry', () => {
  const ridge = new SpaceRidge(315);
  ridge.update(20000, 1 / 60, new Array(7).fill(.45));
  const record = presentation => {
    const geometry = [], alphas = [];
    const ctx = new Proxy({ globalAlpha: .5 }, {
      get: (object, key) => key in object ? object[key] : (...args) => {
        if (['moveTo', 'lineTo', 'arc'].includes(key)) geometry.push([key, ...args]);
      },
      set: (object, key, value) => {
        if (key === 'globalAlpha') alphas.push(value);
        object[key] = value; return true;
      },
    });
    ridge.drawCrystalline(ctx, { width: 1280, height: 720 }, '#bbddff', 20, presentation);
    return { geometry, alphas };
  };
  const full = record(1), quiet = record(.1);
  assert.deepEqual(quiet.geometry, full.geometry);
  quiet.alphas.forEach((alpha, i) => assert.ok(Math.abs(alpha - full.alphas[i] * .1) < 1e-10));
});
