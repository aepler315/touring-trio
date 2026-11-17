import test from 'node:test';
import assert from 'node:assert/strict';
import { drawingReviewProblems } from '../tools/sky-drawing-review.mjs';

function validRun(mode = 'target') {
  return { mode, errors: [], externalRequests: [], cases: ['rose', 'hypotrochoid', 'text'].map(id => ({
    id, closed: id !== 'text', repeatMatch: true,
    completed: { strokePoints: 1025, authoredEndpointsPresent: true, closurePx: 1e-12 },
    frames: ['active80', 'completed', 'home', 'atlas'].map(phase => ({
      phase, extraCanvasAllocations: 0, operations: {}, fakePenJoins: 0, retainedStrokePoints: 1025, plannedStrokePoints: 1025,
    })),
  })) };
}

test('drawing evidence requires complete retained geometry, explicit pen lifts and exact rebuilt pictures', () => {
  assert.deepEqual(drawingReviewProblems(validRun()), []);
  const run = validRun();
  run.cases[0].completed.closurePx = 15;
  run.cases[1].frames[3].retainedStrokePoints = 28;
  run.cases[2].completed.authoredEndpointsPresent = false;
  run.cases[2].frames[1].fakePenJoins = 1;
  run.cases[0].repeatMatch = false;
  const errors = drawingReviewProblems(run).join('\n');
  for (const text of ['abandoned', 'atlas lost', 'authored stroke', 'pen lift', 'pixels changed']) assert.ok(errors.includes(text), text);
});

test('before failure geometry remains evidence, while allocations, readbacks and missing lifecycle pictures always fail', () => {
  const before = validRun('before');
  before.cases[0].completed = { strokePoints: 0, closurePx: 233, authoredEndpointsPresent: false };
  assert.deepEqual(drawingReviewProblems(before), []);
  const run = validRun();
  run.cases[0].frames[0].extraCanvasAllocations = 1;
  run.cases[1].frames[0].operations.getImageData = 1;
  run.cases[2].frames.pop();
  run.externalRequests.push('https://example.invalid/terrain');
  const errors = drawingReviewProblems(run).join('\n');
  for (const text of ['another canvas', 'read back', 'lifecycle', 'external']) assert.ok(errors.includes(text), text);
});
