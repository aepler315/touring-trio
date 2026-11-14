import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
test('procedural artwork never receives an invented geographic elevation credit', () => {
  const start = main.indexOf('function applyRangeCaptions(');
  const end = main.indexOf('\n}\n', start) + 3;
  let synced = false;
  const sim = { touringTrio: true, worldId: 'alpine', rangeCaption: { stale: true }, rangeCaptions: [{}] };
  const context = vm.createContext({ sim, getWorld: () => ({ kind: 'alpine' }),
    titleCardFor: value => value, lastSongName: 'ds182.wav',
    syncCaptionDetails() { synced = true; },
    groundSpeedMps: () => 0, TERRAIN_STRIP_WIDTH: 2048,
    rangeCaptionFor: () => assert.fail('procedural scenery is not the Teton Range'),
  });
  vm.runInContext(main.slice(start, end), context);
  context.applyRangeCaptions({ sourceFileName: 'ds182.wav' }, true);
  assert.equal(sim.rangeCaption, null);
  assert.equal(sim.rangeCaptions, null);
  assert.equal(sim.titleCard.fileName, 'ds182.wav');
  assert.equal(synced, true);
});
