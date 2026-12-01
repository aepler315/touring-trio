import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canvasToPng, snapshotFileName, snapshotOutputSize } from '../src/ui/DetailSnapshots.js';

test('the PNG snapshot name carries the local date', () => {
  assert.equal(snapshotFileName(new Date(2026, 9, 4, 23, 59)), 'midio_20261004.png');
});

test('Android snapshots remain live-sized and desktops save at full HD', () => {
  assert.equal(snapshotOutputSize('Mozilla/5.0 (Linux; Android 13)'), null);
  assert.deepEqual(snapshotOutputSize('Mozilla/5.0 (X11; Linux x86_64)'), { w: 1920, h: 1080 });
});

test('the snapshot requests lossless PNG encoding and reports lack of a blob', async () => {
  const png = new Blob();
  assert.equal(await canvasToPng({ toBlob(callback, type) {
    assert.equal(type, 'image/png');
    callback(png);
  } }), png);
  await assert.rejects(canvasToPng({ toBlob: callback => callback(null) }), /could not be encoded/);
});
