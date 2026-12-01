import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TouringValleyRoute } from '../src/world/TouringValleyRoute.js';
import { TouringGroundField } from '../src/world/TouringGroundField.js';
import { prepareTouringTerrain } from '../src/world/TouringScene.js';
import { PEND_OREILLE_VALLEY } from '../src/world/terrain/pendOreilleValley.js';
import { Conductor } from '../src/core/Conductor.js';
import { ParamBus } from '../src/core/ParamBus.js';
import { Simulation } from '../src/sim/Simulation.js';

const valley = {
  routeLengthM: 18_000,
  creeks: [
    { name: 'Upper Creek', position: .19, widthM: 12 },
    { name: 'Wide Creek', position: .54, widthM: 22 },
    { name: 'Lower Creek', position: .82, widthM: 13 },
  ],
  spurs: [{ position: .34, widthM: 620, reliefM: 160 }],
};

test('landmark centers match the fitted creek mouths and the named spur crest', () => {
  const route = new TouringValleyRoute({ ...valley, features: {
    spurs: [{ position: .34, name: 'Upper Spur', neighbor: 'Main Ridge' }],
  } }, 40_000, 1280, 604.8);
  assert.deepEqual(route.landmarks, [
    { kind: 'creek', name: 'Upper Creek', center: route.creeks[0].center },
    { kind: 'ridge', name: 'Upper Spur', neighbor: 'Main Ridge', center: route.ridges[0].center },
    { kind: 'creek', name: 'Wide Creek', center: route.creeks[1].center },
    { kind: 'creek', name: 'Lower Creek', center: route.creeks[2].center },
  ]);
});

test('fields avoid the physical climbs and mapped narrows retain their whole stretch', () => {
  const route = new TouringValleyRoute({ ...valley, features: {
    fields: [{ start: .04, end: .43 }], narrows: [{ start: .33, end: .69 }],
  } }, 40_000, 1280, 604.8);
  const { fields, narrows } = route.features(0, route.length);
  assert.ok(fields.length > 1, 'the mouth and spur split the field frontage');
  for (const field of fields) {
    assert.ok(route.progressAt(field.start) >= .04 - 1e-9 && route.progressAt(field.end) <= .43 + 1e-9);
    assert.ok([...route.creeks, ...route.ridges].every(feature => field.end < feature.start || field.start > feature.end));
  }
  assert.equal(narrows.length, 1);
  assert.ok(Math.abs(route.progressAt(narrows[0].start) - .33) < 1e-9);
  assert.ok(Math.abs(route.progressAt(narrows[0].end) - .69) < 1e-9);
  assert.deepEqual(route.features(0, 20).fields, []);
  assert.deepEqual(route.features(0, 20).narrows, []);
  const plain = new TouringValleyRoute(valley, 40_000, 1280, 604.8);
  assert.deepEqual(route.supportPoints(0, route.length), plain.supportPoints(0, plain.length));
});

test('a finite heard-time route keeps the measured skyline registered to each fitted shoreline mouth', () => {
  const route = new TouringValleyRoute(valley, 40_000, 1280, 604.8);
  assert.equal(route.travelAt(-100), 0);
  assert.equal(route.travelAt(20_000), route.length / 2);
  assert.equal(route.travelAt(60_000), route.length);
  assert.deepEqual(route.creeks.map(c => c.kind), ['raft', 'houseboat', 'raft']);
  assert.ok(route.creeks[1].width > route.creeks[2].width);
  assert.equal(route.creeks[0].width / route.creeks[1].width, valley.creeks[0].widthM / valley.creeks[1].widthM);
  for (const [i, c] of route.creeks.entries()) {
    assert.ok(Math.abs(route.progressAt(c.center) - valley.creeks[i].position) < 1e-9);
    const evenlySpaced = (i + 1) / (route.creeks.length + 1);
    assert.ok(Math.abs(c.center / route.length - evenlySpaced) < Math.abs(valley.creeks[i].position - evenlySpaced));
  }
});

test('the Pend Oreille crossings are five times wider around their registered centers', () => {
  for (const stageWidth of [1280, 854]) {
    const route = new TouringValleyRoute(PEND_OREILLE_VALLEY, 40_000, stageWidth, 604.8);
    for (const [i, creek] of route.creeks.entries()) {
      const surveyed = PEND_OREILLE_VALLEY.creeks[i];
      const previousWidth = surveyed.widthM * 20 * (stageWidth / 1280);
      assert.ok(Math.abs(creek.end - creek.start - previousWidth * 5) < 1e-8, creek.name);
      assert.ok(Math.abs((creek.start + creek.end) / 2 - creek.center) < 1e-8, creek.name);
      assert.ok(Math.abs(route.progressAt(creek.center) - surveyed.position) < 1e-9, creek.name);
      if (i > 0) assert.ok(creek.approach > route.creeks[i - 1].departure);
    }
    assert.equal(route.ridges.length, PEND_OREILLE_VALLEY.spurs.length);
  }
});

test('the climb and its boulder are on the same exact polyline as physical contact', () => {
  const route = new TouringValleyRoute(valley, 40_000, 1280, 604.8);
  const ground = new TouringGroundField(604.8, { valleyRoute: route });
  const [ridge] = ground.valleyFeatures(0, route.length).ridges;
  assert.ok(ridge.obstacles.length > 0);
  assert.ok(ground.heightAt(ridge.center) < ground.baseGroundY - 40);
  const obstacle = ridge.obstacles[0];
  const segment = ground.supportPoints(ridge.start, ridge.end);
  assert.ok(segment.some(p => p.x === obstacle.x && p.y === ground.heightAt(obstacle.x)));
  assert.ok(segment.every(p => p.y === ground.heightAt(p.x)));
});

test('the Ruby Creek spur keeps its broad dry shoulder outside the crossing', () => {
  const route = new TouringValleyRoute(PEND_OREILLE_VALLEY, 40_000, 1280, 604.8);
  const rubyIndex = route.creeks.findIndex(creek => creek.name === 'Ruby Creek');
  const ruby = route.creeks[rubyIndex];
  const next = route.creeks[rubyIndex + 1];
  const sourceStation = PEND_OREILLE_VALLEY.creeks[rubyIndex].position;
  const surveyed = PEND_OREILLE_VALLEY.spurs.find(spur => spur.position > sourceStation);
  const ridge = route.ridges.find(spur => spur.center > ruby.end);

  assert.ok(ridge.start > ruby.end && ridge.end < next.start, 'both creek gaps stay open');
  assert.ok(Math.abs(route.progressAt(ridge.center) - surveyed.position) < 1e-9);
  assert.equal(ridge.height, surveyed.reliefM * .63);
  assert.ok(ridge.center - ridge.start < 150, 'the water-facing shoulder fits the dry bank');
  assert.equal(ridge.end - ridge.center, 520, 'the other shoulder retains its full width');
  const [near, far] = ridge.obstacles;
  assert.ok(near.x - near.width / 2 > ridge.start && near.x + near.width / 2 < ridge.center);
  assert.ok(far.x - far.width / 2 > ridge.center && far.x + far.width / 2 < ridge.end);
  assert.deepEqual(route.supportPoints(ridge.start, ridge.end).find(({ x }) => x === ridge.center),
    { x: ridge.center, y: route.baseGroundY - ridge.height });
});

test('both riders jump onto the same deck and disembark onto dry land', () => {
  const route = new TouringValleyRoute(valley, 40_000, 1280, 604.8);
  const originX = 435.2;
  for (const creek of route.creeks) {
    const sample = x => route.crossingAt(x, 2000, originX);
    assert.ok(route.dryBankX(creek.approach - 5, creek.end + 5) < creek.start);
    assert.ok(route.dryBankX(creek.departure + 5, creek.start - 5) > creek.end);
    const forming = sample(creek.approach + 4);
    assert.ok(route.riderAt(forming, -1, 1180, 0).x + forming.worldX - originX < creek.start);
    const aboard = sample(creek.center);
    assert.equal(aboard.kind, creek.kind);
    assert.equal(aboard.progress, .5);
    const midio = route.riderAt(aboard, 1, 700, 28);
    const broshi = route.riderAt(aboard, -1, 570, 9);
    assert.ok(broshi.x < aboard.x && aboard.x < midio.x);
    assert.equal(midio.y, aboard.deckY);
    assert.equal(broshi.y, aboard.deckY);
    assert.equal(midio.lift + broshi.lift, 0);
    const boarding = sample(creek.start - 64);
    assert.ok(route.riderAt(boarding, 1, 700, 0).lift > 20);
    const leaving = sample(creek.end + 112);
    const landed = route.riderAt(leaving, -1, 570, 0);
    assert.ok(landed.x + leaving.worldX - originX > creek.end);
    assert.equal(landed.lift, 0);
    assert.ok(Number.isFinite(landed.y));
  }
});

test('the offline scene carries both performers through a houseboat crossing across cold seeks', async () => {
  const terrain = await prepareTouringTerrain(() => assert.fail('the valley is bundled'),
    true, undefined, 1, null, { valley: true });
  assert.match(terrain.touringBackdrop.caption.rows[0].name, /Pend Oreille/);
  const route = new TouringValleyRoute(terrain.touringBackdrop.valley, 40_000, 1280, 604.8);
  assert.equal(route.landmarks.length, route.creeks.length + route.ridges.length);
  assert.ok(route.landmarks.filter(mark => mark.kind === 'ridge').every(mark => mark.name && mark.neighbor));
  assert.ok(route.fields.length > 0);
  assert.equal(route.narrows.length, 4);
  for (const mouth of route.creeks) {
    for (let travel = mouth.approach; travel <= mouth.departure; travel += 2) {
      const crossing = route.crossingAt(travel, travel / route.length * route.durationMs, 435.2);
      for (const seat of [1, -1]) {
        const rider = route.riderAt(crossing, seat, 600, 0);
        const footX = travel + rider.x - crossing.originX;
        if (footX < mouth.start || footX > mouth.end) {
          assert.ok(rider.y - rider.lift <= route.heightAt(footX) + 1e-9, `${mouth.name} seat ${seat} meets the bank`);
        }
      }
    }
  }
  const conductor = new Conductor();
  conductor.load({ timeline: [], durationMs: 40_000, bpm: 120 });
  const sim = new Simulation(conductor, new ParamBus(), { touringBackdrop: terrain.touringBackdrop });
  try {
    assert.equal(sim.biomes.touringRoute, sim.groundField.valleyRoute);
    const creek = sim.touringRoute.creeks[0];
    assert.equal(creek.kind, 'houseboat');
    const mid = creek.center / sim.touringRoute.length * conductor.durationMs;
    sim.startAt(mid);
    const readPose = () => [sim.trio.midio.screenX, sim.trio.midio.groundY, sim.trio.midio.y,
      sim.trio.broshi.renderX, sim.trio.broshi.groundY, sim.trio.broshi.hopY];
    const initial = readPose();
    const boat = sim.trio.valleyCrossing(sim.worldX, sim.heardTimeMs);
    assert.ok(initial[0] > boat.x && initial[3] < boat.x);
    assert.equal(initial[2] + initial[5], 0);
    assert.ok(Math.abs(initial[1] - boat.deckY) < .1 && initial[1] === initial[4]);
    sim.startAt(1000);
    sim.startAt(mid);
    assert.deepEqual(readPose(), initial);
  } finally { sim.dispose(); }
});
