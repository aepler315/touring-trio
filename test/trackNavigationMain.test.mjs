import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { PlaybackSequence } from '../src/library/PlaybackSequence.js';

const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
function source(name) {
  const at = main.indexOf(`function ${name}(`);
  assert.ok(at >= 0, `${name} is wired into the actual application`);
  const start = main.slice(0, at).endsWith('async ') ? at - 6 : at;
  return main.slice(start, main.indexOf('\n}\n', start) + 3);
}
function fixture(context = { source: 'library', key: 'b', root: null }) {
  const events = [], previousTrackBtnEl = {}, nextTrackBtnEl = {};
  const root = {}, sequence = new PlaybackSequence({ random: () => 0 });
  sequence.played('a'); sequence.played('b');
  const c = vm.createContext({ running: true, playbackPreparing: false,
    trackNavigationBusy: false, trackNavigationContext: context && { ...context, root },
    snapshotBusy: false, reelSaver: { busy: false }, videoExportSession: { busy: false }, bulkExportArmed: false,
    songRecorder: null, pendingCaptureOptions: null, lastTimelineData: {},
    previousTrackBtnEl, nextTrackBtnEl, playbackPrefs: { shuffle: true }, playbackSequence: sequence,
    musicLibrary: { root, tracks: ['a', 'b', 'c'].map(key => ({ key, title: key })) },
    audioEngine: { nowMs: 1000 }, DEFAULT_WORLD_ID: 'custom',
    wakeHud() {}, unlockAudio() {}, seekSong: ms => events.push(['seek', ms]),
    continuousPlayback: { cancel() { events.push(['cancelAutomatic']); } },
    playLibraryTrack: async (track, options) => events.push(['library', track.key, options.navigationDirection]),
    selectPlexTrack: async (id, options) => events.push(['plex', id, options.tracks]),
    showErrorBanner: message => events.push(['error', message]),
  });
  vm.runInContext(source('syncTrackNavigation') + source('navigateTrack'), c);
  return { c, events, previousTrackBtnEl, nextTrackBtnEl };
}

test('the actual tap HUD contains accessible previous/pause/next controls as one touch group', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const group = html.match(/<div[^>]+id="trackTransport"[^>]*>([\s\S]*?)<\/div>/)?.[1];
  assert.ok(group, 'transport sits inside the existing fading HUD');
  assert.ok(group.indexOf('previousTrackBtn') < group.indexOf('pauseBtn'));
  assert.ok(group.indexOf('pauseBtn') < group.indexOf('nextTrackBtn'));
  assert.match(group, /aria-label="Previous track"/); assert.match(group, /aria-label="Next track"/);
});

test('previous after three seconds restarts; previous near the start follows committed shuffle history', async () => {
  const { c, events } = fixture();
  c.audioEngine.nowMs = 4000; await c.navigateTrack('previous');
  assert.deepEqual(events, [['seek', 0]]);
  events.length = 0; c.audioEngine.nowMs = 1000; await c.navigateTrack('previous');
  assert.ok(events.some(e => e[0] === 'library' && e[1] === 'a' && e[2] === 'previous'));
});

test('next uses the current Plex displayed queue, never the local library or stale browse items', async () => {
  const { c, events } = fixture({ source: 'plex', key: '2', tracks: ['1', '2', '3'] });
  await c.navigateTrack('next');
  assert.ok(events.some(e => e[0] === 'plex' && e[1] === '3'));
  assert.equal(events.some(e => e[0] === 'library'), false);
});

test('single standalone recordings keep restart available but disable unavailable next', () => {
  const { c, previousTrackBtnEl, nextTrackBtnEl } = fixture(null);
  c.syncTrackNavigation();
  assert.equal(previousTrackBtnEl.disabled, false);
  assert.equal(nextTrackBtnEl.disabled, true);
});

test('capture/preparation locks and duplicate clicks cannot start another song', async () => {
  const { c, events, nextTrackBtnEl } = fixture();
  c.snapshotBusy = true; c.syncTrackNavigation(); await c.navigateTrack('next');
  assert.equal(nextTrackBtnEl.disabled, true); assert.deepEqual(events, []);
  c.snapshotBusy = false;
  let resolve;
  c.playLibraryTrack = () => new Promise(r => { resolve = r; });
  const first = c.navigateTrack('next');
  await c.navigateTrack('next');
  assert.equal(c.trackNavigationBusy, true);
  resolve(); await first;
  assert.equal(c.trackNavigationBusy, false);
});

test('a replaced library does not silently adopt a different track context', async () => {
  const { c, events, nextTrackBtnEl } = fixture();
  c.musicLibrary.root = {}; c.syncTrackNavigation();
  assert.equal(nextTrackBtnEl.disabled, true);
  await c.navigateTrack('next'); assert.deepEqual(events, []);
});

test('local transport commits successful playback history only after file preparation', async () => {
  const sequence = new PlaybackSequence(), root = {}, selection = {};
  sequence.played('a');
  let prepared, notifyReading;
  const reading = new Promise(resolve => { notifyReading = resolve; });
  const c = vm.createContext({ unlockAudio() {}, beginAudioSelection: () => selection,
    audioSelections: { isCurrent: s => s === selection, cancel() {} },
    musicLibrary: { root, playable: true, openFile: async () => ({ name: 'b.wav' }) },
    closeLibrary() {}, handleFiles: () => new Promise(resolve => { prepared = resolve; notifyReading(); }),
    lastLibraryTrackId: 'a', playbackSequence: sequence,
    trackNavigationContext: { source: 'library', key: 'a', root }, syncTrackNavigation() {},
  });
  vm.runInContext(source('playLibraryTrack'), c);
  const pending = c.playLibraryTrack({ key: 'b' }, { navigationDirection: 'next' });
  await reading;
  assert.equal(sequence.history.at(-1), 'a');
  prepared(true); await pending;
  assert.equal(sequence.history.at(-1), 'b');
  assert.equal(c.trackNavigationContext.key, 'b');
});

test('failed Plex navigation reports outside the closed picker and preserves the current track', async () => {
  const controller = new AbortController(), selection = { signal: controller.signal }, errors = [];
  const c = vm.createContext({ beginAudioSelection: () => selection, plexSelection: null, plexRetry: null,
    plexPanel: { setLoading() {}, retry: {} },
    plexSource: { loadTrack: async () => { throw Error('Connection lost'); } },
    audioSelections: { isCurrent: s => s === selection },
    trackNavigationContext: { source: 'plex', key: 'a', tracks: ['a', 'b'] },
    showErrorBanner: message => errors.push(message),
  });
  vm.runInContext(source('selectPlexTrack'), c);
  await c.selectPlexTrack('b', { tracks: ['a', 'b'], navigation: true });
  assert.equal(c.trackNavigationContext.key, 'a');
  assert.ok(errors.some(message => message.includes('Connection lost')));
});
