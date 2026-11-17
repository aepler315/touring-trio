import test from 'node:test';
import assert from 'node:assert/strict';
import { snowfallFlakes, drawTouringSnowfall, SNOW_LAYERS } from '../src/render/TouringSnowfall.js';
import { drawTouringForeground } from '../src/render/TouringForeground.js';

const stage = { width: 1280, height: 720 };
const opts = { timeMs: 64000, worldX: 14080, seed: 315 };

test('snowfall is a pure function of heard time, seed and travel', () => {
  const a = snowfallFlakes(stage, 'far', opts);
  snowfallFlakes(stage, 'far', { ...opts, timeMs: 200000 });
  snowfallFlakes(stage, 'far', { ...opts, seed: 99 });
  assert.deepEqual(snowfallFlakes(stage, 'far', opts), a, 'seek order cannot change a frame');
  assert.notDeepEqual(snowfallFlakes(stage, 'far', { ...opts, seed: 99 }).map(f => f.x), a.map(f => f.x));
});

test('flakes fall and drift over time and stay within the padded stage', () => {
  for (const layer of Object.keys(SNOW_LAYERS)) {
    const a = snowfallFlakes(stage, layer, opts), b = snowfallFlakes(stage, layer, { ...opts, timeMs: opts.timeMs + 250 });
    assert.equal(a.length, SNOW_LAYERS[layer].count);
    const moved = a.filter((f, i) => Math.abs(f.y - b[i].y) > .5 || Math.abs(f.x - b[i].x) > .5).length;
    assert.ok(moved > a.length * .9, `${layer}: nearly every flake moves in 250ms`);
    for (const f of a) {
      assert.ok(Number.isFinite(f.x) && Number.isFinite(f.y) && f.s > 0);
      assert.ok(f.x > -20 && f.x < stage.width + 20 && f.y > -20 && f.y < stage.height + 20);
    }
  }
  const down = snowfallFlakes(stage, 'near', opts).filter((f, i) => {
    const later = snowfallFlakes(stage, 'near', { ...opts, timeMs: opts.timeMs + 100 })[i];
    return later.y > f.y && later.y - f.y < 40;
  }).length;
  assert.ok(down > SNOW_LAYERS.near.count * .8, 'snow falls downward');
});

test('near flakes are larger than far flakes and scale with output size', () => {
  const far = snowfallFlakes(stage, 'far', opts), near = snowfallFlakes(stage, 'near', opts);
  const mean = fs => fs.reduce((n, f) => n + f.s, 0) / fs.length;
  assert.ok(mean(near) > mean(far) * 1.6);
  const big = snowfallFlakes({ width: 2560, height: 1440 }, 'far', { ...opts, worldX: opts.worldX * 2 });
  big.forEach((f, i) => assert.ok(Math.abs(f.s - far[i].s * 2) < 1e-9));
});

test('quality and particle budget shed flakes; invalid input draws nothing', () => {
  assert.equal(snowfallFlakes(stage, 'far', { ...opts, quality: 4 }).length, SNOW_LAYERS.far.count / 2);
  assert.equal(snowfallFlakes(stage, 'far', { ...opts, particleMul: 0 }).length, 0);
  assert.deepEqual(snowfallFlakes({ width: 0, height: 0 }, 'far', opts), []);
  assert.deepEqual(snowfallFlakes(stage, 'nope', opts), []);
  assert.ok(snowfallFlakes(stage, 'far', { ...opts, timeMs: NaN, worldX: Infinity }).every(f => Number.isFinite(f.x)));
});

test('each layer is one fill with no bitmap work, and restores context state', () => {
  const calls = [];
  const ctx = new Proxy({ globalAlpha: .9, globalCompositeOperation: 'screen' },
    { get: (o, k) => k in o ? o[k] : (...args) => calls.push([k, ...args]) });
  const drawn = drawTouringSnowfall(ctx, stage, 'far', { ...opts, night01: 1 });
  assert.equal(drawn.flakes, SNOW_LAYERS.far.count);
  assert.equal(calls.filter(c => c[0] === 'fill').length, 1);
  assert.equal(calls.filter(c => c[0] === 'rect').length, SNOW_LAYERS.far.count);
  assert.ok(!calls.some(c => ['drawImage', 'getImageData', 'putImageData', 'createImageData'].includes(c[0])));
  assert.deepEqual(calls.filter(c => c[0] === 'save' || c[0] === 'restore').map(c => c[0]), ['save', 'restore']);
});

test('the foreground paints far snow before the cast and near snow after it', () => {
  const order = [];
  let fills = 0;
  const ctx = new Proxy({ globalAlpha: 1, createLinearGradient: () => ({ addColorStop() {} }),
    fill() { fills++; }, rect() {}, getImageData() { throw Error('no readback'); } },
  { get: (o, k) => k in o ? o[k] : () => {} });
  const trio = { worldX: 1000, originX: 400, groundAt: () => 600, ground: null };
  const sim = { touringTrio: true, trio, stageW: 1280, stageH: 720, stageAnchor: { groundY: 600 },
    heardTimeMs: 64000, songSeed: 315, biomes: null, perf: { level: 0 } };
  const cast = { draw() { order.push(['cast', fills]); } };
  assert.equal(drawTouringForeground(ctx, { x: 0, y: 0, width: 1280, height: 720 }, sim, cast), true);
  const beforeCast = order[0][1];
  assert.ok(beforeCast >= 2, 'far snow (and the stage) fill before the cast');
  assert.equal(fills, beforeCast + 1, 'exactly one near-snow fill after the cast');
});
