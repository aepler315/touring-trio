import test from 'node:test';
import assert from 'node:assert/strict';
import { drawTouringValley, touringValleyGeometry } from '../src/world/TouringValleyBackdrop.js';
import { PEND_OREILLE_VALLEY } from '../src/world/terrain/pendOreilleValley.js';

const viewport = { width: 1408, height: 848 };
const nearSkyline = Array.from({ length: 101 }, (_, i) => Math.sin(i * .23) * 4 + 8);
const farSkyline = Array.from({ length: 101 }, (_, i) => Math.sin(i * .13) * 3 + 5);
const valley = Object.freeze({ id: 'pend-oreille-valley', nearSkyline, farSkyline,
  panStart01: .15, panEnd01: .85, routeLengthM: 27000 });

test('both measured silhouettes traverse a finite panorama with the route center retained', () => {
  const opening = touringValleyGeometry(valley, viewport, 0);
  const middle = touringValleyGeometry(valley, viewport, .5);
  const ending = touringValleyGeometry(valley, viewport, 1);
  assert.equal(opening.center, .15);
  assert.equal(middle.center, .5);
  assert.equal(ending.center, .85);
  assert.ok(opening.start >= 0 && opening.start < opening.center);
  assert.ok(ending.end <= 1 && ending.end > ending.center);
  assert.deepEqual(touringValleyGeometry(valley, viewport, -1), opening);
  assert.deepEqual(touringValleyGeometry(valley, viewport, 2), ending);
  assert.deepEqual(touringValleyGeometry(valley, viewport, .5), middle);
  assert.notDeepEqual(middle.near, ending.near);
  assert.notDeepEqual(middle.far, ending.far);
  assert.notDeepEqual(middle.near, middle.far);
  assert.equal(opening.waterY, ending.waterY);
  assert.ok(middle.near.length < 400);
  assert.ok(middle.far.every(p => p.y > 0 && p.y < middle.waterY));
});

test('the baked route stays registered at the visible cast origin inside the overscan', () => {
  const anchorX = .34 * 1280 + (viewport.width - 1280) / 2;
  for (const progress of [0, .5, 1]) {
    const { start, end, center } = touringValleyGeometry(valley, viewport, progress, anchorX);
    const position = (center - start) / (end - start) * viewport.width;
    assert.ok(Math.abs(position - anchorX) < 1e-8);
    assert.ok(start >= 0 && end <= 1);
  }
});

test('the same landform crosses the frame fastest in the foothills and slowest in the far range', () => {
  const skyline = Array.from({ length: 401 }, (_, i) => Math.max(0, 1 - Math.abs(i - 200) / 22));
  const peakValley = { ...valley, nearSkyline: skyline, farSkyline: skyline };
  const peakX = (progress, layer) => {
    const geometry = touringValleyGeometry(peakValley, viewport, progress);
    const relief = (point, i) => layer === 'foothills' ? geometry.shoreline[i].y - point.y : -point.y;
    let peakIndex = 0;
    for (const [index, point] of geometry[layer].entries()) {
      if (relief(point, index) > relief(geometry[layer][peakIndex], peakIndex)) peakIndex = index;
    }
    return geometry[layer][peakIndex].x;
  };
  const travel = layer => peakX(.47, layer) - peakX(.53, layer);
  const backgroundTravel = travel('far');
  const surveyedTravel = travel('near');
  const foothillTravel = travel('foothills');
  assert.ok(backgroundTravel > 0 && backgroundTravel < surveyedTravel * .55,
    `the far crest should drift well behind the near ridge (${backgroundTravel} vs ${surveyedTravel}px)`);
  assert.ok(foothillTravel > surveyedTravel * 1.35,
    `the foothill crest should pass the near ridge (${foothillTravel} vs ${surveyedTravel}px)`);
});

test('the stage lens narrows the panorama while keeping the closer ridge in front of the distant crest', () => {
  const { near, far, start, end, waterY } = touringValleyGeometry(PEND_OREILLE_VALLEY, viewport, .5);
  assert.ok(end - start < .28, 'the visible span should let the measured relief read at stage scale');
  assert.ok(Math.max(...near.map(p => p.y)) < waterY);
  assert.ok(Math.min(...far.map(p => p.y)) < Math.min(...near.map(p => p.y)));
});

test('the geographic walls reach into the upper quarter while the bank stays at water level', () => {
  const { near, far, shoreline, waterY } = touringValleyGeometry(PEND_OREILLE_VALLEY, viewport, .5);
  assert.equal(waterY, viewport.height * .56);
  assert.ok(shoreline.every(p => p.y >= waterY && p.y < viewport.height * .59));
  assert.ok(Math.min(...near.map(p => p.y)) < viewport.height * .25);
  assert.ok(far.filter(p => p.y < viewport.height * .33).length > far.length * .8);
});

test('pastel distance, measured outline and foothills paint in depth order with a shared reflection shore', () => {
  const calls = [];
  const ctx = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }),
    fill() { calls.push({ style: this.fillStyle, alpha: this.globalAlpha }); } },
  { get: (o, k) => k in o ? o[k] : () => {} });
  const options = { timeMs: 37500, progress: .25, night01: .1 };
  const checked = drawTouringValley(ctx, viewport, { kind: 'pend-oreille-valley', valley }, options);
  const geom = touringValleyGeometry(valley, viewport, .25);
  assert.equal(calls.length, 3);
  assert.match(calls[0].style, /^#[0-9a-f]{6}$/);
  assert.ok(typeof calls[1].style.addColorStop === 'function');
  assert.match(calls[2].style, /^#[0-9a-f]{6}$/);
  assert.ok(calls[0].alpha < calls[1].alpha, 'the distant layer blends with the sky');
  assert.equal(checked.timeMs, 37500);
  assert.equal(checked.routePositionM, 6750);
  assert.equal(checked.waterY, geom.waterY);
  assert.deepEqual(checked.shoreline, geom.shoreline);
});
