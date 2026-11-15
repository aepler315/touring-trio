import test from 'node:test';
import assert from 'node:assert/strict';
import { soulseekOptions } from '../src/soulseek/mountSoulseekSearch.js';

test('local music search uses its own protected bridge', () => {
  for (const hostname of ['localhost', '127.0.0.1', '[::1]']) {
    assert.deepEqual(soulseekOptions({ hostname }, { bridgeUrl: 'https://music.example' }), { apiBase: '', sessionAuth: false });
  }
});
test('hosted music search uses the configured HTTPS session bridge', () => {
  assert.deepEqual(soulseekOptions({ hostname: 'touring-trio.onrender.com' }, { bridgeUrl: 'https://music.example/' }),
    { apiBase: 'https://music.example', sessionAuth: true });
  for (const bridgeUrl of ['http://music.example', 'https://user:secret@music.example', 'https://music.example/?secret=key', 'bad']) {
    assert.throws(() => soulseekOptions({ hostname: 'touring-trio.onrender.com' }, { bridgeUrl }), /Music search/);
  }
});
