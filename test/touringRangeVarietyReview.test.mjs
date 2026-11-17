import test from 'node:test';
import assert from 'node:assert/strict';
import { varietyProblems } from '../tools/touring-range-variety-review.mjs';

function validReport() {
  return { errors: [], assetRequests: ['a', 'b', 'c', 'd', 'e', 'f'], externalRequests: [],
    ranges: Array.from({ length: 6 }, (_, i) => ({ id: `range-${i}`, sourceChecksum: 'a'.repeat(64),
      expectedChecksum: 'a'.repeat(64), repeatMatch: true, geometryHash: `real-geometry-${i}`,
      moduleBytes: 40000, actualModuleBytes: 40000,
      pan: { finite: true, monotonic: true, clamped: true, peerChanged: true },
      frames: Array.from({ length: 3 }, (_, phase) => ({ sha256: `png-${i}-${phase}`,
        reflection: { extraCanvasBytes: 0 }, operations: {} })) })) };
}

test('variety evidence requires six pinned distinct skylines, exact repeats and finite seeded routes', () => {
  assert.deepEqual(varietyProblems(validReport()), []);
  const duplicate = validReport(); duplicate.ranges[1].geometryHash = duplicate.ranges[0].geometryHash;
  assert.ok(varietyProblems(duplicate).some(p => p.includes('duplicate measured skyline')));
  const loop = validReport(); loop.ranges[0].pan.clamped = false;
  assert.ok(varietyProblems(loop).some(p => p.includes('route wrapped')));
  const pin = validReport(); pin.ranges[0].sourceChecksum = 'b'.repeat(64);
  assert.ok(varietyProblems(pin).some(p => p.includes('source pin mismatch')));
  const drift = validReport(); drift.ranges[0].repeatMatch = false;
  assert.ok(varietyProblems(drift).some(p => p.includes('changed pixels')));
  const bytes = validReport(); bytes.ranges[0].actualModuleBytes++;
  assert.ok(varietyProblems(bytes).some(p => p.includes('module byte count changed')));
});

test('the isolated painter review cannot silently admit extra buffers, readback or external terrain', () => {
  const report = validReport();
  report.ranges[0].frames[0].reflection.extraCanvasBytes = 100;
  report.ranges[1].frames[0].operations.getImageData = 1;
  report.externalRequests.push('https://example.invalid/terrain');
  const problems = varietyProblems(report);
  assert.ok(problems.some(p => p.includes('extra canvas')));
  assert.ok(problems.some(p => p.includes('read back pixels')));
  assert.ok(problems.some(p => p.includes('external requests')));
});
