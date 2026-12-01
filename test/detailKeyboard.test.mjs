import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('the former pixel shortcuts leave the settings, native keys and beat anchor alone', () => {
  const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  let keydown, taps = 0;
  const changes = [];
  const state = vm.createContext({
    window: { addEventListener(_, callback) { keydown = callback; } },
    document: { getElementById: () => null }, running: false,
    settings: { set(id, value) { changes.push([id, value]); } },
    beatTap() { taps++; }, wakeHud() {}, DEV_MODE: false, INERT_KEYS: new Set(),
  });
  const textEntry = source.indexOf('function isTextEntry(');
  vm.runInContext(source.slice(textEntry, source.indexOf('\n}\n', textEntry) + 3), state);
  const start = source.indexOf("window.addEventListener('keydown', (e) => {"), end = source.indexOf('\n});', start) + 4;
  vm.runInContext(source.slice(start, end), state);
  for (const event of [{ key: '=' }, { key: '-' }, { key: '+' }, { key: '_' }, { code: 'NumpadAdd' },
    { code: 'NumpadSubtract' }, { key: '=', ctrlKey: true }, { key: '-', metaKey: true }]) {
    let prevented = false;
    keydown({ ...event, preventDefault() { prevented = true; } });
    assert.equal(prevented, false);
  }
  assert.deepEqual(changes, []);
  assert.equal(taps, 0);
  keydown({ key: 'm' });
  assert.equal(taps, 1, 'other beat-tap keys remain available');
});
